import type { Account, Debt, RecurringPayment, Transaction } from '../../types/finance';
import type { TransactionDecodeIssue } from '../transactionDecoder';

export type LedgerReconciliationStatus =
  | 'ok'
  | 'incomplete'
  | 'invalid-record'
  | 'orphan-reference'
  | 'broken-link'
  | 'credit-divergence'
  | 'recurring-duplicate'
  | 'dependent-debt-mismatch'
  | 'negative-explained';

export type LedgerReconciliationIssueCode = Exclude<LedgerReconciliationStatus, 'ok'>;

export interface LedgerReconciliationIssue {
  id: string;
  code: LedgerReconciliationIssueCode;
  severity: 'blocking' | 'warning' | 'info';
  entityType: 'source' | 'account' | 'transaction' | 'debt' | 'recurring-cycle';
  entityId: string;
  message: string;
  reason?: string;
  accountId?: string;
  transactionIds?: string[];
}

export interface LedgerReconciliationMovement {
  transactionId: string;
  date: Date;
  kind: 'income' | 'expense' | 'transfer-in' | 'transfer-out' | 'transfer-net';
  signedAmount: number;
  runningBalance: number;
  crossesZero: boolean;
}

export interface LedgerReconciliationPendingRow {
  transactionId: string;
  date: Date;
  kind: LedgerReconciliationMovement['kind'];
  signedAmount: number;
}

export interface LedgerCreditAuthorityComparison {
  persistedUsedCredit: number | null;
  historicalUsedCredit: number;
  difference: number | null;
}

export interface LedgerAccountReconciliation {
  accountId: string;
  accountName: string;
  accountType: Account['type'];
  status: LedgerReconciliationStatus;
  initialBalance: number;
  paidIncome: number;
  paidExpense: number;
  incomingTransfers: number;
  outgoingTransfers: number;
  calculatedBalance: number;
  movements: LedgerReconciliationMovement[];
  pendingRows: LedgerReconciliationPendingRow[];
  crossingZeroTransactionIds: string[];
  creditAuthority?: LedgerCreditAuthorityComparison;
  issueIds: string[];
}

export interface LedgerReconciliationInput {
  source: 'server' | 'cache' | 'guest';
  complete: boolean;
  accounts: readonly Account[];
  transactions: readonly Transaction[];
  transactionIssues?: readonly TransactionDecodeIssue[];
  debts?: readonly Debt[];
  recurringPayments?: readonly RecurringPayment[];
}

export interface LedgerReconciliationReport {
  source: LedgerReconciliationInput['source'];
  complete: boolean;
  status: LedgerReconciliationStatus;
  fingerprint: string;
  accounts: LedgerAccountReconciliation[];
  issues: LedgerReconciliationIssue[];
  sourceCounts: {
    accounts: number;
    transactions: number;
    invalidTransactions: number;
    debts: number;
    recurringPayments: number;
  };
}

export const ISSUE_PRIORITY: Record<LedgerReconciliationIssueCode, number> = {
  incomplete: 0,
  'invalid-record': 1,
  'orphan-reference': 2,
  'broken-link': 3,
  'credit-divergence': 4,
  'recurring-duplicate': 5,
  'dependent-debt-mismatch': 6,
  'negative-explained': 7,
};

export const issueSeverity = (
  code: LedgerReconciliationIssueCode,
): LedgerReconciliationIssue['severity'] => {
  if (code === 'negative-explained') return 'info';
  if (code === 'credit-divergence' || code === 'recurring-duplicate') return 'warning';
  return 'blocking';
};

export interface ReconciliationIssueParams {
  code: LedgerReconciliationIssueCode;
  entityType: LedgerReconciliationIssue['entityType'];
  entityId: string;
  message: string;
  reason?: string;
  accountId?: string;
  transactionIds?: string[];
}

export const createReconciliationIssue = ({
  code,
  entityType,
  entityId,
  message,
  reason,
  accountId,
  transactionIds,
}: ReconciliationIssueParams): LedgerReconciliationIssue => ({
  id: `${code}:${entityType}:${entityId}${reason ? `:${reason}` : ''}`,
  code,
  severity: issueSeverity(code),
  entityType,
  entityId,
  message,
  ...(reason !== undefined ? { reason } : {}),
  ...(accountId !== undefined ? { accountId } : {}),
  ...(transactionIds !== undefined ? { transactionIds } : {}),
});

export const transactionIdentity = (transaction: Transaction, index: number): string => (
  transaction.id ?? `sin-id-${index}`
);

export const sortIssues = (
  issues: readonly LedgerReconciliationIssue[],
): LedgerReconciliationIssue[] => [...issues].sort((left, right) => (
  ISSUE_PRIORITY[left.code] - ISSUE_PRIORITY[right.code]
  || left.entityType.localeCompare(right.entityType)
  || left.entityId.localeCompare(right.entityId)
  || left.id.localeCompare(right.id)
));
