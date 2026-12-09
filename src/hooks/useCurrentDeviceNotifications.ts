'use client';

/**
 * useCurrentDeviceNotifications — reconcile ONE current device across session
 * start, focus/visibility, account switch, and sign-out.
 */

import { useCallback, useMemo, useRef, useState } from 'react';
import {
  useDeviceActionHandlers,
  useDeviceLifecycleEffects,
} from './deviceNotifications/deviceActions';
import {
  createDefaultDeps,
  isUserBackendConfirmed,
  toStableState,
} from './deviceNotifications/deviceNotificationHelpers';
import type {
  ActionReason,
  CurrentDeviceDeps,
  CurrentDeviceNotifications,
  CurrentDeviceState,
  DeviceActionResult,
  DevicePendingAction,
  StableDeviceState,
} from './deviceNotifications/deviceNotificationTypes';
import { executeDeviceReconcile } from './deviceNotifications/deviceReconcile';
import { useNotificationPreferences } from './useNotificationPreferences';

export type {
  ActionReason,
  CurrentDeviceDeps,
  CurrentDeviceNotifications,
  CurrentDeviceState,
  DeviceActionResult,
  DevicePendingAction,
  StableDeviceState,
};

function useResolvedDeviceDeps(
  userId: string | null,
  injectedDeps?: CurrentDeviceDeps,
): CurrentDeviceDeps {
  const prefs = useNotificationPreferences(injectedDeps ? null : userId);
  return useMemo<CurrentDeviceDeps>(() => (
    injectedDeps ?? createDefaultDeps(
      () => prefs.preferences.timeZone,
      updates => prefs.updatePreferences(updates),
      () => Boolean(prefs.preferences.browserNotifications?.enabled),
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ), [
    injectedDeps,
    prefs.preferences.timeZone,
    prefs.preferences.browserNotifications?.enabled,
    prefs.updatePreferences,
  ]);
}

export function useCurrentDeviceNotifications(
  userId: string | null,
  injectedDeps?: CurrentDeviceDeps,
): CurrentDeviceNotifications {
  const deps = useResolvedDeviceDeps(userId, injectedDeps);

  const [state, setState] = useState<CurrentDeviceState>(
    userId ? { kind: 'checking' } : { kind: 'guest' },
  );
  const [pendingAction, setPendingAction] = useState<DevicePendingAction>(null);
  const [result, setResult] = useState<DeviceActionResult | null>(null);

  const inFlightRef = useRef<Promise<void> | null>(null);
  const lastStableRef = useRef<StableDeviceState | undefined>(undefined);
  const deviceStateRef = useRef<CurrentDeviceState>(state);
  deviceStateRef.current = state;
  const userIdRef = useRef(userId);
  userIdRef.current = userId;
  const depsRef = useRef(deps);
  depsRef.current = deps;

  const setDeviceState = useCallback((next: CurrentDeviceState) => {
    const stable = toStableState(next);
    if (stable) lastStableRef.current = stable;
    setState(next);
  }, []);

  const runReconcile = useCallback(
    () => executeDeviceReconcile({
      deps: depsRef.current,
      uid: userIdRef.current,
      previous: lastStableRef.current,
      setDeviceState,
      setRawState: setState,
    }),
    [setDeviceState],
  );

  const reconcile = useCallback(async (): Promise<void> => {
    if (!userIdRef.current) {
      setDeviceState({ kind: 'guest' });
      return;
    }
    if (inFlightRef.current) return inFlightRef.current;
    const promise = (async () => {
      try {
        await runReconcile();
      } finally {
        inFlightRef.current = null;
      }
    })();
    inFlightRef.current = promise;
    return promise;
  }, [runReconcile, setDeviceState]);

  const actions = useDeviceActionHandlers({
    depsRef, userIdRef, setDeviceState, setPendingAction, setResult, runReconcile,
  });

  const canShowBrowserNotification = useCallback((): boolean => {
    const uid = userIdRef.current;
    const currentDeps = depsRef.current;
    if (!uid) return currentDeps.legacyGate();
    if (!isUserBackendConfirmed(currentDeps.storage, uid) && !currentDeps.runtimeDocumentPresent()) {
      return currentDeps.legacyGate();
    }
    return deviceStateRef.current.kind === 'active' && currentDeps.permissionGranted();
  }, []);

  useDeviceLifecycleEffects({ userId, userIdRef, depsRef, setDeviceState, reconcile });

  return {
    state,
    pendingAction,
    result,
    reconcile,
    ...actions,
    canShowBrowserNotification,
  };
}
