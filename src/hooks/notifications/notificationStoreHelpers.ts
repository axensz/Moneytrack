import { ensureDate, localDateKey } from '../../utils/dateUtils';
import type { Notification } from '../../types/finance';
import {
  eventDocumentId,
  getEventStageRank,
  isNotificationDismissed,
  isNotificationRead,
  isVersionedEventCandidate,
  isVersionedNotification,
} from '../../utils/notificationEventLifecycle';

export const MAX_NOTIFICATIONS = 100;
export const PRUNE_DAYS = 30;
export const READ_PAGE_SIZE = 499;

export type StoredNotificationDocument = {
  id: string;
  isRead: boolean;
  createdAt?: Date;
  schemaVersion?: number;
  revision?: number;
  readRevision?: number;
};

export type EventStageState = {
  confirmed: number;
  pending: Map<symbol, number>;
};

export type NotificationBatchOp = {
  type: 'delete' | 'update';
  id: string;
  data?: Record<string, unknown>;
};

export const notificationIds = (notifications: Notification[]): string[] =>
  notifications.map((n) => n.id).filter((id): id is string => Boolean(id));

export const addOptimisticIds = (current: Set<string>, ids: string[]): Set<string> => {
  if (ids.length === 0) return current;
  const next = new Set(current);
  ids.forEach((id) => next.add(id));
  return next.size === current.size ? current : next;
};

export const removeOptimisticIds = (current: Set<string>, ids: string[]): Set<string> => {
  if (ids.length === 0 || current.size === 0) return current;
  const next = new Set(current);
  let changed = false;
  ids.forEach((id) => {
    if (next.delete(id)) changed = true;
  });
  return changed ? next : current;
};

export const effectiveEventStageRank = (state: EventStageState): number => {
  let stageRank = state.confirmed;
  state.pending.forEach((pendingStageRank) => {
    stageRank = Math.max(stageRank, pendingStageRank);
  });
  return stageRank;
};

export interface ReleaseReservationInput {
  states: Map<string, EventStageState>;
  eventKey: string;
  state: EventStageState;
  reservation: symbol;
  rawStageRank: number;
  confirmedStageRank?: number;
}

export const releaseEventStageReservation = ({
  states,
  eventKey,
  state,
  reservation,
  rawStageRank,
  confirmedStageRank,
}: ReleaseReservationInput): void => {
  state.pending.delete(reservation);
  if (confirmedStageRank !== undefined) {
    state.confirmed = Math.max(state.confirmed, confirmedStageRank);
  }
  if (
    state.pending.size === 0
    && state.confirmed === rawStageRank
    && states.get(eventKey) === state
  ) {
    states.delete(eventKey);
  }
};

export const reconcileEventStageStates = (
  sourceNotifications: readonly Notification[],
  states: Map<string, EventStageState>
): void => {
  sourceNotifications.forEach((notification) => {
    if (!isVersionedNotification(notification)) return;
    const stageRank = getEventStageRank(notification);
    if (stageRank === null) return;
    const state = states.get(notification.eventKey);
    if (!state) return;

    state.confirmed = Math.max(state.confirmed, stageRank);
    if (state.pending.size === 0 && state.confirmed === stageRank) {
      states.delete(notification.eventKey);
    }
  });
};

export const isVersionedStoredDocument = (notification: StoredNotificationDocument): boolean =>
  notification.schemaVersion === 2
  && Number.isInteger(notification.revision)
  && notification.revision! > 0;

const optionalDate = (value: unknown): Date | undefined => (
  value ? ensureDate(value as Date | string | number) : undefined
);

export const decodeNotificationDocument = (
  id: string,
  stored: Record<string, unknown>
): Notification => ({
  ...stored,
  id,
  createdAt: optionalDate(stored.createdAt) ?? new Date(),
  updatedAt: optionalDate(stored.updatedAt),
  scheduledAt: optionalDate(stored.scheduledAt),
  resolvedAt: optionalDate(stored.resolvedAt),
  dismissedAt: optionalDate(stored.dismissedAt),
  authoritySupersededAt: optionalDate(stored.authoritySupersededAt),
} as Notification);

export function generateNotificationDedupeDocId(
  notification: Omit<Notification, 'id' | 'createdAt'>
): string {
  if (isVersionedEventCandidate(notification as Notification)) {
    return eventDocumentId(notification.eventKey!);
  }
  const today = localDateKey();
  const parts: string[] = [notification.type.toUpperCase()];

  if (notification.metadata) {
    const {
      accountId,
      budgetId,
      categoryName,
      transactionId,
      recurringPaymentId,
      debtId,
      reminderKey,
    } = notification.metadata;
    const metadataKeys = [
      accountId,
      budgetId,
      categoryName?.replace(/\s+/g, '_'),
      transactionId,
      recurringPaymentId,
      debtId,
      reminderKey,
    ];
    metadataKeys.forEach((value) => {
      if (value) parts.push(value);
    });
  }

  parts.push(today);
  return parts.join('_');
}

export interface OptimisticOverlayState {
  deletedIds: ReadonlySet<string>;
  readIds: ReadonlySet<string>;
  readRevisions: ReadonlyMap<string, number>;
  dismissedRevisions: ReadonlyMap<string, number>;
}

const isVisibleNotification = (
  n: Notification,
  overlay: OptimisticOverlayState
): boolean => {
  if (n.id && overlay.deletedIds.has(n.id)) return false;
  if (n.authoritySupersededAt || n.lifecycleStatus === 'resolved') return false;
  if (isNotificationDismissed(n)) return false;
  if (n.id && isVersionedNotification(n) && overlay.dismissedRevisions.get(n.id) === n.revision) {
    return false;
  }
  return true;
};

export const projectVisibleNotifications = (
  sourceNotifications: readonly Notification[],
  overlay: OptimisticOverlayState
): Notification[] => sourceNotifications
  .filter((n) => isVisibleNotification(n, overlay))
  .map((n) => {
    if (n.id && isVersionedNotification(n)) {
      return overlay.readRevisions.get(n.id) === n.revision && !isNotificationRead(n)
        ? { ...n, isRead: true, readRevision: n.revision }
        : n;
    }
    return n.id && overlay.readIds.has(n.id) && !n.isRead ? { ...n, isRead: true } : n;
  });

export const pruneOptimisticRevisionMap = (
  current: Map<string, number>,
  sourceNotifications: readonly Notification[],
  isConfirmed: (notification: Notification) => boolean
): Map<string, number> => {
  if (current.size === 0) return current;
  const next = new Map(current);
  let changed = false;
  current.forEach((optimisticRevision, id) => {
    const notification = sourceNotifications.find((item) => item.id === id);
    if (
      !isVersionedNotification(notification)
      || notification.revision !== optimisticRevision
      || isConfirmed(notification)
    ) {
      next.delete(id);
      changed = true;
    }
  });
  return changed ? next : current;
};
