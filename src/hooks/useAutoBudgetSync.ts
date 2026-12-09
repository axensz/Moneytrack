'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Budget } from '../types/finance';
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

interface RunSyncOperationsInput {
  diff: BudgetSyncDiff;
  addBudget: UseAutoBudgetSyncParams['addBudget'];
  updateBudget: UseAutoBudgetSyncParams['updateBudget'];
  isActive: () => boolean;
}

async function runSyncOperations({
  diff,
  addBudget,
  updateBudget,
  isActive,
}: RunSyncOperationsInput): Promise<{ result: AutoBudgetSyncResult; firstError: unknown } | null> {
  let created = 0;
  let updated = 0;
  let failed = 0;
  let firstError: unknown = null;

  for (const item of diff.toCreate) {
    if (!isActive()) return null;
    try {
      await addBudget({ category: item.category, monthlyLimit: item.monthlyLimit, isActive: true });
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
      updated += 1;
    } catch (error) {
      failed += 1;
      firstError = firstError ?? error;
      logger.error('useAutoBudgetSync: error actualizando presupuesto', error);
    }
  }

  return isActive() ? { result: { created, updated, failed }, firstError } : null;
}

/**
 * Sincroniza de forma idempotente los límites mensuales calculados por el plan
 * salarial hacia `Presupuestos` (SPEC-2 / INV-2 / INV-3).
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
  const inFlightRef = useRef(false);
  const mountedRef = useRef(true);
  const sessionVersionRef = useRef(0);
  const lastAttemptedRef = useRef<string | null>(null);
  const diffRef = useRef(diff);
  diffRef.current = diff;
  const onSyncedRef = useRef(onSynced);
  onSyncedRef.current = onSynced;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    sessionVersionRef.current += 1;
    lastAttemptedRef.current = null;
    inFlightRef.current = false;
    setIsSyncing(false);
  }, [sessionKey]);

  const executeSync = useCallback(
    async (mode: 'auto' | 'manual'): Promise<AutoBudgetSyncResult | null> => {
      const currentDiff = diffRef.current;
      if (!currentDiff.hasChanges || inFlightRef.current) return null;

      const session = sessionVersionRef.current;
      const isActive = () => mountedRef.current && session === sessionVersionRef.current;
      inFlightRef.current = true;
      lastAttemptedRef.current = currentDiff.fingerprint;
      setIsSyncing(true);

      try {
        const outcome = await runSyncOperations({ diff: currentDiff, addBudget, updateBudget, isActive });
        if (!outcome) return null;
        if (outcome.result.failed > 0) {
          onErrorRef.current?.(outcome.firstError, mode, outcome.result);
        } else if (outcome.result.created + outcome.result.updated > 0) {
          onSyncedRef.current?.(outcome.result, mode);
        }
        return outcome.result;
      } finally {
        if (session === sessionVersionRef.current) {
          inFlightRef.current = false;
          if (mountedRef.current) setIsSyncing(false);
        }
      }
    },
    [addBudget, updateBudget],
  );

  useEffect(() => {
    if (!enabled) {
      lastAttemptedRef.current = null;
      return;
    }
    if (!ready || !diff.hasChanges || !diff.fingerprint) return;
    if (inFlightRef.current || lastAttemptedRef.current === diff.fingerprint) return;

    void executeSync('auto');
  }, [enabled, ready, sessionKey, diff.hasChanges, diff.fingerprint, executeSync]);

  const syncNow = useCallback(() => {
    lastAttemptedRef.current = null;
    return executeSync('manual');
  }, [executeSync]);

  return { isSyncing, syncNow };
}
