import {
  notificationDeviceApi as defaultDeviceApi,
  type RegisterNotificationDeviceInput,
  type SanitizedDeviceStatus,
} from '../../lib/notificationDeviceApi';
import {
  getOrCreateDeviceId as defaultGetOrCreateDeviceId,
  inspectNativePush as defaultInspectNativePush,
  subscribeCurrentDevice as defaultSubscribeCurrentDevice,
  unsubscribeCurrentDevice as defaultUnsubscribeCurrentDevice,
} from '../../lib/webPush';
import { FALLBACK_TIME_ZONE, normalizeTimeZone } from '../useNotificationPreferences';
import {
  CONFIRMED_KEY,
  CONFIRMED_MAX,
  OWNER_KEY,
  type CurrentDeviceDeps,
  type CurrentDeviceState,
  type OwnerRecord,
  type StableDeviceState,
} from './deviceNotificationTypes';

export function readConfirmedSet(storage: Pick<Storage, 'getItem'>): string[] {
  try {
    const raw = storage.getItem(CONFIRMED_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function isUserBackendConfirmed(
  storage: Pick<Storage, 'getItem'>,
  uid: string,
): boolean {
  return readConfirmedSet(storage).includes(uid);
}

export function markUserBackendConfirmed(
  storage: Pick<Storage, 'getItem' | 'setItem'>,
  uid: string,
): void {
  const current = readConfirmedSet(storage).filter(x => x !== uid);
  current.push(uid);
  while (current.length > CONFIRMED_MAX) current.shift();
  storage.setItem(CONFIRMED_KEY, JSON.stringify(current));
}

export function readOwner(storage: Pick<Storage, 'getItem'>): OwnerRecord | null {
  try {
    const raw = storage.getItem(OWNER_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (
      parsed && typeof parsed === 'object'
      && typeof (parsed as OwnerRecord).userId === 'string'
      && typeof (parsed as OwnerRecord).accountScope === 'string'
    ) {
      return parsed as OwnerRecord;
    }
    return null;
  } catch {
    return null;
  }
}

export function writeDeviceOwner(
  storage: Pick<Storage, 'setItem'>,
  uid: string,
  accountScope: string,
): void {
  storage.setItem(OWNER_KEY, JSON.stringify({ userId: uid, accountScope }));
}

export function toStableState(state: CurrentDeviceState): StableDeviceState | undefined {
  switch (state.kind) {
    case 'active':
      return { kind: 'active', accountScope: state.accountScope, timeZone: state.timeZone };
    case 'action-required':
      return { kind: 'action-required', reason: state.reason };
    case 'unavailable':
      return { kind: 'unavailable', reason: state.reason };
    default:
      return undefined;
  }
}

export function detectPlatform(): RegisterNotificationDeviceInput['platform'] {
  if (typeof navigator === 'undefined') return 'unknown';
  const ua = navigator.userAgent || '';
  if (/iPad|iPhone|iPod/.test(ua)) return 'ios';
  if (/Android/.test(ua)) return 'android';
  return 'desktop';
}

export function detectDisplayMode(): RegisterNotificationDeviceInput['displayMode'] {
  if (
    typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(display-mode: standalone)').matches
  ) {
    return 'standalone';
  }
  return 'browser';
}

export function subscriptionToWire(subscription: PushSubscription): {
  endpoint: string;
  expirationTime: number | null;
  keys: { p256dh: string; auth: string };
} {
  const json = subscription.toJSON();
  return {
    endpoint: json.endpoint ?? subscription.endpoint,
    expirationTime: json.expirationTime ?? null,
    keys: {
      p256dh: json.keys?.p256dh ?? '',
      auth: json.keys?.auth ?? '',
    },
  };
}

export async function initDeviceTimeZoneIfMissing(deps: CurrentDeviceDeps): Promise<void> {
  const existing = deps.getPreferenceTimeZone();
  if (existing && existing.trim().length > 0) return;
  const zone = normalizeTimeZone(deps.resolveBrowserTimeZone());
  await deps.updatePreferences({ timeZone: zone });
}

export async function registerAndActivateDevice(params: {
  deps: CurrentDeviceDeps;
  uid: string;
  deviceId: string;
  subscription: PushSubscription;
  setDeviceState: (next: CurrentDeviceState) => void;
}): Promise<SanitizedDeviceStatus> {
  const { deps, uid, deviceId, subscription, setDeviceState } = params;
  await initDeviceTimeZoneIfMissing(deps);
  const zone = deps.getPreferenceTimeZone();
  const registered = await deps.deviceApi.register({
    deviceId,
    subscription: subscriptionToWire(subscription),
    timeZone: zone && zone.trim().length > 0 ? zone : FALLBACK_TIME_ZONE,
    platform: detectPlatform(),
    displayMode: detectDisplayMode(),
  });
  markUserBackendConfirmed(deps.storage, uid);
  const scope = registered.accountScope ?? uid;
  writeDeviceOwner(deps.storage, uid, scope);
  deps.postToWorker({ type: 'NOTIFICATIONS_SET_ACCOUNT', accountScope: scope });
  setDeviceState({ kind: 'active', accountScope: scope, timeZone: registered.timeZone });
  return registered;
}

export function createDefaultDeps(
  getPreferenceTimeZone: () => string | undefined,
  updatePreferences: (updates: { timeZone: string }) => Promise<void>,
  getPreferenceBrowserEnabled: () => boolean,
): CurrentDeviceDeps {
  return {
    configuredVapidKey: process.env.NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY ?? '',
    deviceApi: defaultDeviceApi,
    webPush: {
      inspectNativePush: defaultInspectNativePush,
      subscribeCurrentDevice: defaultSubscribeCurrentDevice,
      unsubscribeCurrentDevice: defaultUnsubscribeCurrentDevice,
      getOrCreateDeviceId: defaultGetOrCreateDeviceId,
      getLocalSubscription: async registration => registration.pushManager.getSubscription(),
    },
    postToWorker: message => {
      if (typeof navigator !== 'undefined' && navigator.serviceWorker?.controller) {
        navigator.serviceWorker.controller.postMessage(message);
      }
    },
    requestPermission: async () => {
      if (typeof Notification === 'undefined') return 'denied';
      return Notification.requestPermission();
    },
    storage: typeof window !== 'undefined'
      ? window.localStorage
      : { getItem: () => null, setItem: () => undefined, removeItem: () => undefined },
    resolveBrowserTimeZone: () => {
      try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';
      } catch {
        return '';
      }
    },
    getPreferenceTimeZone,
    updatePreferences,
    hasServiceWorkerClient: () => (
      typeof navigator !== 'undefined' && Boolean(navigator.serviceWorker?.controller)
    ),
    legacyGate: () => {
      if (typeof Notification === 'undefined') return false;
      return getPreferenceBrowserEnabled() && Notification.permission === 'granted';
    },
    permissionGranted: () => (
      typeof Notification !== 'undefined' && Notification.permission === 'granted'
    ),
    runtimeDocumentPresent: () => false,
    now: () => Date.now(),
  };
}
