import toast from 'react-hot-toast';
import type { Notification, NotificationPreferences } from '../../types/finance';
import { localDateKey } from '../../utils/dateUtils';

export interface NotificationManagerDeps {
  /** Devuelve true si creó la notificación; false si ya existía (dedup diario). */
  addNotification: (notification: Omit<Notification, 'id' | 'createdAt'>) => Promise<boolean>;
  updateNotification: (id: string, updates: Partial<Notification>) => Promise<void>;
  deleteNotification: (id: string, expectedRevision?: number) => Promise<void>;
  clearAll: () => Promise<void>;
  markAllAsRead: () => Promise<void>;
  notifications: Notification[];
  preferences: NotificationPreferences;
  canShowBrowserNotification?: () => boolean;
  now?: () => number;
  setDeferTimer?: (callback: () => void, delayMs: number) => number;
  clearDeferTimer?: (handle: number) => void;
}

export type NotificationDraft = Omit<Notification, 'id' | 'createdAt'>;

export function isInQuietHoursWindow(
  quietHours: NotificationPreferences['quietHours'],
  nowMs: number,
): boolean {
  if (!quietHours.enabled) return false;
  const { startHour, endHour } = quietHours;
  if (startHour === endHour) return false;

  const currentHour = new Date(nowMs).getHours();
  return startHour < endHour
    ? currentHour >= startHour && currentHour < endHour
    : currentHour >= startHour || currentHour < endHour;
}

export function computeNextQuietEnd(
  quietHours: NotificationPreferences['quietHours'],
  nowMs: number,
): number | null {
  if (!quietHours.enabled || quietHours.startHour === quietHours.endHour) return null;
  const end = new Date(nowMs);
  end.setHours(quietHours.endHour, 0, 0, 0);
  if (end.getTime() <= nowMs) end.setDate(end.getDate() + 1);
  return end.getTime();
}

export function isNotificationTypeEnabledInPrefs(
  preferences: NotificationPreferences,
  type: Notification['type'],
): boolean {
  const { enabled } = preferences;
  switch (type) {
    case 'budget':
      return enabled.budget;
    case 'recurring':
      return enabled.recurring;
    case 'unusual_spending':
      return enabled.unusualSpending;
    case 'low_balance':
      return enabled.lowBalance;
    case 'debt':
      return enabled.debt;
    case 'info':
    default:
      return true;
  }
}

export function buildNotificationDebounceKey(notification: NotificationDraft): string {
  const parts = [notification.type, notification.title, localDateKey()];
  const metadata = notification.metadata;
  if (metadata) {
    for (const key of [
      metadata.budgetId,
      metadata.recurringPaymentId,
      metadata.transactionId,
      metadata.accountId,
      metadata.debtId,
      metadata.reminderKey,
    ]) {
      if (key) parts.push(key);
    }
  }
  return parts.join(':');
}

export function buildDeferredNotificationKey(notification: NotificationDraft): string {
  const eventKey = notification.eventKey ?? `${notification.type}:${notification.title}`;
  const revision = notification.revision ?? 0;
  return `${eventKey}#${revision}`;
}

export function displayNotificationToast(notification: Notification): void {
  const options = { duration: 5000, position: 'top-right' as const };
  switch (notification.severity) {
    case 'error':
      toast.error(notification.message, options);
      break;
    case 'warning':
      toast(notification.message, {
        ...options,
        icon: '⚠️',
        style: {
          background: 'var(--warning-muted)',
          color: 'var(--warning)',
          border: '1px solid var(--warning)',
        },
      });
      break;
    case 'success':
      toast.success(notification.message, options);
      break;
    case 'info':
    default:
      toast(notification.message, options);
      break;
  }
}
