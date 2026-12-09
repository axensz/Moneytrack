import type { Notification } from '../../types/finance';
import {
  displayNotificationToast,
  type NotificationDraft,
} from './notificationDeliveryHelpers';

const MAX_VISIBLE_TOASTS = 3;

export class ToastQueueController {
  private queue: Notification[] = [];
  private isProcessing = false;

  enqueue(notification: NotificationDraft): void {
    this.queue.push({
      ...notification,
      id: `temp-${Date.now()}`,
      createdAt: new Date(),
    });
    void this.processQueue();
  }

  private async processQueue(): Promise<void> {
    if (this.isProcessing) return;
    this.isProcessing = true;

    while (this.queue.length > 0) {
      const visibleCount = document.querySelectorAll('[role="status"]').length;
      if (visibleCount >= MAX_VISIBLE_TOASTS) {
        await new Promise(resolve => setTimeout(resolve, 1000));
        continue;
      }
      const next = this.queue.shift();
      if (next) displayNotificationToast(next);
    }

    this.isProcessing = false;
  }
}
