/**
 * Hook CENTRALIZADO para TODAS las subscripciones en tiempo real de Firestore.
 *
 * Consolida todas las colecciones del usuario en un solo bloque coordinado
 * con un único ciclo de vida, paginación y cleanup.
 */

import { useEffect } from 'react';
import { subscribeAllUserCollections } from './subscriptions/subscribeCollections';
import type { FirestoreData } from './subscriptions/subscriptionDecoders';
import { useSubscriptionState } from './subscriptions/useSubscriptionState';
import { useTransactionPagination } from './subscriptions/useTransactionPagination';

export type { FirestoreData };

export function useFirestoreSubscriptions(userId: string | null): FirestoreData {
  const state = useSubscriptionState(userId);
  const pagination = useTransactionPagination({
    userId,
    realtimeTransactions: state.transactions,
    setTransactionDecodeIssues: state.setTransactionDecodeIssues,
  });

  const { resetPagination } = pagination;
  const {
    clearCollections,
    resetLifecycleFlags,
    resetLoadedCollections,
    setLoadedForUserId,
    setTransactionDecodeIssues,
    retryTrigger,
  } = state;

  useEffect(() => {
    const generation = resetPagination();
    setTransactionDecodeIssues([]);
    resetLifecycleFlags();

    if (!userId) {
      clearCollections();
      setLoadedForUserId(null);
      resetLoadedCollections();
      return;
    }

    return subscribeAllUserCollections({ userId, generation, state, pagination });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, retryTrigger]);

  return {
    transactions: pagination.allTransactions,
    transactionDecodeIssues: state.transactionDecodeIssues,
    accounts: state.accounts,
    categories: state.categories,
    transactionBeneficiaries: state.transactionBeneficiaries,
    recurringPayments: state.recurringPayments,
    debts: state.debts,
    budgets: state.budgets,
    savingsGoals: state.savingsGoals,
    notifications: state.notifications,
    recurringNotificationLifecycles: state.recurringNotificationLifecycles,
    recurringNotificationLifecyclesReady: state.recurringNotificationLifecyclesReady,
    notificationPreferences: state.notificationPreferences,
    notificationPreferencesReady: state.notificationPreferencesReady,
    notificationSourcesHydrated: state.notificationSourcesHydrated,
    budgetsHydrated: state.budgetsHydrated,
    recurringHydrated: state.recurringHydrated,
    loading: state.loading,
    error: state.error,
    hasMoreTransactions: pagination.hasMoreTransactions,
    loadingMoreTransactions: pagination.loadingMoreTransactions,
    loadMoreTransactions: pagination.loadMoreTransactions,
    transactionsServerSettled: state.transactionsServerSettled,
    transactionsHeadExhaustive: state.transactionsHeadExhaustive,
    transactionsUnresolvedReason: state.transactionsUnresolvedReason,
    transactionsRetrying: state.transactionsRetrying,
    retryGeneration: state.retryTrigger,
    retryLoad: state.retryLoad,
  };
}
