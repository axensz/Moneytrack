import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { db } from '../../../lib/firebaseDb';
import type { Transaction } from '../../../types/finance';
import { logger } from '../../../utils/logger';
import {
  collectDecodedTransactions,
  type TransactionDecodeIssue,
} from '../../../utils/transactionDecoder';
import {
  applyTransactionCacheMutation,
  mergePaginatedTransactions,
  mergeRealtimeAndCachedTransactions,
  subscribeTransactionCacheMutations,
  type TransactionCacheMutation,
} from '../transactionPaginationCache';
import { PAGE_SIZE, replaceTransactionDecodeIssues } from './subscriptionDecoders';

interface UseTransactionPaginationParams {
  userId: string | null;
  realtimeTransactions: Transaction[];
  setTransactionDecodeIssues: React.Dispatch<React.SetStateAction<TransactionDecodeIssue[]>>;
}

export interface PaginationMutableState {
  isMounted: boolean;
  hasMoreTransactions: boolean;
  realtimeTransactions: Transaction[];
  realtimeTransactionDocumentIds: Set<string>;
  nextPageCursor: QueryDocumentSnapshot<DocumentData> | null;
  paginationStarted: boolean;
  loadingMore: boolean;
  paginationGeneration: number;
  deletedTransactionIds: Set<string>;
  updatedTransactionsById: Map<string, Transaction>;
}

const createPaginationMutableState = (): PaginationMutableState => ({
  isMounted: true,
  hasMoreTransactions: false,
  realtimeTransactions: [],
  realtimeTransactionDocumentIds: new Set(),
  nextPageCursor: null,
  paginationStarted: false,
  loadingMore: false,
  paginationGeneration: 0,
  deletedTransactionIds: new Set(),
  updatedTransactionsById: new Map(),
});

function resetMutablePagination(state: PaginationMutableState): number {
  const generation = state.paginationGeneration + 1;
  state.paginationGeneration = generation;
  state.isMounted = true;
  state.hasMoreTransactions = false;
  state.realtimeTransactions = [];
  state.realtimeTransactionDocumentIds.clear();
  state.nextPageCursor = null;
  state.paginationStarted = false;
  state.loadingMore = false;
  state.deletedTransactionIds.clear();
  state.updatedTransactionsById.clear();
  return generation;
}

function mergePendingHistoricalUpdates(params: {
  merged: Transaction[];
  userId: string;
  realtimeTransactions: Transaction[];
  updatedById: Map<string, Transaction>;
}): Transaction[] {
  const { merged, userId, realtimeTransactions, updatedById } = params;
  const realtimeIds = new Set(
    realtimeTransactions
      .map(transaction => transaction.id)
      .filter((id): id is string => Boolean(id)),
  );
  const missingHistoricalUpdates = Array.from(updatedById.values()).filter(transaction => (
    transaction.id ? !realtimeIds.has(transaction.id) : false
  ));
  if (missingHistoricalUpdates.length === 0) return merged;

  return applyTransactionCacheMutation(
    merged,
    { userId, type: 'update', transactions: missingHistoricalUpdates },
    { insertMissingUpdates: true },
  );
}

function trackCacheMutationRefs(
  mutation: TransactionCacheMutation,
  state: PaginationMutableState,
): string[] {
  if (mutation.type === 'delete') {
    mutation.transactionIds.forEach(id => {
      state.deletedTransactionIds.add(id);
      state.updatedTransactionsById.delete(id);
    });
    return mutation.transactionIds;
  }

  mutation.transactions.forEach(transaction => {
    if (!transaction.id) return;
    state.deletedTransactionIds.delete(transaction.id);
    state.updatedTransactionsById.set(transaction.id, transaction);
  });
  return mutation.transactions
    .map(transaction => transaction.id)
    .filter((id): id is string => Boolean(id));
}

async function fetchNextTransactionsPage(params: {
  userId: string;
  cursor: QueryDocumentSnapshot<DocumentData>;
  generation: number;
  mutable: PaginationMutableState;
  setTransactionDecodeIssues: React.Dispatch<React.SetStateAction<TransactionDecodeIssue[]>>;
  setOlderTransactions: React.Dispatch<React.SetStateAction<Transaction[]>>;
  setHasMoreTransactions: React.Dispatch<React.SetStateAction<boolean>>;
}): Promise<void> {
  const {
    userId, cursor, generation, mutable,
    setTransactionDecodeIssues, setOlderTransactions, setHasMoreTransactions,
  } = params;
  const pageQuery = query(
    collection(db, `users/${userId}/transactions`),
    orderBy('date', 'desc'),
    startAfter(cursor),
    limit(PAGE_SIZE),
  );
  const snap = await getDocs(pageQuery);
  if (!mutable.isMounted || mutable.paginationGeneration !== generation) return;

  const decoded = collectDecodedTransactions(snap.docs);
  setTransactionDecodeIssues(previous => replaceTransactionDecodeIssues(
    previous,
    snap.docs.map(document => document.id),
    decoded.issues,
  ));
  const hasMore = snap.docs.length >= PAGE_SIZE;
  setOlderTransactions(previous => {
    const merged = mergePaginatedTransactions(previous, decoded.transactions, {
      deletedIds: mutable.deletedTransactionIds,
      updatedById: mutable.updatedTransactionsById,
    });
    return hasMore
      ? merged
      : mergePendingHistoricalUpdates({
          merged,
          userId,
          realtimeTransactions: mutable.realtimeTransactions,
          updatedById: mutable.updatedTransactionsById,
        });
  });
  mutable.nextPageCursor = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
  mutable.hasMoreTransactions = hasMore;
  setHasMoreTransactions(hasMore);
}

export function useTransactionPagination({
  userId,
  realtimeTransactions,
  setTransactionDecodeIssues,
}: UseTransactionPaginationParams) {
  const [olderTransactions, setOlderTransactions] = useState<Transaction[]>([]);
  const [hasMoreTransactions, setHasMoreTransactions] = useState(false);
  const [loadingMoreTransactions, setLoadingMoreTransactions] = useState(false);
  const stateRef = useRef<PaginationMutableState>(createPaginationMutableState());

  const resetPagination = useCallback((): number => {
    setOlderTransactions([]);
    setHasMoreTransactions(false);
    setLoadingMoreTransactions(false);
    return resetMutablePagination(stateRef.current);
  }, []);

  useEffect(() => {
    if (!userId) return;
    return subscribeTransactionCacheMutations(mutation => {
      if (mutation.userId !== userId) return;
      const mutable = stateRef.current;
      const affectedIds = trackCacheMutationRefs(mutation, mutable);
      setTransactionDecodeIssues(previous => replaceTransactionDecodeIssues(
        previous,
        affectedIds,
        [],
      ));
      setOlderTransactions(previous => applyTransactionCacheMutation(previous, mutation, {
        insertMissingUpdates: mutable.paginationStarted && !mutable.hasMoreTransactions,
      }));
    });
  }, [userId, setTransactionDecodeIssues]);

  const loadMoreTransactions = useCallback(async () => {
    const mutable = stateRef.current;
    const cursor = mutable.nextPageCursor;
    if (!userId || !cursor || mutable.loadingMore || !hasMoreTransactions) return;

    const generation = mutable.paginationGeneration;
    mutable.paginationStarted = true;
    mutable.loadingMore = true;
    setLoadingMoreTransactions(true);
    try {
      await fetchNextTransactionsPage({
        userId, cursor, generation, mutable,
        setTransactionDecodeIssues, setOlderTransactions, setHasMoreTransactions,
      });
    } catch (err) {
      logger.error('Error loading more transactions', err);
      throw err;
    } finally {
      if (mutable.isMounted && mutable.paginationGeneration === generation) {
        mutable.loadingMore = false;
        setLoadingMoreTransactions(false);
      }
    }
  }, [userId, hasMoreTransactions, setTransactionDecodeIssues]);

  const allTransactions = useMemo(
    () => mergeRealtimeAndCachedTransactions(realtimeTransactions, olderTransactions),
    [realtimeTransactions, olderTransactions],
  );

  return {
    allTransactions,
    hasMoreTransactions,
    loadingMoreTransactions,
    loadMoreTransactions,
    resetPagination,
    setOlderTransactions,
    setHasMoreTransactions,
    stateRef,
  };
}

export type TransactionPaginationState = ReturnType<typeof useTransactionPagination>;
