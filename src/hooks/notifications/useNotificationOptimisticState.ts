import { useEffect, useMemo, useState } from 'react';
import type { Notification } from '../../types/finance';
import {
  isNotificationDismissed,
  isNotificationRead,
} from '../../utils/notificationEventLifecycle';
import {
  notificationIds,
  projectVisibleNotifications,
  pruneOptimisticRevisionMap,
  removeOptimisticIds,
} from './notificationStoreHelpers';

export interface NotificationOptimisticControllers {
  notifications: Notification[];
  setOptimisticDeletedIds: React.Dispatch<React.SetStateAction<Set<string>>>;
  setOptimisticReadIds: React.Dispatch<React.SetStateAction<Set<string>>>;
  setOptimisticReadRevisions: React.Dispatch<React.SetStateAction<Map<string, number>>>;
  setOptimisticDismissedRevisions: React.Dispatch<React.SetStateAction<Map<string, number>>>;
}

export function useNotificationOptimisticState(
  userId: string | null,
  sourceNotifications: Notification[]
): NotificationOptimisticControllers {
  const [optimisticDeletedIds, setOptimisticDeletedIds] = useState<Set<string>>(() => new Set());
  const [optimisticReadIds, setOptimisticReadIds] = useState<Set<string>>(() => new Set());
  const [optimisticReadRevisions, setOptimisticReadRevisions] = useState<Map<string, number>>(
    () => new Map()
  );
  const [optimisticDismissedRevisions, setOptimisticDismissedRevisions] = useState<
    Map<string, number>
  >(() => new Map());

  const notifications = useMemo(
    () => projectVisibleNotifications(sourceNotifications, {
      deletedIds: optimisticDeletedIds,
      readIds: optimisticReadIds,
      readRevisions: optimisticReadRevisions,
      dismissedRevisions: optimisticDismissedRevisions,
    }),
    [
      sourceNotifications,
      optimisticDeletedIds,
      optimisticReadIds,
      optimisticReadRevisions,
      optimisticDismissedRevisions,
    ]
  );

  useEffect(() => {
    if (!userId) {
      setOptimisticDeletedIds((current) => (current.size === 0 ? current : new Set()));
      setOptimisticReadIds((current) => (current.size === 0 ? current : new Set()));
      setOptimisticReadRevisions((current) => (current.size === 0 ? current : new Map()));
      setOptimisticDismissedRevisions((current) => (current.size === 0 ? current : new Map()));
      return;
    }

    const sourceIds = new Set(notificationIds(sourceNotifications));
    const confirmedReadIds = new Set(
      sourceNotifications.filter((n) => n.id && n.isRead).map((n) => n.id!)
    );

    setOptimisticDeletedIds((current) =>
      removeOptimisticIds(current, [...current].filter((id) => !sourceIds.has(id)))
    );
    setOptimisticReadIds((current) =>
      removeOptimisticIds(
        current,
        [...current].filter((id) => !sourceIds.has(id) || confirmedReadIds.has(id))
      )
    );
    setOptimisticReadRevisions((current) =>
      pruneOptimisticRevisionMap(current, sourceNotifications, isNotificationRead)
    );
    setOptimisticDismissedRevisions((current) =>
      pruneOptimisticRevisionMap(current, sourceNotifications, isNotificationDismissed)
    );
  }, [userId, sourceNotifications]);

  return {
    notifications,
    setOptimisticDeletedIds,
    setOptimisticReadIds,
    setOptimisticReadRevisions,
    setOptimisticDismissedRevisions,
  };
}
