import {
  appNotificationToBrowserPayload,
  showBrowserNotification,
} from '../../lib/browserNotifications';
import {
  buildDeferredNotificationKey,
  type NotificationDraft,
} from './notificationDeliveryHelpers';

interface DeferredPresentation {
  key: string;
  handle: number;
  notification: NotificationDraft;
}

export interface DeferredSchedulerHooks {
  getNowMs: () => number;
  getNextQuietEnd: (nowMs: number) => number | null;
  isInQuietHours: () => boolean;
  isGateAllowed: () => boolean;
  setDeferTimer: (callback: () => void, delayMs: number) => number;
  clearDeferTimer: (handle: number) => void;
}

const MAX_DEFERRED_PRESENTATIONS = 32;

export class DeferredPresentationScheduler {
  private entries: Map<string, DeferredPresentation> = new Map();

  constructor(private readonly hooks: DeferredSchedulerHooks) {}

  schedule(notification: NotificationDraft): void {
    const nowMs = this.hooks.getNowMs();
    const quietEnd = this.hooks.getNextQuietEnd(nowMs);
    if (quietEnd === null) return;

    const key = buildDeferredNotificationKey(notification);
    const existing = this.entries.get(key);
    if (existing) {
      this.hooks.clearDeferTimer(existing.handle);
      this.entries.delete(key);
    }

    if (this.entries.size >= MAX_DEFERRED_PRESENTATIONS) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey !== undefined) {
        const oldest = this.entries.get(oldestKey);
        if (oldest) this.hooks.clearDeferTimer(oldest.handle);
        this.entries.delete(oldestKey);
      }
    }

    const delay = Math.max(0, quietEnd - nowMs);
    const handle = this.hooks.setDeferTimer(() => this.fire(key), delay);
    this.entries.set(key, { key, handle, notification });
  }

  cancelAll(): void {
    for (const entry of this.entries.values()) {
      this.hooks.clearDeferTimer(entry.handle);
    }
    this.entries.clear();
  }

  private fire(key: string): void {
    const entry = this.entries.get(key);
    if (!entry) return;
    this.entries.delete(key);

    if (!this.hooks.isGateAllowed()) return;
    if (this.hooks.isInQuietHours()) {
      this.schedule(entry.notification);
      return;
    }
    void showBrowserNotification(appNotificationToBrowserPayload(entry.notification));
  }
}
