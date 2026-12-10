'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Budget } from '../types/finance';
import { normalizeBudgetCategory } from '../utils/budgetPlanning';
import type { BudgetSyncDiff } from '../utils/salarySpendingPlan';
import { logger } from '../utils/logger';

export interface AutoBudgetSyncResult {
  created: number;
  updated: number;
  failed: number;
}

interface UseAutoBudgetSyncParams {
  enabled: boolean;
  ready: boolean;
  sessionKey: string;
  diff: BudgetSyncDiff;
  addBudget: (budget: Omit<Budget, 'id' | 'createdAt'>) => Promise<void>;
  updateBudget: (id: string, updates: Partial<Budget>) => Promise<void>;
  onSynced?: (result: AutoBudgetSyncResult, mode: 'auto' | 'manual') => void;
  onError?: (
    error: unknown,
    mode: 'auto' | 'manual',
    result: AutoBudgetSyncResult,
  ) => void;
}

interface CommittedSyncTracker {
  creates: Map<string, number>;
  updates: Map<string, number>;
}

interface RunSyncOperationsInput {
  diff: BudgetSyncDiff;
  addBudget: UseAutoBudgetSyncParams['addBudget'];
  updateBudget: UseAutoBudgetSyncParams['updateBudget'];
  isActive: () => boolean;
  committed: CommittedSyncTracker;
}

function buildEffectiveFingerprint(diff: Pick<BudgetSyncDiff, 'toCreate' | 'toUpdate'>): string {
  const parts: string[] = [
    ...diff.toCreate.map(item => `c:${normalizeBudgetCategory(item.category)}=${item.monthlyLimit}`),
    ...diff.toUpdate.map(item => `u:${item.id}=${item.nextLimit}`),
  ];
  return parts.join('|');
}

function reconcileAndFilterDiff(
  diff: BudgetSyncDiff,
  committed: CommittedSyncTracker,
): BudgetSyncDiff {
  const pendingCreateNorms = new Set(
    diff.toCreate.map(item => normalizeBudgetCategory(item.category)),
  );
  for (const norm of committed.creates.keys()) {
    if (!pendingCreateNorms.has(norm)) committed.creates.delete(norm);
  }

  const pendingUpdateMap = new Map(diff.toUpdate.map(item => [item.id, item.nextLimit]));
  for (const [id, committedLimit] of committed.updates.entries()) {
    if (pendingUpdateMap.get(id) !== committedLimit) committed.updates.delete(id);
  }

  const toCreate = diff.toCreate.filter(
    item => !committed.creates.has(normalizeBudgetCategory(item.category)),
  );
  const toUpdate = diff.toUpdate.filter(
    item => committed.updates.get(item.id) !== item.nextLimit,
  );
  const hasChanges = toCreate.length > 0 || toUpdate.length > 0;
  return {
    ...diff,
    toCreate,
    toUpdate,
    hasChanges,
    fingerprint: hasChanges ? buildEffectiveFingerprint({ toCreate, toUpdate }) : '',
  };
}

async function runSyncOperations({
  diff,
  addBudget,
  updateBudget,
  isActive,
  committed,
}: RunSyncOperationsInput): Promise<{ result: AutoBudgetSyncResult; firstError: unknown } | null> {
  let created = 0;
  let updated = 0;
  let failed = 0;
  let firstError: unknown = null;

  for (const item of diff.toCreate) {
    if (!isActive()) return null;
    try {
      await addBudget({ category: item.category, monthlyLimit: item.monthlyLimit, isActive: true });
      committed.creates.set(normalizeBudgetCategory(item.category), item.monthlyLimit);
      created += 1;
    } catch (error) {
      failed += 1;
      firstError = firstError ?? error;
      logger.error('useAutoBudgetSync: error creando presupuesto', error);
    }
  }

  for (const item of diff.toUpdate) {
    if (!isActive()) return null;
    try {
      await updateBudget(item.id, { monthlyLimit: item.nextLimit });
      committed.updates.set(item.id, item.nextLimit);
      updated += 1;
    } catch (error) {
      failed += 1;
      firstError = firstError ?? error;
      logger.error('useAutoBudgetSync: error actualizando presupuesto', error);
    }
  }

  return isActive() ? { result: { created, updated, failed }, firstError } : null;
}

interface SyncRuntimeState {
  inFlight: boolean;
  mounted: boolean;
  sessionVersion: number;
  lastAttempted: string | null;
  committed: CommittedSyncTracker;
  diff: BudgetSyncDiff;
  onSynced?: UseAutoBudgetSyncParams['onSynced'];
  onError?: UseAutoBudgetSyncParams['onError'];
}

async function runSyncBatch(params: {
  mode: 'auto' | 'manual';
  runtime: SyncRuntimeState;
  addBudget: UseAutoBudgetSyncParams['addBudget'];
  updateBudget: UseAutoBudgetSyncParams['updateBudget'];
  onFinish: (activeSession: boolean) => void;
}): Promise<AutoBudgetSyncResult | null> {
  const { mode, runtime, addBudget, updateBudget, onFinish } = params;
  const batchInputDiff = runtime.diff;
  const effectiveDiff = reconcileAndFilterDiff(batchInputDiff, runtime.committed);
  if (!effectiveDiff.hasChanges || runtime.inFlight) return null;

  const session = runtime.sessionVersion;
  const isActive = () => runtime.mounted && session === runtime.sessionVersion;
  runtime.inFlight = true;
  runtime.lastAttempted = effectiveDiff.fingerprint;

  try {
    const outcome = await runSyncOperations({
      diff: effectiveDiff,
      addBudget,
      updateBudget,
      isActive,
      committed: runtime.committed,
    });
    if (!outcome) return null;
    const postBatchRemainder = reconcileAndFilterDiff(batchInputDiff, runtime.committed);
    if (postBatchRemainder.fingerprint) runtime.lastAttempted = postBatchRemainder.fingerprint;
    if (outcome.result.failed > 0) {
      runtime.onError?.(outcome.firstError, mode, outcome.result);
    } else if (outcome.result.created + outcome.result.updated > 0) {
      runtime.onSynced?.(outcome.result, mode);
    }
    return outcome.result;
  } finally {
    const sameSession = session === runtime.sessionVersion;
    if (sameSession) runtime.inFlight = false;
    onFinish(sameSession && runtime.mounted);
  }
}

function createSyncRuntime(
  diff: BudgetSyncDiff,
  onSynced?: UseAutoBudgetSyncParams['onSynced'],
  onError?: UseAutoBudgetSyncParams['onError'],
): SyncRuntimeState {
  return {
    inFlight: false,
    mounted: true,
    sessionVersion: 0,
    lastAttempted: null,
    committed: { creates: new Map(), updates: new Map() },
    diff,
    onSynced,
    onError,
  };
}

/**
 * Sincroniza de forma idempotente los límites mensuales calculados por el plan
 * salarial hacia `Presupuestos` (SPEC-2 / INV-2 / INV-3 / H3).
 */
export function useAutoBudgetSync({
  enabled,
  ready,
  sessionKey,
  diff,
  addBudget,
  updateBudget,
  onSynced,
  onError,
}: UseAutoBudgetSyncParams) {
  const [isSyncing, setIsSyncing] = useState(false);
  const [completionTick, setCompletionTick] = useState(0);
  const runtimeRef = useRef<SyncRuntimeState>(createSyncRuntime(diff, onSynced, onError));
  runtimeRef.current.diff = diff;
  runtimeRef.current.onSynced = onSynced;
  runtimeRef.current.onError = onError;

  useEffect(() => {
    const runtime = runtimeRef.current;
    runtime.mounted = true;
    return () => { runtime.mounted = false; };
  }, []);

  useEffect(() => {
    const runtime = runtimeRef.current;
    runtime.sessionVersion += 1;
    runtime.lastAttempted = null;
    runtime.committed.creates.clear();
    runtime.committed.updates.clear();
    runtime.inFlight = false;
    setIsSyncing(false);
  }, [sessionKey]);

  const executeSync = useCallback(
    (mode: 'auto' | 'manual'): Promise<AutoBudgetSyncResult | null> => {
      const runtime = runtimeRef.current;
      const effectiveDiff = reconcileAndFilterDiff(runtime.diff, runtime.committed);
      if (!effectiveDiff.hasChanges || runtime.inFlight) return Promise.resolve(null);
      setIsSyncing(true);
      return runSyncBatch({
        mode,
        runtime,
        addBudget,
        updateBudget,
        onFinish: (shouldUpdateUi) => {
          if (!shouldUpdateUi) return;
          setIsSyncing(false);
          setCompletionTick(tick => tick + 1);
        },
      });
    },
    [addBudget, updateBudget],
  );

  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!enabled) {
      runtime.lastAttempted = null;
      return;
    }
    const effectiveDiff = reconcileAndFilterDiff(diff, runtime.committed);
    if (!ready || !effectiveDiff.hasChanges || !effectiveDiff.fingerprint) return;
    if (runtime.inFlight || runtime.lastAttempted === effectiveDiff.fingerprint) return;

    void executeSync('auto');
  }, [enabled, ready, sessionKey, completionTick, diff, executeSync]);

  const syncNow = useCallback(() => {
    runtimeRef.current.lastAttempted = null;
    return executeSync('manual');
  }, [executeSync]);

  return { isSyncing, syncNow };
}
