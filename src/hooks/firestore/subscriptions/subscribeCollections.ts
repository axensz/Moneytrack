import {
  collection,
  doc as firestoreDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
  type DocumentData,
  type DocumentReference,
  type DocumentSnapshot,
  type Query,
  type QuerySnapshot,
} from 'firebase/firestore';
import { db } from '../../../lib/firebaseDb';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  type Account,
  type Category,
  type NotificationPreferences,
} from '../../../types/finance';
import { logger } from '../../../utils/logger';
import { collectDecodedTransactions } from '../../../utils/transactionDecoder';
import { reconcileRealtimeHeadCache } from '../transactionPaginationCache';
import {
  decodeBeneficiaries,
  decodeBudget,
  decodeDebt,
  decodeNotification,
  decodeRecurringPayment,
  decodeSavingsGoal,
  isValidAccount,
  isValidCategory,
  LOADING_TIMEOUT_MS,
  MAX_NOTIFICATIONS,
  PAGE_SIZE,
  replaceTransactionDecodeIssues,
} from './subscriptionDecoders';
import type { SubscriptionState } from './useSubscriptionState';
import type { TransactionPaginationState } from './useTransactionPagination';

interface SubscriptionContext {
  userId: string;
  base: string;
  state: SubscriptionState;
  pagination: TransactionPaginationState;
  isActive: () => boolean;
  checkAllLoaded: () => void;
  handleError: (name: string) => (err: Error) => void;
  unsubscribes: (() => void)[];
  subscribeQuery: (
    source: Query<DocumentData>,
    name: string,
    onNext: (snapshot: QuerySnapshot<DocumentData>) => void,
  ) => void;
  subscribeDocument: (
    source: DocumentReference<DocumentData>,
    name: string,
    onNext: (snapshot: DocumentSnapshot<DocumentData>) => void,
  ) => void;
}

function attachTransactionsSubscription(ctx: SubscriptionContext): void {
  const { userId, base, state, pagination, isActive, checkAllLoaded, handleError, unsubscribes } = ctx;
  const mutable = pagination.stateRef.current;
  unsubscribes.push(onSnapshot(
    query(collection(db, `${base}/transactions`), orderBy('date', 'desc'), limit(PAGE_SIZE)),
    { includeMetadataChanges: true },
    snap => {
      if (!isActive()) return;
      const settledFromServer = !snap.metadata.fromCache && !snap.metadata.hasPendingWrites;
      state.setTransactionsServerSettledForUserId(settledFromServer ? userId : null);
      state.setTransactionsHeadExhaustiveForUserId(
        settledFromServer && snap.docs.length < PAGE_SIZE ? userId : null,
      );
      state.setTransactionsReadiness({
        userId,
        reason: settledFromServer ? null : snap.metadata.fromCache ? 'cache' : 'pending-writes',
        retrying: false,
      });

      const decoded = collectDecodedTransactions(snap.docs);
      const nextTransactions = decoded.transactions;
      const currentDocumentIds = snap.docs.map(document => document.id);
      state.setTransactionDecodeIssues(previous => replaceTransactionDecodeIssues(
        previous,
        [...mutable.realtimeTransactionDocumentIds, ...currentDocumentIds],
        decoded.issues,
      ));

      if (mutable.paginationStarted || mutable.realtimeTransactions.length >= PAGE_SIZE) {
        const previousRealtime = mutable.realtimeTransactions;
        pagination.setOlderTransactions(previous => reconcileRealtimeHeadCache(
          previous,
          previousRealtime,
          nextTransactions,
          {
            deletedIds: mutable.deletedTransactionIds,
            updatedById: mutable.updatedTransactionsById,
          },
        ));
      }
      mutable.realtimeTransactions = nextTransactions;
      mutable.realtimeTransactionDocumentIds = new Set(currentDocumentIds);
      state.setTransactions(nextTransactions);

      if (!mutable.paginationStarted) {
        mutable.nextPageCursor = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
        const hasMore = snap.docs.length >= PAGE_SIZE;
        mutable.hasMoreTransactions = hasMore;
        pagination.setHasMoreTransactions(hasMore);
      }
      state.loadedCollectionsRef.current.transactions = true;
      state.markNotificationSource('transactions', userId);
      checkAllLoaded();
    },
    handleError('transacciones'),
  ));
}

function attachCoreSubscriptions(ctx: SubscriptionContext): void {
  const { base, state, checkAllLoaded, subscribeQuery, subscribeDocument } = ctx;

  subscribeQuery(collection(db, `${base}/accounts`), 'cuentas', snap => {
    state.setAccounts(snap.docs
      .filter(doc => isValidAccount(doc.data()))
      .map(doc => ({ id: doc.id, ...doc.data() })) as Account[]);
    state.loadedCollectionsRef.current.accounts = true;
    checkAllLoaded();
  });

  subscribeQuery(collection(db, `${base}/categories`), 'categorías', snap => {
    state.setCategories(snap.docs
      .filter(doc => isValidCategory(doc.data()))
      .map(doc => ({ id: doc.id, ...doc.data() })) as Category[]);
    state.loadedCollectionsRef.current.categories = true;
    checkAllLoaded();
  });

  subscribeDocument(firestoreDoc(db, `${base}/settings/beneficiaries`), 'personas', snap => {
    state.setTransactionBeneficiaries(decodeBeneficiaries(snap));
  });
}

function attachSecondarySubscriptions(ctx: SubscriptionContext): void {
  const { userId, base, state, checkAllLoaded, subscribeQuery } = ctx;

  subscribeQuery(
    query(collection(db, `${base}/recurringPayments`), orderBy('dueDay', 'asc')),
    'pagos recurrentes',
    snap => {
      state.setRecurringPayments(snap.docs.map(decodeRecurringPayment));
      state.loadedCollectionsRef.current.recurringPayments = true;
      state.markNotificationSource('recurringPayments', userId);
      checkAllLoaded();
    },
  );

  subscribeQuery(
    query(collection(db, `${base}/debts`), orderBy('createdAt', 'desc')),
    'deudas',
    snap => {
      state.setDebts(snap.docs.map(decodeDebt));
      state.loadedCollectionsRef.current.debts = true;
      state.markNotificationSource('debts', userId);
      checkAllLoaded();
    },
  );

  subscribeQuery(collection(db, `${base}/budgets`), 'presupuestos', snap => {
    state.setBudgets(snap.docs.map(decodeBudget));
    state.loadedCollectionsRef.current.budgets = true;
    state.markNotificationSource('budgets', userId);
    checkAllLoaded();
  });

  subscribeQuery(
    query(collection(db, `${base}/savingsGoals`), orderBy('createdAt', 'desc')),
    'metas de ahorro',
    snap => {
      state.setSavingsGoals(snap.docs.map(decodeSavingsGoal));
      state.loadedCollectionsRef.current.savingsGoals = true;
      checkAllLoaded();
    },
  );
}

function attachNotificationSubscriptions(ctx: SubscriptionContext): void {
  const { userId, base, state, isActive, checkAllLoaded, unsubscribes, subscribeQuery, subscribeDocument } = ctx;

  subscribeQuery(
    query(collection(db, `${base}/notifications`), orderBy('createdAt', 'desc'), limit(MAX_NOTIFICATIONS)),
    'notificaciones',
    snap => {
      state.setNotifications(snap.docs.map(decodeNotification));
      state.loadedCollectionsRef.current.notifications = true;
      checkAllLoaded();
    },
  );

  unsubscribes.push(onSnapshot(
    query(collection(db, `${base}/notifications`), where('type', '==', 'recurring')),
    snap => {
      if (!isActive()) return;
      state.setRecurringNotificationLifecycleState({
        userId,
        notifications: snap.docs.map(decodeNotification),
      });
    },
    err => {
      logger.error('Error en lifecycles de pagos recurrentes', err);
      if (!isActive()) return;
      state.setError(new Error(`Error al cargar lifecycles de pagos recurrentes: ${err.message}`));
      state.setRecurringNotificationLifecycleState(null);
    },
  ));

  subscribeDocument(
    firestoreDoc(db, `${base}/notificationPreferences/settings`),
    'preferencias de notificaciones',
    snap => {
      state.setNotificationPreferencesState({
        userId,
        preferences: snap.exists()
          ? snap.data() as NotificationPreferences
          : DEFAULT_NOTIFICATION_PREFERENCES,
      });
      state.loadedCollectionsRef.current.notificationPreferences = true;
      checkAllLoaded();
    },
  );
}

export function subscribeAllUserCollections(params: {
  userId: string;
  generation: number;
  state: SubscriptionState;
  pagination: TransactionPaginationState;
}): () => void {
  const { userId, generation, state, pagination } = params;
  const isActive = () => (
    pagination.stateRef.current.isMounted
    && pagination.stateRef.current.paginationGeneration === generation
  );

  const checkAllLoaded = () => {
    const { transactions, accounts, categories } = state.loadedCollectionsRef.current;
    if (transactions && accounts && categories) state.setLoadedForUserId(userId);
  };

  const handleError = (name: string) => (err: Error) => {
    logger.error(`Error en ${name}`, err);
    if (!isActive()) return;
    state.setError(new Error(`Error al cargar ${name}: ${err.message}`));
    if (name === 'transacciones') {
      state.setTransactionsServerSettledForUserId(null);
      state.setTransactionsHeadExhaustiveForUserId(null);
      state.setTransactionsReadiness({ userId, reason: 'error', retrying: false });
    }
    state.setLoadedForUserId(userId);
  };

  state.resetLoadedCollections();
  const unsubscribes: (() => void)[] = [];

  const ctx: SubscriptionContext = {
    userId,
    base: `users/${userId}`,
    state,
    pagination,
    isActive,
    checkAllLoaded,
    handleError,
    unsubscribes,
    subscribeQuery: (source, name, onNext) => {
      unsubscribes.push(onSnapshot(
        source,
        snapshot => { if (isActive()) onNext(snapshot); },
        handleError(name),
      ));
    },
    subscribeDocument: (source, name, onNext) => {
      unsubscribes.push(onSnapshot(
        source,
        snapshot => { if (isActive()) onNext(snapshot); },
        handleError(name),
      ));
    },
  };

  const timeoutId = setTimeout(() => {
    if (!isActive()) return;
    const { transactions, accounts, categories } = state.loadedCollectionsRef.current;
    if (!transactions || !accounts || !categories) {
      logger.warn('Timeout: No se pudieron cargar los datos principales');
      state.setError(new Error('Tiempo de espera agotado. Verifica tu conexión.'));
      state.setLoadedForUserId(userId);
    }
  }, LOADING_TIMEOUT_MS);

  attachTransactionsSubscription(ctx);
  attachCoreSubscriptions(ctx);
  attachSecondarySubscriptions(ctx);
  attachNotificationSubscriptions(ctx);

  return () => {
    pagination.stateRef.current.isMounted = false;
    clearTimeout(timeoutId);
    unsubscribes.forEach(unsub => unsub());
  };
}
