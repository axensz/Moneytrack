import type {
  RegisterNotificationDeviceInput,
  SanitizedDeviceStatus,
  TestDeliveryResult,
} from '../../lib/notificationDeviceApi';
import type { NativePushInspection } from '../../lib/webPush';

export const OWNER_KEY = 'moneytrack.notificationDeviceOwner.v1';
export const CONFIRMED_KEY = 'moneytrack.notificationBackendConfirmed.v1';
export const CONFIRMED_MAX = 32;
export const CLEANUP_TIMEOUT_MS = 1500;

export type ActionReason =
  | 'permission-required'
  | 'permission-blocked'
  | 'ios-install-required'
  | 'subscription-missing'
  | 'registration-missing'
  | 'endpoint-expired'
  | 'account-mismatch'
  | 'vapid-key-mismatch';

export type StableDeviceState =
  | { kind: 'active'; accountScope: string; timeZone: string }
  | { kind: 'action-required'; reason: ActionReason }
  | { kind: 'unavailable'; reason: 'unsupported' | 'insecure-context' | 'not-configured' };

export type CurrentDeviceState =
  | { kind: 'guest' }
  | { kind: 'checking' }
  | { kind: 'active'; accountScope: string; timeZone: string }
  | { kind: 'action-required'; reason: ActionReason }
  | { kind: 'unavailable'; reason: 'unsupported' | 'insecure-context' | 'not-configured' }
  | { kind: 'check-failed'; previous?: StableDeviceState };

export type DeviceActionResult =
  | { kind: 'success'; message: string; action?: 'activate' | 'disable' | 'test' | 'time-zone' }
  | { kind: 'rate-limited'; retryAt: string }
  | { kind: 'error'; message: string };

export type DevicePendingAction = 'check' | 'activate' | 'disable' | 'test' | 'time-zone' | null;

export interface CurrentDeviceNotifications {
  state: CurrentDeviceState;
  pendingAction: DevicePendingAction;
  result: DeviceActionResult | null;
  reconcile(): Promise<void>;
  activate(): Promise<void>;
  disable(): Promise<void>;
  sendTest(): Promise<void>;
  updateTimeZone(): Promise<void>;
  prepareForSignOut(): Promise<void>;
  /**
   * The foreground OS-presentation gate consumed by NotificationManager to
   * decide whether a foreground event may raise an OS notification.
   */
  canShowBrowserNotification(): boolean;
}

export interface DeviceApiLike {
  register: (input: RegisterNotificationDeviceInput) => Promise<SanitizedDeviceStatus>;
  status: (input: { deviceId: string }) => Promise<SanitizedDeviceStatus>;
  revoke: (input: { deviceId: string }) => Promise<void>;
  sendTest: (input: { deviceId: string; testRequestId: string }) => Promise<TestDeliveryResult>;
}

export interface WebPushLike {
  inspectNativePush: (vapidKey: string) => Promise<NativePushInspection>;
  subscribeCurrentDevice: (
    registration: ServiceWorkerRegistration,
    vapidKey: string,
  ) => Promise<PushSubscription>;
  unsubscribeCurrentDevice: (registration: ServiceWorkerRegistration) => Promise<boolean>;
  getOrCreateDeviceId: () => string;
  getLocalSubscription: (registration: ServiceWorkerRegistration) => Promise<PushSubscription | null>;
}

export type WorkerMessage =
  | { type: 'NOTIFICATIONS_SET_ACCOUNT'; accountScope: string }
  | { type: 'NOTIFICATIONS_CLEAR_ACCOUNT'; accountScope: string };

export interface CurrentDeviceDeps {
  configuredVapidKey: string;
  deviceApi: DeviceApiLike;
  webPush: WebPushLike;
  postToWorker: (message: WorkerMessage) => void;
  requestPermission: () => Promise<NotificationPermission>;
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  resolveBrowserTimeZone: () => string;
  getPreferenceTimeZone: () => string | undefined;
  updatePreferences: (updates: { timeZone: string }) => Promise<void>;
  hasServiceWorkerClient: () => boolean;
  /** Legacy compatibility gate: browserNotifications.enabled && permission granted. */
  legacyGate: () => boolean;
  /** Solo el permiso de notificaciones del navegador está concedido. */
  permissionGranted: () => boolean;
  runtimeDocumentPresent: () => boolean;
  now: () => number;
}

export interface OwnerRecord {
  userId: string;
  accountScope: string;
}
