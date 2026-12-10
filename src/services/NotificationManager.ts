/**
 * NotificationManager - Core engine for notification operations.
 * Handles creation, management, filtering, debouncing, and deferred OS delivery.
 */

import {
  appNotificationToBrowserPayload,
  showBrowserNotification,
} from '../lib/browserNotifications';
import type { Notification, NotificationFilter } from '../types/finance';
import { logger } from '../utils/logger';
import {
  isVersionedEventCandidate,
  isVersionedNotification,
} from '../utils/notificationEventLifecycle';
import { DeferredPresentationScheduler } from './notifications/DeferredPresentationScheduler';
import {
  buildNotificationDebounceKey,
  computeNextQuietEnd,
  isInQuietHoursWindow,
  isNotificationTypeEnabledInPrefs,
  type NotificationDraft,
  type NotificationManagerDeps,
} from './notifications/notificationDeliveryHelpers';
import { ToastQueueController } from './notifications/ToastQueueController';

let currentDeviceBrowserGate: (() => boolean) | null = null;

export function setCurrentDeviceBrowserGate(gate: (() => boolean) | null): void {
  currentDeviceBrowserGate = gate;
}

const DEBOUNCE_MS = 60000;

export class NotificationManager {
  public deps: NotificationManagerDeps;
  private debounceMap: Map<string, number> = new Map();
  private toastQueue = new ToastQueueController();
  private deferredScheduler: DeferredPresentationScheduler;

  constructor(deps: NotificationManagerDeps) {
    this.deps = deps;
    this.deferredScheduler = new DeferredPresentationScheduler({
      getNowMs: () => (this.deps.now ? this.deps.now() : Date.now()),
      getNextQuietEnd: nowMs => computeNextQuietEnd(this.deps.preferences.quietHours, nowMs),
      isInQuietHours: () => this.isInQuietHours(),
      isGateAllowed: () => this.browserNotificationGateAllows(),
      setDeferTimer: (callback, delayMs) => (
        this.deps.setDeferTimer
          ? this.deps.setDeferTimer(callback, delayMs)
          : (setTimeout(callback, delayMs) as unknown as number)
      ),
      clearDeferTimer: handle => {
        if (this.deps.clearDeferTimer) this.deps.clearDeferTimer(handle);
        else clearTimeout(handle as unknown as ReturnType<typeof setTimeout>);
      },
    });
  }

  async createNotification(notification: NotificationDraft): Promise<void> {
    const candidate = { ...notification };
    const isVersioned = isVersionedEventCandidate(candidate as Notification);
    if (isVersioned) delete candidate.revision;

    if (!isNotificationTypeEnabledInPrefs(this.deps.preferences, candidate.type)) {
      logger.info(`Notification type ${candidate.type} is disabled, skipping`);
      return;
    }

    if (!isVersioned && this.isDuplicate(candidate)) {
      logger.info('Duplicate notification detected (debounce), skipping', { notification: candidate });
      return;
    }

    try {
      const created = await this.deps.addNotification(candidate);
      if (!created) {
        logger.info('Notification already exists today, skipping toast', { notification: candidate });
        return;
      }

      if (!isVersioned) {
        this.debounceMap.set(buildNotificationDebounceKey(candidate), Date.now());
      }

      if (this.shouldShowToast(candidate)) {
        this.toastQueue.enqueue(candidate);
      }

      if (this.browserNotificationGateAllows()) {
        if (this.isInQuietHours()) {
          this.deferredScheduler.schedule(candidate);
        } else {
          void showBrowserNotification(appNotificationToBrowserPayload(candidate));
        }
      }

      logger.info('Notification created', { notification: candidate });
    } catch (error) {
      logger.error('Failed to create notification', error, { notification: candidate });
      throw error;
    }
  }

  async markAsRead(notificationId: string): Promise<void> {
    try {
      const notification = this.deps.notifications.find(item => item.id === notificationId);
      await this.deps.updateNotification(
        notificationId,
        isVersionedNotification(notification)
          ? { isRead: true, readRevision: notification.revision }
          : { isRead: true },
      );
    } catch (error) {
      logger.error('Failed to mark notification as read', error, { notificationId });
      throw error;
    }
  }

  async markAllAsRead(): Promise<void> {
    try {
      await this.deps.markAllAsRead();
    } catch (error) {
      logger.error('Failed to mark all notifications as read', error);
      throw error;
    }
  }

  async deleteNotification(notificationId: string): Promise<void> {
    try {
      const notification = this.deps.notifications.find(item => item.id === notificationId);
      if (!notification) return;
      if (isVersionedNotification(notification)) {
        await this.deps.deleteNotification(notificationId, notification.revision);
        return;
      }
      await this.deps.deleteNotification(notificationId);
    } catch (error) {
      logger.error('Failed to delete notification', error, { notificationId });
      throw error;
    }
  }

  async clearAll(): Promise<void> {
    try {
      await this.deps.clearAll();
    } catch (error) {
      logger.error('Failed to clear all notifications', error);
      throw error;
    }
  }

  getNotifications(filter?: NotificationFilter): Notification[] {
    let filtered = this.deps.notifications;
    if (filter?.type) filtered = filtered.filter(n => n.type === filter.type);
    if (filter?.isRead !== undefined) filtered = filtered.filter(n => n.isRead === filter.isRead);
    if (filter?.severity) filtered = filtered.filter(n => n.severity === filter.severity);
    return filtered;
  }

  getUnreadCount(): number {
    return this.deps.notifications.filter(n => !n.isRead).length;
  }

  isInQuietHours(): boolean {
    const nowMs = this.deps.now ? this.deps.now() : Date.now();
    return isInQuietHoursWindow(this.deps.preferences.quietHours, nowMs);
  }

  shouldShowToast(notification: NotificationDraft): boolean {
    if (this.isInQuietHours()) return false;
    return notification.severity === 'warning' || notification.severity === 'error';
  }

  shouldShowBrowserNotification(): boolean {
    return this.browserNotificationGateAllows() && !this.isInQuietHours();
  }

  cancelDeferredPresentations(): void {
    this.deferredScheduler.cancelAll();
    this.toastQueue.cancel();
  }

  cleanupDebounceMap(): void {
    const yesterday = Date.now() - 24 * 60 * 60 * 1000;
    for (const [key, timestamp] of this.debounceMap.entries()) {
      if (timestamp < yesterday) this.debounceMap.delete(key);
    }
    logger.info(`Cleaned up debounce map, ${this.debounceMap.size} entries remaining`);
  }

  private browserNotificationGateAllows(): boolean {
    if (this.deps.canShowBrowserNotification) return this.deps.canShowBrowserNotification();
    if (currentDeviceBrowserGate) return currentDeviceBrowserGate();
    return this.deps.preferences.browserNotifications.enabled;
  }

  private isDuplicate(notification: NotificationDraft): boolean {
    const lastTime = this.debounceMap.get(buildNotificationDebounceKey(notification));
    return lastTime ? Date.now() - lastTime < DEBOUNCE_MS : false;
  }
}
