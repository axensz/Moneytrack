import type { Account } from '../types/finance';
import { buildAccountReport } from './reconciliation/accountReconciliation';
import {
  addBrokenLinkIssues,
  addCreditAuthorityIssues,
  addDebtMismatchIssues,
  addNegativeExplainedIssues,
  addRecurringDuplicateIssues,
  addReferenceIssues,
  buildAccountReferenceResolver,
} from './reconciliation/reconciliationChecks';
import { ledgerReconciliationFingerprint } from './reconciliation/reconciliationFingerprint';
import {
  createReconciliationIssue,
  sortIssues,
  type LedgerAccountReconciliation,
  type LedgerCreditAuthorityComparison,
  type LedgerReconciliationInput,
  type LedgerReconciliationIssue,
  type LedgerReconciliationIssueCode,
  type LedgerReconciliationMovement,
  type LedgerReconciliationPendingRow,
  type LedgerReconciliationReport,
  type LedgerReconciliationStatus,
} from './reconciliation/reconciliationTypes';

export { ledgerReconciliationFingerprint };
export type {
  LedgerAccountReconciliation,
  LedgerCreditAuthorityComparison,
  LedgerReconciliationInput,
  LedgerReconciliationIssue,
  LedgerReconciliationIssueCode,
  LedgerReconciliationMovement,
  LedgerReconciliationPendingRow,
  LedgerReconciliationReport,
  LedgerReconciliationStatus,
};

export function buildLedgerReconciliationReport(
  input: LedgerReconciliationInput,
): LedgerReconciliationReport {
  const issues: LedgerReconciliationIssue[] = [];
  if (!input.complete) {
    issues.push(createReconciliationIssue({
      code: 'incomplete',
      entityType: 'source',
      entityId: input.source,
      message: 'La autoridad del libro todavía no es completa.',
    }));
  }

  (input.transactionIssues ?? []).forEach(transactionIssue => {
    issues.push(createReconciliationIssue({
      code: 'invalid-record',
      entityType: 'transaction',
      entityId: transactionIssue.transactionId,
      message: transactionIssue.message,
      reason: transactionIssue.code,
      transactionIds: [transactionIssue.transactionId],
    }));
  });

  const resolveAccount = buildAccountReferenceResolver(input.accounts, issues);
  addReferenceIssues(input, resolveAccount, issues);
  addBrokenLinkIssues(input, resolveAccount, issues);
  addRecurringDuplicateIssues(input.transactions, issues);
  addDebtMismatchIssues(input, issues);

  let accountReports = input.accounts
    .filter((accountValue): accountValue is Account & { id: string } => (
      Boolean(accountValue.id) && Number.isFinite(accountValue.initialBalance)
    ))
    .map(accountValue => buildAccountReport(accountValue, input.transactions))
    .sort((left, right) => left.accountId.localeCompare(right.accountId));

  addCreditAuthorityIssues(accountReports, issues);
  addNegativeExplainedIssues(input, accountReports, issues);

  const orderedIssues = sortIssues(issues);
  accountReports = accountReports.map(accountReport => {
    const applicableIssues = orderedIssues.filter(item => (
      item.accountId === accountReport.accountId
      || (item.entityType === 'source' && item.code === 'incomplete')
      || (item.entityType === 'transaction' && item.code === 'invalid-record')
    ));
    return {
      ...accountReport,
      status: applicableIssues[0]?.code ?? 'ok',
      issueIds: applicableIssues.map(item => item.id),
    };
  });

  return {
    source: input.source,
    complete: input.complete,
    status: orderedIssues[0]?.code ?? 'ok',
    fingerprint: ledgerReconciliationFingerprint(input),
    accounts: accountReports,
    issues: orderedIssues,
    sourceCounts: {
      accounts: input.accounts.length,
      transactions: input.transactions.length,
      invalidTransactions: input.transactionIssues?.length ?? 0,
      debts: input.debts?.length ?? 0,
      recurringPayments: input.recurringPayments?.length ?? 0,
    },
  };
}
