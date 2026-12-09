import type { LedgerReconciliationInput } from './reconciliationTypes';

const canonicalize = (value: unknown): unknown => {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, item]) => item !== undefined)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, item]) => [key, canonicalize(item)]),
    );
  }
  return value;
};

const stableSortByContent = <T>(values: readonly T[]): unknown[] => (
  values
    .map(value => canonicalize(value))
    .sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right)))
);

const hashSource = (source: string): string => {
  const seeds = [0x811c9dc5, 0x9e3779b9, 0x85ebca6b, 0xc2b2ae35];
  return seeds.map(seed => {
    let hash = seed;
    for (let index = 0; index < source.length; index += 1) {
      hash ^= source.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(16).padStart(8, '0');
  }).join('');
};

export const ledgerReconciliationFingerprint = (
  input: LedgerReconciliationInput,
): string => {
  const serialized = JSON.stringify(canonicalize({
    version: 1,
    source: input.source,
    complete: input.complete,
    accounts: stableSortByContent(input.accounts.map(accountValue => ({
      id: accountValue.id,
      type: accountValue.type,
      initialBalance: accountValue.initialBalance,
      creditLimit: accountValue.creditLimit,
      usedCredit: accountValue.usedCredit,
      mergedAccountIds: [...(accountValue.mergedAccountIds ?? [])].sort(),
      bankAccountId: accountValue.bankAccountId,
      creditDebtModelVersion: accountValue.creditDebtModelVersion,
      paymentPairModelVersion: accountValue.paymentPairModelVersion,
    }))),
    transactions: stableSortByContent(input.transactions.map(transactionValue => ({
      id: transactionValue.id,
      type: transactionValue.type,
      amount: transactionValue.amount,
      totalInterestAmount: transactionValue.totalInterestAmount,
      paid: transactionValue.paid,
      accountId: transactionValue.accountId,
      toAccountId: transactionValue.toAccountId,
      date: transactionValue.date,
      createdAt: transactionValue.createdAt,
      category: transactionValue.category,
      description: transactionValue.description,
      beneficiary: transactionValue.beneficiary,
      linkedTransactionId: transactionValue.linkedTransactionId,
      recurringPaymentId: transactionValue.recurringPaymentId,
      recurringCycle: transactionValue.recurringCycle,
      debtId: transactionValue.debtId,
      operationId: transactionValue.operationId,
      mutationKind: transactionValue.mutationKind,
      mutationSource: transactionValue.mutationSource,
    }))),
    transactionIssues: stableSortByContent(input.transactionIssues ?? []),
    debts: stableSortByContent(input.debts ?? []),
    recurringPayments: stableSortByContent(input.recurringPayments ?? []),
  }));
  return `ledger-v1-${hashSource(serialized)}`;
};
