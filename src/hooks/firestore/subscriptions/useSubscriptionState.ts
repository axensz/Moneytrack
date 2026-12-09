import { useCallback, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  type Account,
  type Budget,
  type Category,
  type Debt,
  type Notification,
  type RecurringPayment,
  type SavingsGoal,
  type Transaction,
} from '../../../types/finance';
import type { TransactionDecodeIssue } from '../../../utils/transactionDecoder';
import {
  createEmptyLoadedCollections,
  type NotificationPreferencesState,
  type NotificationSourceKey,
  type NotificationSourceSnapshots,
  type RecurringNotificationLifecycleState,
  type TransactionsReadinessState,
} from './subscriptionDecoders';

function useCollectionStates() {
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [transactionDecodeIssues, setTransactionDecodeIssues] = useState<TransactionDecodeIssue[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [transactionBeneficiaries, setTransactionBeneficiaries] = useState<string[]>([]);
  const [recurringPayments, setRecurringPayments] = useState<RecurringPayment[]>([]);
  const [debts, setDebts] = useState<Debt[]>([]);
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [savingsGoals, setSavingsGoals] = useState<SavingsGoal[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);

  const clearCollections = useCallback(() => {
    setTransactions([]);
    setTransactionDecodeIssues([]);
    setAccounts([]);
    setCategories([]);
    setTransactionBeneficiaries([]);
    setRecurringPayments([]);
    setDebts([]);
    setBudgets([]);
    setSavingsGoals([]);
    setNotifications([]);
  }, []);

  return {
    transactions, setTransactions,
    transactionDecodeIssues, setTransactionDecodeIssues,
    accounts, setAccounts,
    categories, setCategories,
    transactionBeneficiaries, setTransactionBeneficiaries,
    recurringPayments, setRecurringPayments,
    debts, setDebts,
    budgets, setBudgets,
    savingsGoals, setSavingsGoals,
    notifications, setNotifications,
    clearCollections,
  };
}

function computeTransactionReadiness(params: {
  userId: string | null;
  loadedForUserId: string | null;
  transactionsServerSettledForUserId: string | null;
  transactionsHeadExhaustiveForUserId: string | null;
  transactionsReadiness: TransactionsReadinessState;
}) {
  const {
    userId,
    loadedForUserId,
    transactionsServerSettledForUserId,
    transactionsHeadExhaustiveForUserId,
    transactionsReadiness,
  } = params;
  const matchesReadiness = Boolean(userId && transactionsReadiness.userId === userId);

  return {
    loading: Boolean(userId) && loadedForUserId !== userId,
    transactionsServerSettled: !userId || transactionsServerSettledForUserId === userId,
    transactionsHeadExhaustive: !userId || transactionsHeadExhaustiveForUserId === userId,
    transactionsUnresolvedReason: matchesReadiness
      ? transactionsReadiness.reason
      : userId ? 'cache' : null,
    transactionsRetrying: matchesReadiness && transactionsReadiness.retrying,
  };
}

function computeSnapshotHydration(
  userId: string | null,
  notificationSourceSnapshots: NotificationSourceSnapshots | null,
) {
  const snapshots = userId && notificationSourceSnapshots?.userId === userId
    ? notificationSourceSnapshots
    : null;
  return {
    notificationSourcesHydrated: Boolean(
      snapshots?.transactions && snapshots.recurringPayments && snapshots.debts,
    ),
    budgetsHydrated: Boolean(snapshots?.budgets),
    recurringHydrated: Boolean(snapshots?.recurringPayments),
  };
}

function computeNotificationReadiness(params: {
  userId: string | null;
  recurringNotificationLifecycleState: RecurringNotificationLifecycleState | null;
  notificationPreferencesState: NotificationPreferencesState | null;
  notificationSourceSnapshots: NotificationSourceSnapshots | null;
}) {
  const {
    userId,
    recurringNotificationLifecycleState,
    notificationPreferencesState,
    notificationSourceSnapshots,
  } = params;
  const lifecycleMatches = Boolean(userId && recurringNotificationLifecycleState?.userId === userId);
  const prefsMatches = Boolean(userId && notificationPreferencesState?.userId === userId);

  return {
    recurringNotificationLifecycles: lifecycleMatches
      ? recurringNotificationLifecycleState!.notifications
      : null,
    recurringNotificationLifecyclesReady: !userId || lifecycleMatches,
    notificationPreferences: prefsMatches
      ? notificationPreferencesState!.preferences
      : DEFAULT_NOTIFICATION_PREFERENCES,
    notificationPreferencesReady: !userId || prefsMatches,
    ...computeSnapshotHydration(userId, notificationSourceSnapshots),
  };
}

function useNotificationHydrationState() {
  const [recurringNotificationLifecycleState, setRecurringNotificationLifecycleState] =
    useState<RecurringNotificationLifecycleState | null>(null);
  const [notificationPreferencesState, setNotificationPreferencesState] =
    useState<NotificationPreferencesState | null>(null);
  const [notificationSourceSnapshots, setNotificationSourceSnapshots] =
    useState<NotificationSourceSnapshots | null>(null);

  const markNotificationSource = useCallback(
    (source: NotificationSourceKey, forUserId: string) => {
      setNotificationSourceSnapshots(current => {
        const base = current?.userId === forUserId
          ? current
          : {
              userId: forUserId,
              transactions: false,
              recurringPayments: false,
              debts: false,
              budgets: false,
            };
        return base[source] ? base : { ...base, [source]: true };
      });
    },
    [],
  );

  return {
    recurringNotificationLifecycleState,
    setRecurringNotificationLifecycleState,
    notificationPreferencesState,
    setNotificationPreferencesState,
    notificationSourceSnapshots,
    setNotificationSourceSnapshots,
    markNotificationSource,
  };
}

function useReadinessStates(userId: string | null) {
  const notificationState = useNotificationHydrationState();
  const [loadedForUserId, setLoadedForUserId] = useState<string | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [retryTrigger, setRetryTrigger] = useState(0);
  const [transactionsServerSettledForUserId, setTransactionsServerSettledForUserId] =
    useState<string | null>(null);
  const [transactionsHeadExhaustiveForUserId, setTransactionsHeadExhaustiveForUserId] =
    useState<string | null>(null);
  const [transactionsReadiness, setTransactionsReadiness] = useState<TransactionsReadinessState>({
    userId: null, reason: null, retrying: false,
  });
  const loadedCollectionsRef = useRef<Record<string, boolean>>(createEmptyLoadedCollections());

  const resetLoadedCollections = useCallback(() => {
    loadedCollectionsRef.current = createEmptyLoadedCollections();
  }, []);

  const retryLoad = useCallback(() => {
    setError(null);
    setLoadedForUserId(null);
    setTransactionsServerSettledForUserId(null);
    setTransactionsHeadExhaustiveForUserId(null);
    notificationState.setRecurringNotificationLifecycleState(null);
    setTransactionsReadiness({ userId, reason: 'cache', retrying: true });
    setRetryTrigger(prev => prev + 1);
  }, [userId, notificationState]);

  const resetLifecycleFlags = useCallback(() => {
    setError(null);
    notificationState.setRecurringNotificationLifecycleState(null);
    notificationState.setNotificationPreferencesState(null);
    notificationState.setNotificationSourceSnapshots(null);
    setTransactionsServerSettledForUserId(null);
    setTransactionsHeadExhaustiveForUserId(null);
    setTransactionsReadiness(previous => (
      previous.userId === userId && previous.retrying
        ? previous
        : { userId, reason: userId ? 'cache' : null, retrying: false }
    ));
  }, [userId, notificationState]);

  const txReadiness = computeTransactionReadiness({
    userId,
    loadedForUserId,
    transactionsServerSettledForUserId,
    transactionsHeadExhaustiveForUserId,
    transactionsReadiness,
  });
  const notifReadiness = computeNotificationReadiness({
    userId,
    recurringNotificationLifecycleState: notificationState.recurringNotificationLifecycleState,
    notificationPreferencesState: notificationState.notificationPreferencesState,
    notificationSourceSnapshots: notificationState.notificationSourceSnapshots,
  });

  return {
    ...txReadiness,
    ...notifReadiness,
    error, setError,
    retryTrigger, retryLoad,
    loadedCollectionsRef,
    resetLoadedCollections,
    setLoadedForUserId,
    setTransactionsServerSettledForUserId,
    setTransactionsHeadExhaustiveForUserId,
    setTransactionsReadiness,
    setRecurringNotificationLifecycleState: notificationState.setRecurringNotificationLifecycleState,
    setNotificationPreferencesState: notificationState.setNotificationPreferencesState,
    markNotificationSource: notificationState.markNotificationSource,
    resetLifecycleFlags,
  };
}

export function useSubscriptionState(userId: string | null) {
  const collections = useCollectionStates();
  const readiness = useReadinessStates(userId);
  const recurringNotificationLifecycles = useMemo(
    () => readiness.recurringNotificationLifecycles ?? [],
    [readiness.recurringNotificationLifecycles],
  );

  return {
    ...collections,
    ...readiness,
    recurringNotificationLifecycles,
  };
}

export type SubscriptionState = ReturnType<typeof useSubscriptionState>;
