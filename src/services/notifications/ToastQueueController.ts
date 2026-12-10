import type { Notification } from '../../types/finance';
import {
  displayNotificationToast,
  type NotificationDraft,
} from './notificationDeliveryHelpers';

const MAX_VISIBLE_TOASTS = 3;
const MAX_WAIT_CYCLES = 10;
const TOAST_STATUS_SELECTOR = '.moneytrack-toast-host [role="status"]';

export class ToastQueueController {
  private queue: Notification[] = [];
  private isProcessing = false;
  private cancelled = false;
  private pendingTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingResolve: (() => void) | null = null;

  enqueue(notification: NotificationDraft): void {
    this.cancelled = false;
    this.queue.push({
      ...notification,
      id: `temp-${Date.now()}`,
      createdAt: new Date(),
    });
    void this.processQueue();
  }

  cancel(): void {
    this.cancelled = true;
    this.queue = [];
    if (this.pendingTimer !== null) {
      clearTimeout(this.pendingTimer);
      this.pendingTimer = null;
    }
    if (this.pendingResolve) {
      const resolve = this.pendingResolve;
      this.pendingResolve = null;
      resolve();
    }
  }

  private waitTick(): Promise<void> {
    return new Promise(resolve => {
      this.pendingResolve = resolve;
      this.pendingTimer = setTimeout(() => {
        this.pendingTimer = null;
        this.pendingResolve = null;
        resolve();
      }, 1000);
    });
  }

  private async processQueue(): Promise<void> {
    if (this.isProcessing) return;
    this.isProcessing = true;
    let waitCycles = 0;

    try {
      while (this.queue.length > 0 && !this.cancelled) {
        const visibleCount = typeof document !== 'undefined'
          ? document.querySelectorAll(TOAST_STATUS_SELECTOR).length
          : 0;
        if (visibleCount >= MAX_VISIBLE_TOASTS && waitCycles < MAX_WAIT_CYCLES) {
          waitCycles += 1;
          await this.waitTick();
          continue;
        }
        waitCycles = 0;
        const next = this.queue.shift();
        if (next && !this.cancelled) displayNotificationToast(next);
      }
    } finally {
      this.isProcessing = false;
    }
  }
}
