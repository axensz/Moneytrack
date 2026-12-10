import { useCallback, useEffect, type RefObject } from 'react';
import { logger } from '../../utils/logger';
import { normalizeTimeZone } from '../useNotificationPreferences';
import { readOwner, registerAndActivateDevice } from './deviceNotificationHelpers';
import {
  CLEANUP_TIMEOUT_MS,
  type CurrentDeviceDeps,
  type CurrentDeviceState,
  type DeviceActionResult,
  type DevicePendingAction,
} from './deviceNotificationTypes';

interface DeviceActionContext {
  deps: CurrentDeviceDeps;
  uid: string | null;
  setDeviceState: (next: CurrentDeviceState) => void;
  setPendingAction: (action: DevicePendingAction) => void;
  setResult: (result: DeviceActionResult | null) => void;
  runReconcile: () => Promise<void>;
}

const ensurePushConfigured = (
  deps: CurrentDeviceDeps,
  setDeviceState: (next: CurrentDeviceState) => void,
): boolean => {
  if (deps.configuredVapidKey.trim()) return true;
  setDeviceState({ kind: 'unavailable', reason: 'not-configured' });
  return false;
};

async function executeActivateDevice(ctx: DeviceActionContext): Promise<void> {
  const { deps, uid, setDeviceState, setPendingAction, setResult, runReconcile } = ctx;
  if (!uid || !ensurePushConfigured(deps, setDeviceState)) return;

  setPendingAction('activate');
  try {
    const inspection = await deps.webPush.inspectNativePush(deps.configuredVapidKey);
    if (inspection.kind === 'unsupported' || inspection.kind === 'insecure-context') {
      setDeviceState({ kind: 'unavailable', reason: inspection.kind });
      return;
    }
    const registration = 'registration' in inspection ? inspection.registration : undefined;
    if (!registration) {
      await runReconcile();
      return;
    }
    const subscription = await deps.webPush.subscribeCurrentDevice(
      registration,
      deps.configuredVapidKey,
    );
    const deviceId = deps.webPush.getOrCreateDeviceId();
    await registerAndActivateDevice({ deps, uid, deviceId, subscription, setDeviceState });
    setResult({ kind: 'success', action: 'activate', message: 'Notificaciones activadas en este dispositivo.' });
  } catch (error) {
    logger.error('Activate current device failed', error);
    setResult({
      kind: 'error',
      message: 'No se pudo activar las notificaciones en este dispositivo.',
    });
  } finally {
    setPendingAction(null);
  }
}

async function executeDisableDevice(
  ctx: Omit<DeviceActionContext, 'runReconcile'>,
): Promise<void> {
  const { deps, uid, setDeviceState, setPendingAction, setResult } = ctx;
  if (!uid) return;
  setPendingAction('disable');
  try {
    const deviceId = deps.webPush.getOrCreateDeviceId();
    const inspection = await deps.webPush.inspectNativePush(deps.configuredVapidKey);
    const registration = 'registration' in inspection ? inspection.registration : undefined;
    await Promise.allSettled([
      deps.deviceApi.revoke({ deviceId }),
      registration ? deps.webPush.unsubscribeCurrentDevice(registration) : Promise.resolve(),
    ]);
    setDeviceState({ kind: 'action-required', reason: 'subscription-missing' });
    setResult({ kind: 'success', action: 'disable', message: 'Notificaciones desactivadas en este dispositivo.' });
  } catch (error) {
    logger.error('Disable current device failed', error);
    setResult({ kind: 'error', message: 'No se pudo desactivar las notificaciones.' });
  } finally {
    setPendingAction(null);
  }
}

async function executeSendTestNotification(
  ctx: Omit<DeviceActionContext, 'runReconcile'>,
): Promise<void> {
  const { deps, uid, setDeviceState, setPendingAction, setResult } = ctx;
  if (!uid || !ensurePushConfigured(deps, setDeviceState)) return;
  setPendingAction('test');
  try {
    const deviceId = deps.webPush.getOrCreateDeviceId();
    const testRequestId = (typeof crypto !== 'undefined' && crypto.randomUUID)
      ? crypto.randomUUID()
      : `test-${deps.now()}`;
    const delivery = await deps.deviceApi.sendTest({ deviceId, testRequestId });
    if (delivery.status === 'accepted') {
      setResult({
        kind: 'success',
        action: 'test',
        message: 'Aceptada por el servicio push. La entrega final depende del sistema operativo.',
      });
    } else if (delivery.status === 'rate-limited') {
      setResult({ kind: 'rate-limited', retryAt: delivery.retryAt });
    } else {
      setResult({ kind: 'error', message: 'No se pudo enviar la notificación de prueba.' });
    }
  } finally {
    setPendingAction(null);
  }
}

async function executeUpdateDeviceTimeZone(
  ctx: Pick<DeviceActionContext, 'deps' | 'uid' | 'setPendingAction' | 'setResult'>,
): Promise<void> {
  const { deps, uid, setPendingAction, setResult } = ctx;
  if (!uid) return;
  setPendingAction('time-zone');
  try {
    const zone = normalizeTimeZone(deps.resolveBrowserTimeZone());
    await deps.updatePreferences({ timeZone: zone });
    setResult({ kind: 'success', action: 'time-zone', message: 'Actualizamos la zona horaria.' });
  } catch (error) {
    logger.error('Update time zone failed', error);
    setResult({ kind: 'error', message: 'No se pudo actualizar la zona horaria.' });
  } finally {
    setPendingAction(null);
  }
}

async function executePrepareForSignOut(
  deps: CurrentDeviceDeps,
  uid: string | null,
): Promise<void> {
  const owner = readOwner(deps.storage);
  const accountScope = owner?.accountScope ?? uid ?? '';

  const cleanup = (async () => {
    const deviceId = deps.webPush.getOrCreateDeviceId();
    let registration: ServiceWorkerRegistration | undefined;
    try {
      const inspection = await deps.webPush.inspectNativePush(deps.configuredVapidKey);
      registration = 'registration' in inspection ? inspection.registration : undefined;
    } catch {
      registration = undefined;
    }
    if (accountScope) {
      deps.postToWorker({ type: 'NOTIFICATIONS_CLEAR_ACCOUNT', accountScope });
    }
    await Promise.allSettled([
      deps.deviceApi.revoke({ deviceId }),
      registration ? deps.webPush.unsubscribeCurrentDevice(registration) : Promise.resolve(),
    ]);
  })();

  await new Promise<void>(resolve => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    const timer = setTimeout(finish, CLEANUP_TIMEOUT_MS);
    cleanup.then(
      () => { clearTimeout(timer); finish(); },
      () => { clearTimeout(timer); finish(); },
    );
  });
}

export function useDeviceActionHandlers(params: {
  depsRef: RefObject<CurrentDeviceDeps>;
  userIdRef: RefObject<string | null>;
  setDeviceState: (next: CurrentDeviceState) => void;
  setPendingAction: (action: DevicePendingAction) => void;
  setResult: (result: DeviceActionResult | null) => void;
  runReconcile: () => Promise<void>;
}) {
  const { depsRef, userIdRef, setDeviceState, setPendingAction, setResult, runReconcile } = params;

  const activate = useCallback(
    () => executeActivateDevice({
      deps: depsRef.current,
      uid: userIdRef.current,
      setDeviceState,
      setPendingAction,
      setResult,
      runReconcile,
    }),
    [depsRef, userIdRef, setDeviceState, setPendingAction, setResult, runReconcile],
  );

  const disable = useCallback(
    () => executeDisableDevice({
      deps: depsRef.current,
      uid: userIdRef.current,
      setDeviceState,
      setPendingAction,
      setResult,
    }),
    [depsRef, userIdRef, setDeviceState, setPendingAction, setResult],
  );

  const sendTest = useCallback(
    () => executeSendTestNotification({
      deps: depsRef.current,
      uid: userIdRef.current,
      setDeviceState,
      setPendingAction,
      setResult,
    }),
    [depsRef, userIdRef, setDeviceState, setPendingAction, setResult],
  );

  const updateTimeZone = useCallback(
    () => executeUpdateDeviceTimeZone({
      deps: depsRef.current,
      uid: userIdRef.current,
      setPendingAction,
      setResult,
    }),
    [depsRef, userIdRef, setPendingAction, setResult],
  );

  const prepareForSignOut = useCallback(
    () => executePrepareForSignOut(depsRef.current, userIdRef.current),
    [depsRef, userIdRef],
  );

  return { activate, disable, sendTest, updateTimeZone, prepareForSignOut };
}

export function useDeviceLifecycleEffects(params: {
  userId: string | null;
  userIdRef: RefObject<string | null>;
  depsRef: RefObject<CurrentDeviceDeps>;
  setDeviceState: (next: CurrentDeviceState) => void;
  reconcile: () => Promise<void>;
}): void {
  const { userId, userIdRef, depsRef, setDeviceState, reconcile } = params;

  useEffect(() => {
    if (!userId) {
      setDeviceState({ kind: 'guest' });
      return;
    }
    void reconcile();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const onVisible = () => {
      if (document.visibilityState === 'visible' && userIdRef.current) void reconcile();
    };
    const onFocus = () => {
      if (userIdRef.current) void reconcile();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onFocus);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onFocus);
    };
  }, [reconcile, userIdRef]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.serviceWorker) return;
    const sw = navigator.serviceWorker;
    const onMessage = (event: MessageEvent | { data?: { type?: string } }) => {
      const data = (event as { data?: { type?: string } }).data;
      if (
        data?.type === 'WEB_PUSH_RECOVERY_REQUIRED'
        && userIdRef.current
        && depsRef.current.hasServiceWorkerClient()
      ) {
        void reconcile();
      }
    };
    sw.addEventListener('message', onMessage as EventListener);
    return () => sw.removeEventListener('message', onMessage as EventListener);
  }, [reconcile, userIdRef, depsRef]);
}
