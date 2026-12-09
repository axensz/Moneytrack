/**
 * Hook para almacenamiento de notificaciones.
 * Soporta Firebase (usuario autenticado) y localStorage (modo invitado).
 * Fachada retrocompatible que delega en `src/hooks/notifications/*`.
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import {
  collection,
  limit as firestoreLimit,
  onSnapshot,
  orderBy,
  query,
} from 'firebase/firestore';
import { db } from '../lib/firebaseDb';
import type { Notification } from '../types/finance';
import { ensureDate } from '../utils/dateUtils';
import { logger } from '../utils/logger';
import { isVersionedNotification } from '../utils/notificationEventLifecycle';
import { useLocalStorage } from './useLocalStorage';
import {
  executeClearAllNotifications,
  executeDeleteNotification,
  executeMarkAllNotificationsRead,
  executeUpdateNotification,
  type NotificationMutationContext,
} from './notifications/notificationBulkActions';
import {
  executeAddNotification,
  pruneOldFirestoreNotifications,
} from './notifications/notificationFirestoreOps';
import {
  decodeNotificationDocument,
  MAX_NOTIFICATIONS,
  PRUNE_DAYS,
  reconcileEventStageStates,
  type EventStageState,
} from './notifications/notificationStoreHelpers';
import { useNotificationOptimisticState } from './notifications/useNotificationOptimisticState';

function useFirestoreNotificationSubscription(
  userId: string | null,
  hasExternalNotifications: boolean
) {
  const [firestoreNotifications, setFirestoreNotifications] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (hasExternalNotifications) {
      setLoading(false);
      return;
    }
    if (!userId) {
      setFirestoreNotifications([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    const notificationsQuery = query(
      collection(db, `users/${userId}/notifications`),
      orderBy('createdAt', 'desc'),
      firestoreLimit(MAX_NOTIFICATIONS)
    );

    const unsubscribe = onSnapshot(
      notificationsQuery,
      (snapshot) => {
        const data = snapshot.docs.map((snapshotDoc) =>
          decodeNotificationDocument(snapshotDoc.id, snapshotDoc.data() as Record<string, unknown>)
        );
        setFirestoreNotifications(data);
        setLoading(false);
      },
      (err) => {
        logger.error('Error en notificaciones', err);
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [userId, hasExternalNotifications]);

  return { firestoreNotifications, setFirestoreNotifications, loading };
}

function useNotificationPruneEffect(input: {
  userId: string | null;
  loading: boolean;
  localNotificationsRef: React.MutableRefObject<Notification[]>;
  setLocalNotifications: React.Dispatch<React.SetStateAction<Notification[]>>;
}) {
  const { userId, loading, localNotificationsRef, setLocalNotifications } = input;
  useEffect(() => {
    if (loading) return;
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - PRUNE_DAYS);

    if (userId) {
      void pruneOldFirestoreNotifications(userId, cutoffDate);
      return;
    }

    const currentLocal = localNotificationsRef.current;
    const fresh = currentLocal.filter((notification) => (
      isVersionedNotification(notification)
      || (notification.createdAt && ensureDate(notification.createdAt) >= cutoffDate)
    ));
    if (fresh.length !== currentLocal.length) {
      setLocalNotifications(fresh);
      logger.info(`Pruned ${currentLocal.length - fresh.length} old notifications`);
    }
  }, [userId, loading, localNotificationsRef, setLocalNotifications]);
}

export function useNotificationStore(
  userId: string | null,
  externalNotifications?: Notification[]
) {
  const hasExternalNotifications = externalNotifications !== undefined;
  const { firestoreNotifications, setFirestoreNotifications, loading } =
    useFirestoreNotificationSubscription(userId, hasExternalNotifications);

  const [localNotifications, setLocalNotifications] = useLocalStorage<Notification[]>(
    'notifications',
    []
  );
  const firestoreNotificationsRef = useRef<Notification[]>([]);
  const visibleNotificationsRef = useRef<Notification[]>([]);
  const localNotificationsRef = useRef<Notification[]>([]);
  const eventStageStatesRef = useRef<Map<string, EventStageState>>(new Map());
  localNotificationsRef.current = localNotifications;

  const sourceNotifications = externalNotifications ?? (userId ? firestoreNotifications : localNotifications);
  reconcileEventStageStates(sourceNotifications, eventStageStatesRef.current);

  const optimistic = useNotificationOptimisticState(userId, sourceNotifications);
  firestoreNotificationsRef.current = sourceNotifications;
  visibleNotificationsRef.current = optimistic.notifications;

  useNotificationPruneEffect({ userId, loading, localNotificationsRef, setLocalNotifications });

  const currentCtx: NotificationMutationContext = {
    userId,
    hasExternalNotifications,
    firestoreNotificationsRef,
    visibleNotificationsRef,
    setFirestoreNotifications,
    setLocalNotifications,
    optimistic,
  };
  const mutationCtxRef = useRef<NotificationMutationContext>(currentCtx);
  mutationCtxRef.current = currentCtx;

  const addNotification = useCallback(
    async (notification: Omit<Notification, 'id' | 'createdAt'>): Promise<boolean> =>
      executeAddNotification({
        userId, notification, firestoreNotificationsRef, localNotificationsRef,
        eventStageStatesRef, setLocalNotifications,
      }),
    [userId, setLocalNotifications]
  );

  const updateNotification = useCallback(
    async (id: string, updates: Partial<Notification>) =>
      executeUpdateNotification(mutationCtxRef.current, id, updates),
    []
  );

  const deleteNotification = useCallback(
    async (id: string, expectedRevision?: number) =>
      executeDeleteNotification(mutationCtxRef.current, id, expectedRevision),
    []
  );

  const clearAll = useCallback(
    async () => executeClearAllNotifications(mutationCtxRef.current),
    []
  );

  const markAllAsRead = useCallback(
    async () => executeMarkAllNotificationsRead(mutationCtxRef.current),
    []
  );

  return {
    notifications: optimistic.notifications,
    loading,
    addNotification,
    updateNotification,
    deleteNotification,
    clearAll,
    markAllAsRead,
  };
}
