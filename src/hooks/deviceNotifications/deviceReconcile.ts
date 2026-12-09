import { logger } from '../../utils/logger';
import {
  initDeviceTimeZoneIfMissing,
  markUserBackendConfirmed,
  readOwner,
  registerAndActivateDevice,
  writeDeviceOwner,
} from './deviceNotificationHelpers';
import type {
  CurrentDeviceDeps,
  CurrentDeviceState,
  StableDeviceState,
} from './deviceNotificationTypes';

export interface ReconcileContext {
  deps: CurrentDeviceDeps;
  uid: string | null;
  previous: StableDeviceState | undefined;
  setDeviceState: (next: CurrentDeviceState) => void;
  setRawState: (next: CurrentDeviceState) => void;
}

const STATIC_INSPECTION_STATES: Record<string, CurrentDeviceState> = {
  unsupported: { kind: 'unavailable', reason: 'unsupported' },
  'insecure-context': { kind: 'unavailable', reason: 'insecure-context' },
  'ios-not-installed': { kind: 'action-required', reason: 'ios-install-required' },
  'permission-blocked': { kind: 'action-required', reason: 'permission-blocked' },
  'permission-required': { kind: 'action-required', reason: 'permission-required' },
};

async function reconcileSubscriptionMissing(params: {
  deps: CurrentDeviceDeps;
  uid: string;
  deviceId: string;
  registration: ServiceWorkerRegistration;
  setDeviceState: (next: CurrentDeviceState) => void;
}): Promise<void> {
  const { deps, uid, deviceId, registration, setDeviceState } = params;
  const localSub = await deps.webPush.getLocalSubscription(registration);
  const serverStatus = await deps.deviceApi.status({ deviceId });
  markUserBackendConfirmed(deps.storage, uid);
  const serverActive = serverStatus.state === 'active';

  if (localSub && !serverActive) {
    await registerAndActivateDevice({ deps, uid, deviceId, subscription: localSub, setDeviceState });
    return;
  }

  if (!localSub && serverActive) {
    await deps.deviceApi.revoke({ deviceId });
    setDeviceState({ kind: 'action-required', reason: 'subscription-missing' });
    return;
  }

  setDeviceState({ kind: 'action-required', reason: 'subscription-missing' });
}

async function reconcileAccountMismatch(params: {
  deps: CurrentDeviceDeps;
  uid: string;
  deviceId: string;
  registration: ServiceWorkerRegistration;
  previousScope: string;
  setDeviceState: (next: CurrentDeviceState) => void;
}): Promise<void> {
  const { deps, uid, deviceId, registration, previousScope, setDeviceState } = params;
  if (previousScope) {
    deps.postToWorker({ type: 'NOTIFICATIONS_CLEAR_ACCOUNT', accountScope: previousScope });
  }
  await deps.deviceApi.revoke({ deviceId });

  const localSub = await deps.webPush.getLocalSubscription(registration);
  if (localSub) {
    await registerAndActivateDevice({ deps, uid, deviceId, subscription: localSub, setDeviceState });
    return;
  }
  setDeviceState({ kind: 'action-required', reason: 'account-mismatch' });
}

async function reconcileSubscribed(params: {
  deps: CurrentDeviceDeps;
  uid: string;
  deviceId: string;
  registration: ServiceWorkerRegistration;
  setDeviceState: (next: CurrentDeviceState) => void;
}): Promise<void> {
  const { deps, uid, deviceId, registration, setDeviceState } = params;
  const serverStatus = await deps.deviceApi.status({ deviceId });
  markUserBackendConfirmed(deps.storage, uid);

  if (serverStatus.state === 'expired') {
    await Promise.allSettled([
      deps.webPush.unsubscribeCurrentDevice(registration),
      deps.deviceApi.revoke({ deviceId }),
    ]);
    setDeviceState({ kind: 'action-required', reason: 'endpoint-expired' });
    return;
  }

  if (serverStatus.state === 'missing' || serverStatus.state === 'disabled') {
    setDeviceState({ kind: 'action-required', reason: 'registration-missing' });
    return;
  }

  const owner = readOwner(deps.storage);
  const serverScope = serverStatus.accountScope;
  const scopeMatches = serverScope === uid || serverScope === owner?.accountScope;
  const ownerMatches = !owner || owner.userId === uid;

  if (!ownerMatches || !scopeMatches) {
    await reconcileAccountMismatch({
      deps,
      uid,
      deviceId,
      registration,
      previousScope: owner?.accountScope ?? serverScope ?? '',
      setDeviceState,
    });
    return;
  }

  await initDeviceTimeZoneIfMissing(deps);
  const scope = serverScope ?? uid;
  writeDeviceOwner(deps.storage, uid, scope);
  deps.postToWorker({ type: 'NOTIFICATIONS_SET_ACCOUNT', accountScope: scope });
  setDeviceState({ kind: 'active', accountScope: scope, timeZone: serverStatus.timeZone });
}

export async function executeDeviceReconcile(ctx: ReconcileContext): Promise<void> {
  const { deps, uid, previous, setDeviceState, setRawState } = ctx;
  if (!uid) {
    setDeviceState({ kind: 'guest' });
    return;
  }
  if (!deps.configuredVapidKey.trim()) {
    setDeviceState({ kind: 'unavailable', reason: 'not-configured' });
    return;
  }

  try {
    const deviceId = deps.webPush.getOrCreateDeviceId();
    const inspection = await deps.webPush.inspectNativePush(deps.configuredVapidKey);

    const staticState = STATIC_INSPECTION_STATES[inspection.kind];
    if (staticState) {
      setDeviceState(staticState);
      return;
    }

    if (inspection.kind === 'vapid-key-mismatch') {
      await Promise.allSettled([
        deps.deviceApi.revoke({ deviceId }),
        deps.webPush.unsubscribeCurrentDevice(inspection.registration),
      ]);
      setDeviceState({ kind: 'action-required', reason: 'vapid-key-mismatch' });
      return;
    }

    if (inspection.kind === 'subscription-missing') {
      await reconcileSubscriptionMissing({
        deps, uid, deviceId, registration: inspection.registration, setDeviceState,
      });
      return;
    }

    if (inspection.kind === 'subscribed') {
      await reconcileSubscribed({
        deps, uid, deviceId, registration: inspection.registration, setDeviceState,
      });
    }
  } catch (error) {
    logger.error('Current-device reconcile failed', error);
    setRawState({ kind: 'check-failed', previous });
  }
}
