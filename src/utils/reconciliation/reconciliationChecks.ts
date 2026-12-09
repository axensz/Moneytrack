import { LOAN_CATEGORY, LOAN_PAYMENT_CATEGORY } from '../../config/constants';
import type { Account, Debt, Transaction } from '../../types/finance';
import { getAccountReferenceIds } from '../accountTransactions';
import { validateCreditPaymentPair } from '../creditPaymentPairs';
import { getDebtTotalAmount } from '../debtInterest';
import { roundMoney } from '../formatters';
import {
  createReconciliationIssue,
  transactionIdentity,
  type LedgerAccountReconciliation,
  type LedgerReconciliationInput,
  type LedgerReconciliationIssue,
} from './reconciliationTypes';

export type AccountResolver = (reference: string | undefined) => Account | undefined;

export const buildAccountReferenceResolver = (
  accounts: readonly Account[],
  issues: LedgerReconciliationIssue[],
): AccountResolver => {
  const accountReferences = new Map<string, Account[]>();
  accounts.forEach((accountValue, index) => {
    if (
      !accountValue.id
      || !Number.isFinite(accountValue.initialBalance)
      || !['savings', 'cash', 'credit'].includes(accountValue.type)
    ) {
      const accountId = accountValue.id ?? `sin-id-${index}`;
      issues.push(createReconciliationIssue({
        code: 'invalid-record',
        entityType: 'account',
        entityId: accountId,
        message: `La cuenta ${accountId} no tiene una autoridad válida.`,
        accountId: accountValue.id,
      }));
      return;
    }
    getAccountReferenceIds(accountValue).forEach(reference => {
      accountReferences.set(reference, [
        ...(accountReferences.get(reference) ?? []),
        accountValue,
      ]);
    });
  });

  accountReferences.forEach((candidates, reference) => {
    if (candidates.length < 2) return;
    issues.push(createReconciliationIssue({
      code: 'invalid-record',
      entityType: 'account',
      entityId: reference,
      message: `La referencia ${reference} pertenece a más de una cuenta.`,
      reason: 'ambiguous-reference',
    }));
  });

  return (reference: string | undefined): Account | undefined => {
    if (!reference) return undefined;
    const candidates = accountReferences.get(reference) ?? [];
    return candidates.length === 1 ? candidates[0] : undefined;
  };
};

const addTransactionReferenceIssues = (params: {
  transaction: Transaction;
  index: number;
  resolveAccount: AccountResolver;
  debtIds: ReadonlySet<string | undefined>;
  recurringIds: ReadonlySet<string | undefined>;
  issues: LedgerReconciliationIssue[];
}): void => {
  const { transaction, index, resolveAccount, debtIds, recurringIds, issues } = params;
  const transactionId = transactionIdentity(transaction, index);
  const sourceAccount = resolveAccount(transaction.accountId);
  if (!sourceAccount) {
    issues.push(createReconciliationIssue({
      code: 'orphan-reference',
      entityType: 'transaction',
      entityId: transactionId,
      message: `La transacción ${transactionId} referencia la cuenta inexistente ${transaction.accountId}.`,
      reason: `account:${transaction.accountId}`,
      transactionIds: [transactionId],
    }));
  }
  if (transaction.type === 'transfer' && !resolveAccount(transaction.toAccountId)) {
    issues.push(createReconciliationIssue({
      code: 'orphan-reference',
      entityType: 'transaction',
      entityId: transactionId,
      message: `La transferencia ${transactionId} referencia un destino inexistente.`,
      reason: `account:${transaction.toAccountId ?? 'missing'}`,
      transactionIds: [transactionId],
    }));
  }
  if (transaction.debtId && !debtIds.has(transaction.debtId)) {
    issues.push(createReconciliationIssue({
      code: 'orphan-reference',
      entityType: 'transaction',
      entityId: transactionId,
      message: `La transacción ${transactionId} referencia la deuda inexistente ${transaction.debtId}.`,
      reason: `debt:${transaction.debtId}`,
      accountId: sourceAccount?.id,
      transactionIds: [transactionId],
    }));
  }
  if (transaction.recurringPaymentId && !recurringIds.has(transaction.recurringPaymentId)) {
    issues.push(createReconciliationIssue({
      code: 'orphan-reference',
      entityType: 'transaction',
      entityId: transactionId,
      message: `La transacción ${transactionId} referencia un pago periódico inexistente.`,
      reason: `recurring:${transaction.recurringPaymentId}`,
      accountId: sourceAccount?.id,
      transactionIds: [transactionId],
    }));
  }
};

export const addReferenceIssues = (
  input: LedgerReconciliationInput,
  resolveAccount: AccountResolver,
  issues: LedgerReconciliationIssue[],
): void => {
  const debtIds = new Set((input.debts ?? []).map(item => item.id).filter(Boolean));
  const recurringIds = new Set(
    (input.recurringPayments ?? []).map(item => item.id).filter(Boolean),
  );

  input.transactions.forEach((transaction, index) => addTransactionReferenceIssues({
    transaction, index, resolveAccount, debtIds, recurringIds, issues,
  }));

  (input.debts ?? []).forEach((debtValue, index) => {
    if (!debtValue.accountId || resolveAccount(debtValue.accountId)) return;
    const debtId = debtValue.id ?? `sin-id-${index}`;
    issues.push(createReconciliationIssue({
      code: 'orphan-reference',
      entityType: 'debt',
      entityId: debtId,
      message: `La deuda ${debtId} referencia una cuenta inexistente.`,
      reason: `account:${debtValue.accountId}`,
    }));
  });
};

export const addBrokenLinkIssues = (
  input: LedgerReconciliationInput,
  resolveAccount: AccountResolver,
  issues: LedgerReconciliationIssue[],
): void => {
  const byId = new Map(
    input.transactions
      .filter(transaction => Boolean(transaction.id))
      .map(transaction => [transaction.id!, transaction]),
  );
  const visited = new Set<string>();

  input.transactions.forEach((transaction, index) => {
    if (!transaction.linkedTransactionId) return;
    const transactionId = transactionIdentity(transaction, index);
    const pairId = [transactionId, transaction.linkedTransactionId].sort().join('|');
    if (visited.has(pairId)) return;
    visited.add(pairId);

    const counterpart = byId.get(transaction.linkedTransactionId);
    const candidates = [transaction, counterpart].filter(
      (candidate): candidate is Transaction => Boolean(candidate),
    );
    const creditTransaction = candidates.find(candidate => (
      candidate.type === 'income'
      && resolveAccount(candidate.accountId)?.type === 'credit'
    ));
    const creditAccount = creditTransaction
      ? resolveAccount(creditTransaction.accountId)
      : undefined;
    const sourceTransaction = creditTransaction === transaction ? counterpart : transaction;
    const validation = creditTransaction && creditAccount
      ? validateCreditPaymentPair(creditTransaction, sourceTransaction, creditAccount)
      : { valid: false as const, reason: 'WRONG_ROLE' as const };
    if (validation.valid) return;

    issues.push(createReconciliationIssue({
      code: 'broken-link',
      entityType: 'transaction',
      entityId: pairId,
      message: `El vínculo ${pairId} no forma un pago de tarjeta recíproco y válido.`,
      reason: validation.reason,
      accountId: creditAccount?.id,
      transactionIds: candidates
        .map(candidate => candidate.id)
        .filter((id): id is string => Boolean(id))
        .sort(),
    }));
  });
};

export const addRecurringDuplicateIssues = (
  transactions: readonly Transaction[],
  issues: LedgerReconciliationIssue[],
): void => {
  const cycles = new Map<string, string[]>();
  transactions.forEach((transaction, index) => {
    if (!transaction.paid || !transaction.recurringPaymentId || !transaction.recurringCycle) {
      return;
    }
    const cycleId = `${transaction.recurringPaymentId}:${transaction.recurringCycle}`;
    cycles.set(cycleId, [
      ...(cycles.get(cycleId) ?? []),
      transactionIdentity(transaction, index),
    ]);
  });
  cycles.forEach((transactionIds, cycleId) => {
    if (transactionIds.length < 2) return;
    issues.push(createReconciliationIssue({
      code: 'recurring-duplicate',
      entityType: 'recurring-cycle',
      entityId: cycleId,
      message: `El ciclo ${cycleId} tiene ${transactionIds.length} transacciones pagadas.`,
      transactionIds: [...transactionIds].sort(),
    }));
  });
};

const evaluateDebtMatch = (
  debtValue: Debt,
  related: readonly Transaction[],
  accounts: readonly Account[],
): { matches: boolean; expectedRemaining: number } => {
  const principals = related.filter(tx => tx.category === LOAN_CATEGORY);
  const payments = related.filter(tx => tx.category === LOAN_PAYMENT_CATEGORY && tx.paid);
  const expectedPrincipalType = debtValue.type === 'lent' ? 'expense' : 'income';
  const expectedPaymentType = debtValue.type === 'lent' ? 'income' : 'expense';
  const principalIsValid = principals.length === 1
    && principals[0].type === expectedPrincipalType
    && principals[0].accountId === debtValue.accountId
    && roundMoney(principals[0].amount) === roundMoney(debtValue.originalAmount);
  const paymentsAreValid = payments.every(tx => (
    tx.type === expectedPaymentType
    && accounts.some(acc => acc.id === tx.accountId || acc.mergedAccountIds?.includes(tx.accountId))
  ));
  const expectedRemaining = Math.max(0, roundMoney(
    getDebtTotalAmount(debtValue) - payments.reduce((sum, tx) => sum + tx.amount, 0),
  ));
  const wasForgiven = Boolean(debtValue.forgivenReason);
  const settledShouldBe = wasForgiven || expectedRemaining === 0;
  const authorityMatches = wasForgiven
    ? roundMoney(debtValue.remainingAmount) === 0 && debtValue.isSettled
    : roundMoney(debtValue.remainingAmount) === expectedRemaining
      && debtValue.isSettled === settledShouldBe;
  return { matches: principalIsValid && paymentsAreValid && authorityMatches, expectedRemaining };
};

export const addDebtMismatchIssues = (
  input: LedgerReconciliationInput,
  issues: LedgerReconciliationIssue[],
): void => {
  (input.debts ?? []).forEach((debtValue, index) => {
    if (!debtValue.accountId) return;
    const debtId = debtValue.id ?? `sin-id-${index}`;
    const related = input.transactions.filter(transaction => transaction.debtId === debtValue.id);
    const { matches, expectedRemaining } = evaluateDebtMatch(debtValue, related, input.accounts);
    if (matches) return;

    issues.push(createReconciliationIssue({
      code: 'dependent-debt-mismatch',
      entityType: 'debt',
      entityId: debtId,
      message: `La deuda ${debtId} no coincide con su principal, pagos o saldo dependiente.`,
      reason: `expected-remaining:${expectedRemaining}`,
      accountId: debtValue.accountId,
      transactionIds: related
        .map(transaction => transaction.id)
        .filter((id): id is string => Boolean(id))
        .sort(),
    }));
  });
};

export const addCreditAuthorityIssues = (
  accountReports: readonly LedgerAccountReconciliation[],
  issues: LedgerReconciliationIssue[],
): void => {
  accountReports.forEach(accountReport => {
    if (!accountReport.creditAuthority) return;
    const { persistedUsedCredit, historicalUsedCredit, difference } = accountReport.creditAuthority;
    if (persistedUsedCredit === null) {
      issues.push(createReconciliationIssue({
        code: 'incomplete',
        entityType: 'account',
        entityId: accountReport.accountId,
        message: `La tarjeta ${accountReport.accountName} no tiene usedCredit válido.`,
        accountId: accountReport.accountId,
        reason: 'missing-used-credit',
      }));
    } else if (difference !== null && Math.abs(difference) >= 0.01) {
      issues.push(createReconciliationIssue({
        code: 'credit-divergence',
        entityType: 'account',
        entityId: accountReport.accountId,
        message: `La tarjeta ${accountReport.accountName} persiste ${persistedUsedCredit} y el historial explica ${historicalUsedCredit}.`,
        accountId: accountReport.accountId,
      }));
    }
  });
};

export const addNegativeExplainedIssues = (
  input: LedgerReconciliationInput,
  accountReports: readonly LedgerAccountReconciliation[],
  issues: LedgerReconciliationIssue[],
): void => {
  const hasUnknownInvalidTransaction = issues.some(item => (
    item.code === 'invalid-record' && item.entityType === 'transaction'
  ));
  accountReports.forEach(accountReport => {
    if (accountReport.accountType === 'credit' || accountReport.calculatedBalance >= 0) return;
    const accountHasBlockingIssue = issues.some(item => (
      item.code !== 'negative-explained'
      && (item.code === 'incomplete' || item.accountId === accountReport.accountId)
    ));
    if (!input.complete || hasUnknownInvalidTransaction || accountHasBlockingIssue) return;
    issues.push(createReconciliationIssue({
      code: 'negative-explained',
      entityType: 'account',
      entityId: accountReport.accountId,
      message: `La ecuación completa de ${accountReport.accountName} explica el saldo negativo ${accountReport.calculatedBalance}.`,
      accountId: accountReport.accountId,
      transactionIds: accountReport.crossingZeroTransactionIds,
    }));
  });
};
