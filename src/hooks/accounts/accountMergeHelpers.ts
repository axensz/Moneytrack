import type { Account } from '../../types/finance';
import { getAccountReferenceIds } from '../../utils/accountTransactions';
import {
  buildBalanceTargetAdjustment,
  normalizeBalanceTarget,
} from '../../utils/balanceTargetAdjustment';
import { getCreditAuthorityState } from '../../utils/creditAuthority';
import { CURRENT_CREDIT_DEBT_MODEL_VERSION } from '../../utils/creditDeltas';
import { CURRENT_PAYMENT_PAIR_MODEL_VERSION } from '../../utils/creditPaymentPairs';
import { generateId } from '../../utils/formatters';
import type { GuestLedgerData } from '../../utils/guestLedger';
import { mergeCreditCardsOrchestrated } from '../firestore/accountOrchestration';
import type { GuestLedgerCommitOptions } from '../useGuestLedger';

export type MergeCreditCardsDestination =
  Pick<Account, 'name'>
  & Partial<Omit<Account, 'id' | 'name' | 'type' | 'createdAt'>>
  & { id?: string };

export interface MergeCreditCardsParams {
  sourceAccountIds: string[];
  destination: MergeCreditCardsDestination;
  desiredDebt?: number;
}

export interface AccountUpdateOptions {
  targetBalance?: number;
}

interface ValidatedMergePlan {
  uniqueSourceIds: string[];
  sourceIdSet: Set<string>;
  existingDestination: Account | undefined;
  destinationId: string;
  destinationAccount: Account;
  normalizedDesiredDebt: number | undefined;
}

function validateCardBankMembership(
  cards: readonly Account[],
  errorMode: 'initial' | 'guest-draft',
): void {
  const bankIds = cards
    .map(account => account.bankAccountId)
    .filter((id): id is string => id != null && id !== '');
  if (errorMode === 'guest-draft') {
    if (bankIds.length !== cards.length || new Set(bankIds).size !== 1) {
      throw new Error('Las tarjetas cambiaron y ya no pertenecen al mismo banco');
    }
    return;
  }
  if (bankIds.length === 0) {
    throw new Error('Las tarjetas deben estar asociadas a una cuenta bancaria para poder unificarse');
  }
  if (new Set(bankIds).size > 1) {
    throw new Error('Solo se pueden unificar tarjetas de crédito del mismo banco');
  }
  if (bankIds.length < cards.length) {
    throw new Error('Solo se pueden unificar tarjetas de crédito del mismo banco (algunas tarjetas no tienen banco asignado)');
  }
}

function validateMergeCandidates(params: {
  accounts: readonly Account[];
  uniqueSourceIds: readonly string[];
  destination: MergeCreditCardsDestination;
  errorMode: 'initial' | 'guest-draft';
}): { sourceAccounts: Account[]; existingDestination: Account | undefined } {
  const { accounts, uniqueSourceIds, destination, errorMode } = params;
  const verb = errorMode === 'guest-draft' ? 'ya no' : 'no';
  const sourceAccounts = uniqueSourceIds.map(id => accounts.find(acc => acc.id === id));
  const missingSourceId = uniqueSourceIds.find((_, idx) => !sourceAccounts[idx]);
  if (missingSourceId) throw new Error(`La cuenta origen ${missingSourceId} ${verb} existe`);

  const nonCreditSource = sourceAccounts.find(acc => acc?.type !== 'credit');
  if (nonCreditSource) {
    throw new Error(`La cuenta origen ${nonCreditSource.name} ${verb} es una tarjeta de crédito`);
  }

  const existingDestination = destination.id
    ? accounts.find(acc => acc.id === destination.id)
    : undefined;
  if (destination.id && !existingDestination) {
    throw new Error(`La cuenta destino ${destination.id} ${verb} existe`);
  }
  if (existingDestination && existingDestination.type !== 'credit') {
    throw new Error(`La cuenta destino ${existingDestination.name} ${verb} es una tarjeta de crédito`);
  }

  return { sourceAccounts: sourceAccounts as Account[], existingDestination };
}

function buildMergedDestinationAccount(params: {
  destination: MergeCreditCardsDestination;
  destinationId: string;
  existingDestination: Account | undefined;
  cardsToConsolidate: readonly Account[];
  shouldMakeDefault: boolean;
  usedCredit: number;
  preserveUndefinedPaymentPairVersion: boolean;
}): Account {
  const {
    destination,
    destinationId,
    existingDestination,
    cardsToConsolidate,
    shouldMakeDefault,
    usedCredit,
    preserveUndefinedPaymentPairVersion,
  } = params;
  const paymentPairPatch = preserveUndefinedPaymentPairVersion && existingDestination
    ? (existingDestination.paymentPairModelVersion !== undefined
        ? { paymentPairModelVersion: existingDestination.paymentPairModelVersion }
        : {})
    : {
        paymentPairModelVersion: existingDestination?.paymentPairModelVersion
          ?? CURRENT_PAYMENT_PAIR_MODEL_VERSION,
      };

  return {
    ...(existingDestination ?? {
      id: destinationId,
      type: 'credit' as const,
      initialBalance: 0,
      createdAt: new Date(),
      isDefault: shouldMakeDefault,
    }),
    ...destination,
    id: destinationId,
    type: 'credit',
    initialBalance: 0,
    isDefault: shouldMakeDefault,
    createdAt: existingDestination?.createdAt ?? new Date(),
    mergedAccountIds: Array.from(new Set(
      cardsToConsolidate.flatMap(getAccountReferenceIds),
    )).filter(referenceId => referenceId !== destinationId),
    usedCredit,
    creditDebtModelVersion: CURRENT_CREDIT_DEBT_MODEL_VERSION,
    ...paymentPairPatch,
  };
}

function prepareMergePlan(
  accounts: readonly Account[],
  params: MergeCreditCardsParams,
): ValidatedMergePlan {
  const { sourceAccountIds, destination, desiredDebt } = params;
  const normalizedDesiredDebt = desiredDebt === undefined
    ? undefined
    : normalizeBalanceTarget(desiredDebt);
  const uniqueSourceIds = Array.from(new Set(sourceAccountIds.filter(Boolean)));
  if (uniqueSourceIds.length === 0) {
    throw new Error('Debes seleccionar al menos una tarjeta de crédito origen');
  }
  if (destination.id && uniqueSourceIds.includes(destination.id)) {
    throw new Error('La tarjeta destino no puede ser también una tarjeta origen');
  }

  const { sourceAccounts, existingDestination } = validateMergeCandidates({
    accounts, uniqueSourceIds, destination, errorMode: 'initial',
  });
  const cardsToConsolidate = existingDestination
    ? [existingDestination, ...sourceAccounts]
    : [...sourceAccounts];
  validateCardBankMembership(cardsToConsolidate, 'initial');

  const authorities = cardsToConsolidate.map(account => ({
    account,
    authority: getCreditAuthorityState(account),
  }));
  const unresolved = authorities.find(({ authority }) => !authority.ready);
  if (unresolved) {
    throw new Error(`La tarjeta ${unresolved.account.name} requiere reconciliación antes de unificar.`);
  }
  const mergedUsedCredit = authorities.reduce((sum, { authority }) => sum + authority.usedCredit!, 0);
  const sourceHadDefault = sourceAccounts.some(account => account.isDefault);
  const shouldMakeDefault = (destination.isDefault ?? existingDestination?.isDefault ?? false) || sourceHadDefault;
  const destinationId = destination.id ?? generateId();

  return {
    uniqueSourceIds,
    sourceIdSet: new Set(uniqueSourceIds),
    existingDestination,
    destinationId,
    normalizedDesiredDebt,
    destinationAccount: buildMergedDestinationAccount({
      destination,
      destinationId,
      existingDestination,
      cardsToConsolidate,
      shouldMakeDefault,
      usedCredit: normalizedDesiredDebt ?? mergedUsedCredit,
      preserveUndefinedPaymentPairVersion: true,
    }),
  };
}

function applyGuestMergeToDraft(params: {
  draft: GuestLedgerData;
  plan: ValidatedMergePlan;
  destination: MergeCreditCardsDestination;
  operationId: string;
}): void {
  const { draft, plan, destination, operationId } = params;
  const { uniqueSourceIds, sourceIdSet, destinationId, normalizedDesiredDebt } = plan;
  const { sourceAccounts, existingDestination } = validateMergeCandidates({
    accounts: draft.accounts, uniqueSourceIds, destination, errorMode: 'guest-draft',
  });
  const cards = existingDestination ? [existingDestination, ...sourceAccounts] : [...sourceAccounts];
  validateCardBankMembership(cards, 'guest-draft');
  if (cards.some(account => !getCreditAuthorityState(account).ready)) {
    throw new Error('Las tarjetas requieren reconciliación antes de unificarse');
  }

  const mergedUsedCredit = cards.reduce((sum, account) => sum + (account.usedCredit ?? 0), 0);
  const shouldMakeDefault = (destination.isDefault ?? existingDestination?.isDefault ?? false)
    || sourceAccounts.some(account => account.isDefault);
  const localDestination = buildMergedDestinationAccount({
    destination,
    destinationId,
    existingDestination,
    cardsToConsolidate: cards,
    shouldMakeDefault,
    usedCredit: normalizedDesiredDebt ?? mergedUsedCredit,
    preserveUndefinedPaymentPairVersion: false,
  });
  const adjustment = normalizedDesiredDebt === undefined
    ? null
    : buildBalanceTargetAdjustment({
        account: localDestination,
        currentValue: mergedUsedCredit,
        targetBalance: normalizedDesiredDebt,
        operationId,
        transactionId: generateId(),
      });

  const migrateRef = (accountId?: string): string | undefined => (
    accountId && sourceIdSet.has(accountId) ? destinationId : accountId
  );
  const remainingAccounts = draft.accounts.filter(
    account => account.id !== destinationId && (!account.id || !sourceIdSet.has(account.id)),
  );
  draft.accounts = [
    ...remainingAccounts.map(account => ({
      ...account,
      isDefault: shouldMakeDefault ? false : account.isDefault,
    })),
    localDestination,
  ];
  const rewrittenTx = draft.transactions.map(item => ({
    ...item,
    accountId: migrateRef(item.accountId) ?? item.accountId,
    toAccountId: migrateRef(item.toAccountId),
  }));
  draft.transactions = adjustment ? [...rewrittenTx, adjustment] : rewrittenTx;
  draft.recurringPayments = draft.recurringPayments.map(payment => ({
    ...payment,
    accountId: migrateRef(payment.accountId) ?? payment.accountId,
  }));
  draft.debts = draft.debts.map(debt => ({
    ...debt,
    accountId: migrateRef(debt.accountId) ?? debt.accountId,
  }));
}

export async function executeMergeCreditCards(params: {
  userId: string | null;
  accounts: readonly Account[];
  mergeParams: MergeCreditCardsParams;
  mutateGuestLedger: (
    mutator: (draft: GuestLedgerData) => void,
    options?: GuestLedgerCommitOptions,
  ) => Promise<unknown>;
}): Promise<void> {
  const { userId, accounts, mergeParams, mutateGuestLedger } = params;
  const plan = prepareMergePlan(accounts, mergeParams);
  if (userId) {
    await mergeCreditCardsOrchestrated(userId, {
      destinationId: plan.destinationId,
      destinationAccount: plan.destinationAccount,
      existingDestination: plan.existingDestination,
      uniqueSourceIds: plan.uniqueSourceIds,
      desiredDebt: plan.normalizedDesiredDebt,
    });
    return;
  }

  const operationId = `guest-merge-credit-cards:${generateId()}`;
  await mutateGuestLedger(
    draft => applyGuestMergeToDraft({
      draft,
      plan,
      destination: mergeParams.destination,
      operationId,
    }),
    { operationId },
  );
}
