import type { DocumentData, DocumentSnapshot, QueryDocumentSnapshot } from 'firebase/firestore';
import type {
  Account,
  Budget,
  Category,
  Debt,
  Notification,
  NotificationPreferences,
  RecurringPayment,
  SavingsGoal,
  Transaction,
} from '../../../types/finance';
import type { TransactionDecodeIssue } from '../../../utils/transactionDecoder';
import { TRANSACTION_PAGE_SIZE } from '../transactionPaginationCache';

export const PAGE_SIZE = TRANSACTION_PAGE_SIZE;
export const MAX_NOTIFICATIONS = 100;
export const LOADING_TIMEOUT_MS = 10000;

export const COLLECTION_NAMES = [
  'transactions',
  'accounts',
  'categories',
  'recurringPayments',
  'debts',
  'budgets',
  'savingsGoals',
  'notifications',
  'notificationPreferences',
] as const;

export type NotificationSourceKey =
  | 'transactions'
  | 'recurringPayments'
  | 'debts'
  | 'budgets';

export interface NotificationSourceSnapshots {
  userId: string;
  transactions: boolean;
  recurringPayments: boolean;
  debts: boolean;
  budgets: boolean;
}

export interface TransactionsReadinessState {
  userId: string | null;
  reason: 'cache' | 'pending-writes' | 'error' | null;
  retrying: boolean;
}

export interface RecurringNotificationLifecycleState {
  userId: string;
  notifications: Notification[];
}

export interface NotificationPreferencesState {
  userId: string;
  preferences: NotificationPreferences;
}

export interface FirestoreData {
  transactions: Transaction[];
  transactionDecodeIssues: TransactionDecodeIssue[];
  accounts: Account[];
  categories: Category[];
  transactionBeneficiaries: string[];
  recurringPayments: RecurringPayment[];
  debts: Debt[];
  budgets: Budget[];
  savingsGoals: SavingsGoal[];
  notifications: Notification[];
  recurringNotificationLifecycles: Notification[];
  recurringNotificationLifecyclesReady: boolean;
  notificationPreferences: NotificationPreferences;
  notificationPreferencesReady: boolean;
  notificationSourcesHydrated: boolean;
  budgetsHydrated: boolean;
  recurringHydrated: boolean;
  loading: boolean;
  error: Error | null;
  hasMoreTransactions: boolean;
  loadingMoreTransactions: boolean;
  loadMoreTransactions: () => Promise<void>;
  transactionsServerSettled: boolean;
  transactionsHeadExhaustive: boolean;
  transactionsUnresolvedReason: 'cache' | 'pending-writes' | 'error' | null;
  transactionsRetrying: boolean;
  retryGeneration: number;
  retryLoad: () => void;
}

export const createEmptyLoadedCollections = (): Record<string, boolean> => (
  Object.fromEntries(COLLECTION_NAMES.map(name => [name, false]))
);

export function isValidAccount(data: DocumentData): boolean {
  return (
    typeof data.name === 'string'
    && typeof data.type === 'string'
    && typeof data.initialBalance === 'number'
  );
}

export function isValidCategory(data: DocumentData): boolean {
  return typeof data.type === 'string' && typeof data.name === 'string';
}

export const replaceTransactionDecodeIssues = (
  previous: readonly TransactionDecodeIssue[],
  documentIds: readonly string[],
  next: readonly TransactionDecodeIssue[],
): TransactionDecodeIssue[] => {
  const replacedIds = new Set(documentIds);
  return [
    ...previous.filter(issue => !replacedIds.has(issue.transactionId)),
    ...next,
  ].sort((left, right) => (
    left.transactionId.localeCompare(right.transactionId)
    || left.code.localeCompare(right.code)
  ));
};

export const firestoreDate = (value: unknown): Date | undefined => {
  if (value instanceof Date) return value;
  if (!value || typeof value !== 'object' || !('toDate' in value)) return undefined;
  const toDate = (value as { toDate?: unknown }).toDate;
  if (typeof toDate !== 'function') return undefined;
  const date = toDate.call(value) as Date;
  return date instanceof Date && Number.isFinite(date.getTime()) ? date : undefined;
};

export const decodeNotification = (
  document: QueryDocumentSnapshot<DocumentData>,
): Notification => {
  const data = document.data();
  const dates: Record<string, Date> = {};
  for (const field of [
    'updatedAt', 'authoritySupersededAt', 'resolvedAt', 'dismissedAt', 'scheduledAt',
  ]) {
    const date = firestoreDate(data[field]);
    if (date) dates[field] = date;
  }
  return {
    id: document.id,
    ...data,
    ...dates,
    createdAt: firestoreDate(data.createdAt) ?? new Date(),
  } as Notification;
};

export const decodeRecurringPayment = (
  document: QueryDocumentSnapshot<DocumentData>,
): RecurringPayment => ({
  id: document.id,
  ...document.data(),
  lastPaidDate: document.data().lastPaidDate?.toDate() || null,
  createdAt: document.data().createdAt?.toDate() || new Date(),
}) as RecurringPayment;

export const decodeDebt = (
  document: QueryDocumentSnapshot<DocumentData>,
): Debt => ({
  id: document.id,
  ...document.data(),
  createdAt: document.data().createdAt?.toDate() || new Date(),
  settledAt: document.data().settledAt?.toDate() || null,
  lentDate: document.data().lentDate?.toDate() || undefined,
  dueDate: document.data().dueDate?.toDate() || undefined,
  nextPaymentDate: document.data().nextPaymentDate?.toDate() || undefined,
  nextInterestDate: document.data().nextInterestDate?.toDate() || undefined,
}) as Debt;

export const decodeBudget = (
  document: QueryDocumentSnapshot<DocumentData>,
): Budget => ({
  id: document.id,
  ...document.data(),
  createdAt: document.data().createdAt?.toDate() || new Date(),
}) as Budget;

export const decodeSavingsGoal = (
  document: QueryDocumentSnapshot<DocumentData>,
): SavingsGoal => ({
  id: document.id,
  ...document.data(),
  targetDate: document.data().targetDate?.toDate() || null,
  createdAt: document.data().createdAt?.toDate() || new Date(),
  completedAt: document.data().completedAt?.toDate() || null,
}) as SavingsGoal;

export const decodeBeneficiaries = (
  snapshot: DocumentSnapshot<DocumentData>,
): string[] => {
  if (!snapshot.exists() || !Array.isArray(snapshot.data().items)) return [];
  return snapshot.data().items.filter((item: unknown): item is string => typeof item === 'string');
};
