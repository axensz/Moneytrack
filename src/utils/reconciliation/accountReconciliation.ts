import type { Account, Transaction } from '../../types/finance';
import { getAccountReferenceIds } from '../accountTransactions';
import { reconcileUsedCredit } from '../creditDeltas';
import { roundMoney } from '../formatters';
import {
  transactionIdentity,
  type LedgerAccountReconciliation,
  type LedgerCreditAuthorityComparison,
  type LedgerReconciliationMovement,
  type LedgerReconciliationPendingRow,
} from './reconciliationTypes';

interface SignedMovementEffect {
  kind: LedgerReconciliationMovement['kind'];
  signedAmount: number;
  income: number;
  expense: number;
  incoming: number;
  outgoing: number;
}

const dateTime = (value: Date | undefined): number => value?.getTime() ?? 0;

const compareTransactions = (
  left: { transaction: Transaction; id: string },
  right: { transaction: Transaction; id: string },
): number => (
  dateTime(left.transaction.date) - dateTime(right.transaction.date)
  || dateTime(left.transaction.createdAt) - dateTime(right.transaction.createdAt)
  || left.id.localeCompare(right.id)
);

const signedEffect = (
  transaction: Transaction,
  references: ReadonlySet<string>,
): SignedMovementEffect | null => {
  if (transaction.type === 'income' && references.has(transaction.accountId)) {
    return {
      kind: 'income',
      signedAmount: transaction.amount,
      income: transaction.amount,
      expense: 0,
      incoming: 0,
      outgoing: 0,
    };
  }
  if (transaction.type === 'expense' && references.has(transaction.accountId)) {
    return {
      kind: 'expense',
      signedAmount: -transaction.amount,
      income: 0,
      expense: transaction.amount,
      incoming: 0,
      outgoing: 0,
    };
  }
  if (transaction.type !== 'transfer') return null;

  const outgoing = references.has(transaction.accountId) ? transaction.amount : 0;
  const incoming = transaction.toAccountId && references.has(transaction.toAccountId)
    ? transaction.amount
    : 0;
  if (incoming === 0 && outgoing === 0) return null;
  return {
    kind: incoming > 0 && outgoing > 0
      ? 'transfer-net'
      : incoming > 0 ? 'transfer-in' : 'transfer-out',
    signedAmount: roundMoney(incoming - outgoing),
    income: 0,
    expense: 0,
    incoming,
    outgoing,
  };
};

const crossesZero = (before: number, after: number): boolean => (
  (before >= 0 && after < 0) || (before < 0 && after >= 0)
);

const buildCreditAuthority = (
  accountValue: Account,
  transactions: readonly Transaction[],
): LedgerCreditAuthorityComparison => {
  const historicalUsedCredit = reconcileUsedCredit(
    getAccountReferenceIds(accountValue),
    transactions,
  );
  const persistedUsedCredit = typeof accountValue.usedCredit === 'number'
    && Number.isFinite(accountValue.usedCredit)
    && accountValue.usedCredit >= 0
    ? roundMoney(accountValue.usedCredit)
    : null;
  return {
    persistedUsedCredit,
    historicalUsedCredit,
    difference: persistedUsedCredit === null
      ? null
      : roundMoney(persistedUsedCredit - historicalUsedCredit),
  };
};

export const buildAccountReport = (
  accountValue: Account,
  transactions: readonly Transaction[],
): LedgerAccountReconciliation => {
  const accountId = accountValue.id!;
  const references = new Set(getAccountReferenceIds(accountValue));
  const related = transactions
    .map((transaction, index) => ({
      transaction,
      id: transactionIdentity(transaction, index),
      effect: signedEffect(transaction, references),
    }))
    .filter((item): item is typeof item & { effect: SignedMovementEffect } => (
      item.effect !== null
    ))
    .sort(compareTransactions);

  let paidIncome = 0;
  let paidExpense = 0;
  let incomingTransfers = 0;
  let outgoingTransfers = 0;
  let runningBalance = roundMoney(accountValue.initialBalance);
  const movements: LedgerReconciliationMovement[] = [];
  const pendingRows: LedgerReconciliationPendingRow[] = [];

  related.forEach(({ transaction, id, effect }) => {
    if (!transaction.paid) {
      pendingRows.push({
        transactionId: id,
        date: new Date(transaction.date),
        kind: effect.kind,
        signedAmount: roundMoney(effect.signedAmount),
      });
      return;
    }

    paidIncome = roundMoney(paidIncome + effect.income);
    paidExpense = roundMoney(paidExpense + effect.expense);
    incomingTransfers = roundMoney(incomingTransfers + effect.incoming);
    outgoingTransfers = roundMoney(outgoingTransfers + effect.outgoing);
    const before = runningBalance;
    runningBalance = roundMoney(runningBalance + effect.signedAmount);
    movements.push({
      transactionId: id,
      date: new Date(transaction.date),
      kind: effect.kind,
      signedAmount: roundMoney(effect.signedAmount),
      runningBalance,
      crossesZero: crossesZero(before, runningBalance),
    });
  });

  const report: LedgerAccountReconciliation = {
    accountId,
    accountName: accountValue.name,
    accountType: accountValue.type,
    status: 'ok',
    initialBalance: roundMoney(accountValue.initialBalance),
    paidIncome,
    paidExpense,
    incomingTransfers,
    outgoingTransfers,
    calculatedBalance: runningBalance,
    movements,
    pendingRows,
    crossingZeroTransactionIds: movements
      .filter(movement => movement.crossesZero)
      .map(movement => movement.transactionId),
    issueIds: [],
  };

  if (accountValue.type === 'credit') {
    report.creditAuthority = buildCreditAuthority(accountValue, transactions);
  }

  return report;
};
