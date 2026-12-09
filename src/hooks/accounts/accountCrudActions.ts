import type { Account, Transaction } from '../../types/finance';
import { BalanceCalculator } from '../../utils/balanceCalculator';
import { buildBalanceTargetAdjustment } from '../../utils/balanceTargetAdjustment';
import { CURRENT_CREDIT_DEBT_MODEL_VERSION } from '../../utils/creditDeltas';
import { CURRENT_PAYMENT_PAIR_MODEL_VERSION } from '../../utils/creditPaymentPairs';
import { checkNetworkConnection, safeFirestoreOperation } from '../../utils/firestoreHelpers';
import { generateId, roundMoney } from '../../utils/formatters';
import type { GuestLedgerData } from '../../utils/guestLedger';
import {
  sanitizeBalanceTargetAccountUpdates,
  updateAccountWithBalanceTarget,
} from '../firestore/accountBalanceTarget';
import { deleteAccountCascade, setDefaultAccountAtomic } from '../firestore/accountOrchestration';
import type { GuestLedgerCommitOptions } from '../useGuestLedger';
import type { AccountUpdateOptions } from './accountMergeHelpers';

type GuestMutator = (
  mutator: (draft: GuestLedgerData) => void,
  options?: GuestLedgerCommitOptions,
) => Promise<unknown>;

export async function executeAddAccount(params: {
  userId: string | null;
  accounts: readonly Account[];
  newAcc: Omit<Account, 'id' | 'createdAt'>;
  firestoreAddAccount: (account: Omit<Account, 'id' | 'createdAt'>) => Promise<unknown>;
  mutateGuestLedger: GuestMutator;
}): Promise<void> {
  const { userId, accounts, newAcc, firestoreAddAccount, mutateGuestLedger } = params;
  const accountData = {
    ...newAcc,
    ...(newAcc.type === 'credit' && {
      usedCredit: newAcc.usedCredit ?? 0,
      creditDebtModelVersion: CURRENT_CREDIT_DEBT_MODEL_VERSION,
      paymentPairModelVersion: CURRENT_PAYMENT_PAIR_MODEL_VERSION,
    }),
    isDefault: accounts.length === 0,
  };

  if (userId) {
    if (!checkNetworkConnection()) throw new Error('Sin conexión a internet');
    await safeFirestoreOperation(() => firestoreAddAccount(accountData), 'addAccount', { maxRetries: 2 });
    return;
  }

  const newAccount: Account = { ...accountData, id: generateId(), createdAt: new Date() };
  await mutateGuestLedger(
    draft => { draft.accounts.push(newAccount); },
    { operationId: `guest-add-account:${newAccount.id}` },
  );
}

function applyGuestAccountUpdate(params: {
  draft: GuestLedgerData;
  id: string;
  updates: Partial<Account>;
  targetBalance: number | undefined;
  operationId: string;
  transactionId: string | undefined;
}): void {
  const { draft, id, updates, targetBalance, operationId, transactionId } = params;
  const account = draft.accounts.find(candidate => candidate.id === id);
  if (!account) throw new Error('La cuenta ya no existe');

  let safeUpdates = updates;
  let adjustment: Transaction | null = null;

  if (targetBalance !== undefined) {
    const snapshot = BalanceCalculator.calculateBalanceSnapshot(draft.accounts, draft.transactions);
    const currentValue = account.type === 'credit'
      ? snapshot.creditUsedByAccountId.get(id) ?? 0
      : snapshot.balancesByAccountId.get(id) ?? 0;
    adjustment = buildBalanceTargetAdjustment({
      account,
      currentValue,
      targetBalance,
      operationId,
      transactionId: transactionId!,
    });
    safeUpdates = {
      ...sanitizeBalanceTargetAccountUpdates(updates),
      ...(account.type === 'credit'
        ? { usedCredit: adjustment?.targetBalance ?? roundMoney(targetBalance) }
        : {}),
    };
  }

  draft.accounts = draft.accounts.map(candidate => (
    candidate.id === id ? { ...candidate, ...safeUpdates } : candidate
  ));
  if (adjustment) draft.transactions.push(adjustment);
}

export async function executeUpdateAccount(params: {
  userId: string | null;
  id: string;
  updates: Partial<Account>;
  options: AccountUpdateOptions;
  firestoreUpdateAccount: (id: string, updates: Partial<Account>) => Promise<unknown>;
  mutateGuestLedger: GuestMutator;
}): Promise<void> {
  const { userId, id, updates, options, firestoreUpdateAccount, mutateGuestLedger } = params;
  const targetBalance = options.targetBalance;

  if (userId) {
    if (!checkNetworkConnection()) throw new Error('Sin conexión a internet');
    if (targetBalance === undefined) {
      await safeFirestoreOperation(
        () => firestoreUpdateAccount(id, updates),
        'updateAccount',
        { maxRetries: 2, retryRecoverableErrors: true },
      );
    } else {
      await safeFirestoreOperation(
        () => updateAccountWithBalanceTarget(userId, id, updates, targetBalance),
        'updateAccountWithBalanceTarget',
        { maxRetries: 2, retryRecoverableErrors: true },
      );
    }
    return;
  }

  const operationId = targetBalance === undefined
    ? `guest-update-account:${id}:${generateId()}`
    : `guest-balance-adjustment:${generateId()}`;
  const transactionId = targetBalance === undefined ? undefined : generateId();
  await mutateGuestLedger(
    draft => applyGuestAccountUpdate({ draft, id, updates, targetBalance, operationId, transactionId }),
    { operationId },
  );
}

export async function executeDeleteAccount(params: {
  userId: string | null;
  accounts: readonly Account[];
  id: string;
  options: { preserveTransactions?: boolean; allowDefaultDelete?: boolean };
  mutateGuestLedger: GuestMutator;
}): Promise<void> {
  const { userId, accounts, id, options, mutateGuestLedger } = params;
  const account = accounts.find(a => a.id === id);
  if (userId && account?.isDefault && !options.allowDefaultDelete) {
    throw new Error('No puedes eliminar la cuenta por defecto');
  }

  if (userId) {
    await deleteAccountCascade(userId, id, options);
    return;
  }

  await mutateGuestLedger(draft => {
    const currentAccount = draft.accounts.find(candidate => candidate.id === id);
    if (!currentAccount) return;
    if (currentAccount.isDefault && !options.allowDefaultDelete) {
      throw new Error('No puedes eliminar la cuenta por defecto');
    }
    if (!options.preserveTransactions) {
      const direct = draft.transactions.filter(t => t.accountId === id || t.toAccountId === id);
      const deleteIds = new Set(direct.flatMap(t => [t.id, t.linkedTransactionId]).filter(
        (value): value is string => Boolean(value),
      ));
      draft.transactions = draft.transactions.filter(t => !t.id || !deleteIds.has(t.id));
    }
    draft.debts = draft.debts.filter(debt => debt.accountId !== id);
    draft.recurringPayments = draft.recurringPayments.filter(payment => payment.accountId !== id);
    let remaining = draft.accounts
      .filter(acc => acc.id !== id)
      .map(acc => (acc.bankAccountId === id ? { ...acc, bankAccountId: undefined } : acc));
    if (currentAccount.isDefault && remaining.length > 0 && !remaining.some(a => a.isDefault)) {
      remaining = remaining.map((acc, index) => (index === 0 ? { ...acc, isDefault: true } : acc));
    }
    draft.accounts = remaining;
  }, { operationId: `guest-delete-account:${id}:${generateId()}` });
}

export async function executeSetDefaultAccount(params: {
  userId: string | null;
  id: string;
  mutateGuestLedger: GuestMutator;
}): Promise<void> {
  const { userId, id, mutateGuestLedger } = params;
  if (userId) {
    await setDefaultAccountAtomic(userId, id);
    return;
  }
  await mutateGuestLedger(draft => {
    if (!draft.accounts.some(account => account.id === id)) {
      throw new Error('La cuenta ya no existe');
    }
    draft.accounts = draft.accounts.map(account => ({
      ...account,
      isDefault: account.id === id,
    }));
  }, { operationId: `guest-default-account:${id}:${generateId()}` });
}
