import {
  collection,
  deleteField,
  doc,
  getDocFromServer,
  getDocsFromServer,
  query,
  where,
} from 'firebase/firestore';
import { db } from '../../lib/firebaseDb';
import { LOAN_CATEGORY } from '../../config/constants';
import type { Account, Debt, Transaction } from '../../types/finance';
import { getAccountReferenceIds } from '../../utils/accountTransactions';
import { BalanceCalculator } from '../../utils/balanceCalculator';
import { validateDebtPrincipalAdjustment } from '../../utils/debtInterest';
import {
  checkNetworkConnection,
  safeFirestoreOperation,
} from '../../utils/firestoreHelpers';
import { generateId, roundMoney } from '../../utils/formatters';
import { normalizeLedgerAmount, planLedgerMutation } from '../../utils/ledgerMutation';
import { requireDecodedTransaction } from '../../utils/transactionDecoder';
import { createAccountOperationId } from '../firestore/accountOrchestration';
import {
  executeAuthenticatedLedgerMutation,
  planCreditAuthorityChanges,
  type LedgerMutationPreparation,
  type LedgerMutationPreparationTools,
} from '../firestore/ledgerMutationOrchestration';
import { publishTransactionCacheMutation } from '../firestore/transactionPaginationCache';
import { stageDebtCreditChanges, type MutateGuestLedgerFn } from './debtReceipts';

const assertValidPrincipal = (
  debt: Debt,
  linkedTransactions: Transaction[],
  expectedOriginalAmount: number
): Transaction => {
  const principals = linkedTransactions.filter(tx => tx.category === LOAN_CATEGORY);
  const principal = principals[0];
  const expectedType = debt.type === 'lent' ? 'expense' : 'income';
  if (
    principals.length !== 1
    || !principal?.id
    || principal.type !== expectedType
    || principal.accountId !== debt.accountId
    || roundMoney(principal.amount) !== roundMoney(expectedOriginalAmount)
  ) {
    throw new Error('El historial principal del préstamo requiere reconciliación.');
  }
  return principal;
};

const loadPersistedDebtState = async (userId: string, debtId: string) => {
  const debtSnapshot = await getDocFromServer(doc(db, `users/${userId}/debts`, debtId));
  if (!debtSnapshot.exists()) {
    throw new Error('El préstamo cambió o ya no existe. Actualiza e intenta de nuevo.');
  }
  const persistedDebt = { ...(debtSnapshot.data() as Omit<Debt, 'id'>), id: debtId } as Debt;
  const transactionSnapshot = await getDocsFromServer(query(
    collection(db, `users/${userId}/transactions`),
    where('debtId', '==', debtId),
  ));
  const linkedTransactions = transactionSnapshot.docs.map(snapshot => (
    requireDecodedTransaction(snapshot)
  ));
  return { persistedDebt, linkedTransactions };
};

interface ModifyBalanceTargets {
  userId: string;
  debtId: string;
  expectedOriginalAmount: number;
  expectedRemainingAmount: number;
  targetOriginalAmount: number;
  targetRemainingAmount: number;
  isSettled: boolean;
  settledAt: Date | null;
  operationId: string;
}

const prepareModifyDebtBalanceMutation = async (
  targets: ModifyBalanceTargets,
  tools: LedgerMutationPreparationTools
): Promise<LedgerMutationPreparation<Transaction | null>> => {
  const {
    userId,
    debtId,
    expectedOriginalAmount,
    expectedRemainingAmount,
    targetOriginalAmount,
    targetRemainingAmount,
    isSettled,
    settledAt,
    operationId,
  } = targets;
  const { persistedDebt, linkedTransactions } = await loadPersistedDebtState(userId, debtId);
  if (
    persistedDebt.isSettled
    || roundMoney(persistedDebt.originalAmount) !== expectedOriginalAmount
    || roundMoney(persistedDebt.remainingAmount) !== expectedRemainingAmount
  ) {
    throw new Error('El préstamo cambió. Actualiza e intenta de nuevo.');
  }

  const debtPatch = {
    originalAmount: targetOriginalAmount,
    remainingAmount: targetRemainingAmount,
    isSettled,
    settledAt: settledAt ?? deleteField(),
  };

  if (!persistedDebt.accountId) {
    const context = await tools.loadContext([]);
    return {
      intent: {
        kind: 'edit' as const,
        before: [],
        after: [],
        metadata: { operationId, mutationSource: 'debt' as const },
      },
      context,
      writeCount: 1,
      stage: batch => batch.update(doc(db, `users/${userId}/debts`, debtId), debtPatch),
      result: null,
    };
  }

  const principal = assertValidPrincipal(persistedDebt, linkedTransactions, expectedOriginalAmount);
  const nextPrincipal: Transaction = { ...principal, amount: targetOriginalAmount };
  const context = await tools.loadContext([persistedDebt.accountId]);
  const intent = {
    kind: 'edit' as const,
    before: [principal],
    after: [nextPrincipal],
    metadata: { operationId, mutationSource: 'debt' as const },
  };
  const creditChanges = planCreditAuthorityChanges(intent, context);

  return {
    intent,
    context,
    writeCount: 2 + creditChanges.length,
    stage: batch => {
      batch.update(doc(db, `users/${userId}/debts`, debtId), debtPatch);
      batch.update(
        doc(db, `users/${userId}/transactions`, principal.id!),
        { amount: targetOriginalAmount },
      );
      stageDebtCreditChanges(batch, userId, creditChanges);
    },
    result: nextPrincipal,
  };
};

async function executeGuestModifyDebtBalance(input: {
  debtId: string;
  amount: number;
  operation: 'add' | 'subtract';
  operationAccounts: Account[];
  mutateGuestLedger: MutateGuestLedgerFn;
}): Promise<void> {
  const { debtId, amount, operation, operationAccounts, mutateGuestLedger } = input;
  await mutateGuestLedger(draft => {
    const debt = draft.debts.find(candidate => candidate.id === debtId);
    if (!debt) throw new Error('Préstamo no encontrado');
    if (debt.isSettled) throw new Error('No puedes modificar un préstamo ya saldado');
    validateDebtPrincipalAdjustment(debt, amount, operation);
    if (operation === 'subtract' && amount > debt.remainingAmount) {
      throw new Error('No puedes restar más del saldo pendiente');
    }

    const direction = operation === 'add' ? 1 : -1;
    const originalAmount = roundMoney(debt.originalAmount + direction * amount);
    const remainingAmount = roundMoney(debt.remainingAmount + direction * amount);
    const isSettled = remainingAmount === 0;

    if (debt.accountId) {
      const linked = draft.transactions.filter(tx => tx.debtId === debtId);
      const principal = assertValidPrincipal(debt, linked, debt.originalAmount);
      const nextPrincipal: Transaction = { ...principal, amount: originalAmount };
      const availableAccounts = draft.accounts.length > 0 ? draft.accounts : operationAccounts;
      const account = availableAccounts.find(candidate =>
        getAccountReferenceIds(candidate).includes(debt.accountId!)
      );
      if (account?.id) {
        planLedgerMutation(
          {
            kind: 'edit',
            before: [principal],
            after: [nextPrincipal],
            metadata: { mutationSource: 'debt' },
          },
          [{
            account: { id: account.id, type: account.type },
            currentBalance: BalanceCalculator.calculateAccountBalance(account, draft.transactions),
          }]
        );
      }
      draft.transactions = draft.transactions.map(tx => (
        tx.id === principal.id ? nextPrincipal : tx
      ));
    }

    draft.debts = draft.debts.map(candidate => (
      candidate.id === debtId
        ? {
            ...candidate,
            originalAmount,
            remainingAmount,
            isSettled,
            ...(isSettled ? { settledAt: new Date() } : {}),
          }
        : candidate
    ));
  }, { operationId: `guest-modify-debt:${debtId}:${generateId()}` });
}

export async function executeModifyDebtBalance(input: {
  userId: string | null;
  debts: Debt[];
  debtId: string;
  amount: number;
  operation: 'add' | 'subtract';
  operationAccounts: Account[];
  mutateGuestLedger: MutateGuestLedgerFn;
}): Promise<void> {
  const { userId, debts, debtId, amount, operation, operationAccounts, mutateGuestLedger } = input;
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('El monto debe ser mayor a cero');
  }
  if (!userId) {
    return executeGuestModifyDebtBalance({
      debtId,
      amount,
      operation,
      operationAccounts,
      mutateGuestLedger,
    });
  }

  const debt = debts.find(d => d.id === debtId);
  if (!debt) throw new Error('Préstamo no encontrado');
  if (debt.isSettled) throw new Error('No puedes modificar un préstamo ya saldado');
  validateDebtPrincipalAdjustment(debt, amount, operation);
  if (!checkNetworkConnection()) throw new Error('Sin conexión a internet');

  if (operation === 'subtract' && amount > debt.remainingAmount) {
    throw new Error('No puedes restar más del saldo pendiente');
  }
  const direction = operation === 'add' ? 1 : -1;
  const targetOriginalAmount = normalizeLedgerAmount(roundMoney(debt.originalAmount + direction * amount));
  const targetRemainingAmount = normalizeLedgerAmount(roundMoney(debt.remainingAmount + direction * amount));
  const isSettled = targetRemainingAmount === 0;

  const targets: ModifyBalanceTargets = {
    userId,
    debtId,
    expectedOriginalAmount: normalizeLedgerAmount(debt.originalAmount),
    expectedRemainingAmount: normalizeLedgerAmount(debt.remainingAmount),
    targetOriginalAmount,
    targetRemainingAmount,
    isSettled,
    settledAt: isSettled ? new Date() : null,
    operationId: createAccountOperationId('ledger-mutation'),
  };

  const updatedPrincipal = await safeFirestoreOperation(async () => {
    const observed = await loadPersistedDebtState(userId, debtId);
    const observedPrincipals = observed.linkedTransactions.filter(tx => tx.category === LOAN_CATEGORY);
    const observedPrincipal = observedPrincipals[0];
    const debtAlreadyUpdated = (
      roundMoney(observed.persistedDebt.originalAmount) === targetOriginalAmount
      && roundMoney(observed.persistedDebt.remainingAmount) === targetRemainingAmount
      && observed.persistedDebt.isSettled === isSettled
    );
    const principalAlreadyUpdated = !observed.persistedDebt.accountId || (
      observedPrincipals.length === 1
      && roundMoney(observedPrincipal.amount) === targetOriginalAmount
    );
    if (debtAlreadyUpdated && principalAlreadyUpdated) {
      return observed.persistedDebt.accountId ? observedPrincipal : null;
    }

    return executeAuthenticatedLedgerMutation(
      userId,
      (tools) => prepareModifyDebtBalanceMutation(targets, tools),
      { operationId: targets.operationId }
    );
  }, 'modifyDebtBalance', { maxRetries: 2, retryRecoverableErrors: true });

  if (updatedPrincipal) {
    publishTransactionCacheMutation({
      userId,
      type: 'update',
      transactions: [updatedPrincipal],
    });
  }
}
