import { deleteDoc, doc, getDoc, updateDoc } from 'firebase/firestore';
import { db } from '../../lib/firebaseDb';
import type { Notification } from '../../types/finance';
import { logger } from '../../utils/logger';
import {
  isNotificationRead,
  isVersionedNotification,
} from '../../utils/notificationEventLifecycle';
import {
  commitNotificationBatches,
  dismissVersionedNotificationInFirestore,
  readAllNotificationDocuments,
} from './notificationFirestoreOps';
import {
  addOptimisticIds,
  isVersionedStoredDocument,
  notificationIds,
  removeOptimisticIds,
} from './notificationStoreHelpers';
import type { NotificationOptimisticControllers } from './useNotificationOptimisticState';

export interface NotificationMutationContext {
  userId: string | null;
  hasExternalNotifications: boolean;
  firestoreNotificationsRef: React.MutableRefObject<Notification[]>;
  visibleNotificationsRef: React.MutableRefObject<Notification[]>;
  setFirestoreNotifications: React.Dispatch<React.SetStateAction<Notification[]>>;
  setLocalNotifications: React.Dispatch<React.SetStateAction<Notification[]>>;
  optimistic: NotificationOptimisticControllers;
}

const applyOptimisticUpdate = (
  ctx: NotificationMutationContext,
  id: string,
  current: Notification | undefined,
  updates: Partial<Notification>
): void => {
  if (!ctx.hasExternalNotifications) {
    ctx.setFirestoreNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, ...updates } : n))
    );
    return;
  }
  if (isVersionedNotification(current) && updates.readRevision === current.revision) {
    ctx.optimistic.setOptimisticReadRevisions((revs) => new Map(revs).set(id, current.revision!));
  } else if (isVersionedNotification(current) && updates.dismissedRevision === current.revision) {
    ctx.optimistic.setOptimisticDismissedRevisions((revs) => new Map(revs).set(id, current.revision!));
  } else if (updates.isRead === true) {
    ctx.optimistic.setOptimisticReadIds((cur) => addOptimisticIds(cur, [id]));
  } else if (updates.isRead === false) {
    ctx.optimistic.setOptimisticReadIds((cur) => removeOptimisticIds(cur, [id]));
  }
};

const rollbackOptimisticUpdate = (input: {
  ctx: NotificationMutationContext;
  id: string;
  current: Notification | undefined;
  updates: Partial<Notification>;
  previousNotifications: Notification[];
}): void => {
  const { ctx, id, current, updates, previousNotifications } = input;
  if (!ctx.hasExternalNotifications) {
    ctx.setFirestoreNotifications(previousNotifications);
    return;
  }
  if (isVersionedNotification(current) && updates.readRevision === current.revision) {
    ctx.optimistic.setOptimisticReadRevisions((revs) => {
      const next = new Map(revs);
      next.delete(id);
      return next;
    });
  } else if (isVersionedNotification(current) && updates.dismissedRevision === current.revision) {
    ctx.optimistic.setOptimisticDismissedRevisions((revs) => {
      const next = new Map(revs);
      next.delete(id);
      return next;
    });
  } else if (updates.isRead === true) {
    ctx.optimistic.setOptimisticReadIds((cur) => removeOptimisticIds(cur, [id]));
  }
};

export async function executeUpdateNotification(
  ctx: NotificationMutationContext,
  id: string,
  updates: Partial<Notification>
): Promise<void> {
  if (!ctx.userId) {
    ctx.setLocalNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, ...updates } : n)));
    return;
  }

  const previousNotifications = ctx.visibleNotificationsRef.current;
  const current = previousNotifications.find((notification) => notification.id === id);
  applyOptimisticUpdate(ctx, id, current, updates);

  try {
    await updateDoc(doc(db, `users/${ctx.userId}/notifications`, id), updates);
  } catch (error) {
    rollbackOptimisticUpdate({ ctx, id, current, updates, previousNotifications });
    logger.error('Failed to update notification', error);
    throw error;
  }
}

async function dismissVersionedNotification(
  ctx: NotificationMutationContext,
  id: string,
  revision: number
): Promise<void> {
  const now = new Date();
  if (!ctx.userId) {
    ctx.setLocalNotifications((list) => list.map((n) => (
      n.id === id ? { ...n, dismissedRevision: revision, dismissedAt: now } : n
    )));
    return;
  }

  const visible = ctx.visibleNotificationsRef.current.find((n) => n.id === id);
  const hasVisibleRevision = isVersionedNotification(visible) && visible.revision === revision;
  const rollbackDismissal = () => {
    if (ctx.hasExternalNotifications) {
      ctx.optimistic.setOptimisticDismissedRevisions((revisions) => {
        if (revisions.get(id) !== revision) return revisions;
        const next = new Map(revisions);
        next.delete(id);
        return next;
      });
    } else if (hasVisibleRevision) {
      ctx.setFirestoreNotifications((list) => list.map((n) => (
        isVersionedNotification(n) && n.id === id && n.revision === revision
          ? { ...n, dismissedRevision: undefined, dismissedAt: undefined }
          : n
      )));
    }
  };

  if (ctx.hasExternalNotifications && hasVisibleRevision) {
    ctx.optimistic.setOptimisticDismissedRevisions((revs) => new Map(revs).set(id, revision));
  } else if (!ctx.hasExternalNotifications && hasVisibleRevision) {
    ctx.setFirestoreNotifications((list) => list.map((n) => (
      n.id === id ? { ...n, dismissedRevision: revision, dismissedAt: now } : n
    )));
  }

  try {
    const dismissed = await dismissVersionedNotificationInFirestore(ctx.userId, id, revision, now);
    if (dismissed) return;
  } catch (error) {
    rollbackDismissal();
    throw error;
  }
  rollbackDismissal();
}

export async function executeDeleteNotification(
  ctx: NotificationMutationContext,
  id: string,
  expectedRevision?: number
): Promise<void> {
  let current = ctx.firestoreNotificationsRef.current.find((n) => n.id === id);
  if (ctx.userId && !current) {
    const snapshot = await getDoc(doc(db, `users/${ctx.userId}/notifications`, id));
    if (!snapshot.exists()) return;
    current = { ...snapshot.data(), id } as Notification;
  }

  if (isVersionedNotification(current)) {
    const revision = expectedRevision ?? current.revision;
    if (revision !== current.revision) return;
    await dismissVersionedNotification(ctx, id, revision);
    return;
  }

  // Absence is not proof of legacy. A physical delete needs a confirmed legacy document.
  if (!current) return;
  if (!ctx.userId) {
    ctx.setLocalNotifications((prev) => prev.filter((n) => n.id !== id));
    return;
  }

  const previousNotifications = ctx.visibleNotificationsRef.current;
  if (ctx.hasExternalNotifications) {
    ctx.optimistic.setOptimisticDeletedIds((cur) => addOptimisticIds(cur, [id]));
  } else {
    ctx.setFirestoreNotifications((prev) => prev.filter((n) => n.id !== id));
  }

  try {
    await deleteDoc(doc(db, `users/${ctx.userId}/notifications`, id));
  } catch (error) {
    if (ctx.hasExternalNotifications) {
      ctx.optimistic.setOptimisticDeletedIds((cur) => removeOptimisticIds(cur, [id]));
    } else {
      ctx.setFirestoreNotifications(previousNotifications);
    }
    logger.error('Failed to delete notification', error);
    throw error;
  }
}

export async function executeClearAllNotifications(
  ctx: NotificationMutationContext
): Promise<void> {
  const now = new Date();
  if (!ctx.userId) {
    ctx.setLocalNotifications((current) => current.flatMap((n) => (
      isVersionedNotification(n)
        ? [{ ...n, dismissedRevision: n.revision, dismissedAt: now }]
        : []
    )));
    return;
  }

  const previousNotifications = [...ctx.visibleNotificationsRef.current];
  const legacyVisibleIds = notificationIds(
    previousNotifications.filter((n) => !isVersionedNotification(n))
  );
  const versionedVisible = previousNotifications.filter(isVersionedNotification);

  if (ctx.hasExternalNotifications) {
    ctx.optimistic.setOptimisticDeletedIds((cur) => addOptimisticIds(cur, legacyVisibleIds));
    ctx.optimistic.setOptimisticDismissedRevisions((cur) => {
      const next = new Map(cur);
      versionedVisible.forEach((n) => next.set(n.id!, n.revision));
      return next;
    });
  } else {
    ctx.setFirestoreNotifications((current) => current.flatMap((n) => (
      isVersionedNotification(n)
        ? [{ ...n, dismissedRevision: n.revision, dismissedAt: now }]
        : []
    )));
  }

  try {
    const stored = await readAllNotificationDocuments(ctx.userId);
    const ops = stored.map((n) => (
      isVersionedStoredDocument(n)
        ? { type: 'update' as const, id: n.id, data: { dismissedRevision: n.revision, dismissedAt: now } }
        : { type: 'delete' as const, id: n.id }
    ));
    await commitNotificationBatches(ctx.userId, ops);
    logger.info(`All notifications cleared successfully (${ops.length})`);
  } catch (error) {
    if (ctx.hasExternalNotifications) {
      ctx.optimistic.setOptimisticDeletedIds((cur) => removeOptimisticIds(cur, legacyVisibleIds));
      ctx.optimistic.setOptimisticDismissedRevisions((cur) => {
        const next = new Map(cur);
        versionedVisible.forEach((n) => next.delete(n.id!));
        return next;
      });
    } else {
      ctx.setFirestoreNotifications(previousNotifications);
    }
    logger.error('Failed to clear all notifications', error);
    throw error;
  }
}

export async function executeMarkAllNotificationsRead(
  ctx: NotificationMutationContext
): Promise<void> {
  if (!ctx.userId) {
    ctx.setLocalNotifications((current) => current.map((n) => (
      isVersionedNotification(n) ? { ...n, isRead: true, readRevision: n.revision } : { ...n, isRead: true }
    )));
    return;
  }

  const previousNotifications = [...ctx.visibleNotificationsRef.current];
  const unreadNotifications = previousNotifications.filter((n) => !isNotificationRead(n));
  const legacyUnreadIds = notificationIds(
    unreadNotifications.filter((n) => !isVersionedNotification(n))
  );
  const versionedUnread = unreadNotifications.filter(isVersionedNotification);

  if (ctx.hasExternalNotifications) {
    ctx.optimistic.setOptimisticReadIds((cur) => addOptimisticIds(cur, legacyUnreadIds));
    ctx.optimistic.setOptimisticReadRevisions((cur) => {
      const next = new Map(cur);
      versionedUnread.forEach((n) => next.set(n.id!, n.revision));
      return next;
    });
  } else {
    ctx.setFirestoreNotifications((current) => current.map((n) => (
      isVersionedNotification(n) ? { ...n, isRead: true, readRevision: n.revision } : { ...n, isRead: true }
    )));
  }

  try {
    const stored = await readAllNotificationDocuments(ctx.userId);
    const ops = stored
      .filter((n) => (
        isVersionedStoredDocument(n) ? n.readRevision !== n.revision : !n.isRead
      ))
      .map((n) => ({
        type: 'update' as const,
        id: n.id,
        data: isVersionedStoredDocument(n)
          ? { isRead: true, readRevision: n.revision }
          : { isRead: true },
      }));
    await commitNotificationBatches(ctx.userId, ops);
    logger.info(`Marked ${ops.length} notifications as read`);
  } catch (error) {
    if (ctx.hasExternalNotifications) {
      ctx.optimistic.setOptimisticReadIds((cur) => removeOptimisticIds(cur, legacyUnreadIds));
      ctx.optimistic.setOptimisticReadRevisions((cur) => {
        const next = new Map(cur);
        versionedUnread.forEach((n) => next.delete(n.id!));
        return next;
      });
    } else {
      ctx.setFirestoreNotifications(previousNotifications);
    }
    logger.error('Failed to mark all as read', error);
    throw error;
  }
}
