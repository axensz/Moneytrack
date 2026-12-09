/**
 * budgetSyncDiff — Cálculo puro e idempotente de las diferencias entre los
 * topes calculados por el plan salarial y los presupuestos existentes.
 */

import type { Budget } from '../../types/finance';
import { normalizeBudgetCategory } from '../budgetPlanning';
import type { CategorySpendingAllocation } from './categoryAllocator';
import { resolveCanonicalCategory, SPENDING_PLAN_POLICY } from './spendingPlanPolicy';

export interface BudgetSyncTarget {
  category: string;
  monthlyLimit: number;
}

export interface BudgetSyncDiff {
  toCreate: BudgetSyncTarget[];
  toUpdate: Array<{
    id: string;
    category: string;
    previousLimit: number;
    nextLimit: number;
  }>;
  unchangedCount: number;
  skippedInactiveCount: number;
  fingerprint: string;
  hasChanges: boolean;
}

/**
 * Calcula qué presupuestos deben crearse o actualizarse para reflejar el plan
 * de gasto automático mensual.
 *
 * Reglas de seguridad:
 * - Respeta presupuestos que el usuario desactivó manualmente (`isActive === false`).
 * - No elimina presupuestos personalizados en otras categorías.
 * - Solo actualiza si el límite difiere en al menos `budgetSyncMinDelta` ($5.000).
 */
export function computeBudgetSyncDiff(
  allocations: readonly CategorySpendingAllocation[],
  existingBudgets: readonly Budget[],
  validExpenseCategories?: readonly string[],
): BudgetSyncDiff {
  const existingByNorm = new Map<string, Budget>();
  for (const budget of existingBudgets) {
    existingByNorm.set(normalizeBudgetCategory(budget.category), budget);
  }

  const validNormSet =
    validExpenseCategories && validExpenseCategories.length > 0
      ? new Set(validExpenseCategories.map(normalizeBudgetCategory))
      : null;

  const toCreate: BudgetSyncTarget[] = [];
  const toUpdate: BudgetSyncDiff['toUpdate'] = [];
  let unchangedCount = 0;
  let skippedInactiveCount = 0;

  for (const alloc of allocations) {
    if (alloc.monthlyLimit < SPENDING_PLAN_POLICY.minSyncableBudgetLimit) continue;
    const norm = normalizeBudgetCategory(alloc.category);
    if (validNormSet && !validNormSet.has(norm)) continue;

    const existing = existingByNorm.get(norm);
    if (!existing) {
      const category = resolveCanonicalCategory(alloc.category, validExpenseCategories);
      toCreate.push({ category, monthlyLimit: alloc.monthlyLimit });
      continue;
    }

    if (!existing.isActive) {
      skippedInactiveCount += 1;
      continue;
    }

    const delta = Math.abs(existing.monthlyLimit - alloc.monthlyLimit);
    if (existing.id && delta >= SPENDING_PLAN_POLICY.budgetSyncMinDelta) {
      toUpdate.push({
        id: existing.id,
        category: existing.category,
        previousLimit: existing.monthlyLimit,
        nextLimit: alloc.monthlyLimit,
      });
    } else {
      unchangedCount += 1;
    }
  }

  const fingerprintParts = [
    ...toCreate.map(item => `c:${normalizeBudgetCategory(item.category)}=${item.monthlyLimit}`),
    ...toUpdate.map(item => `u:${item.id}=${item.nextLimit}`),
  ].sort();

  return {
    toCreate,
    toUpdate,
    unchangedCount,
    skippedInactiveCount,
    fingerprint: fingerprintParts.join('|'),
    hasChanges: toCreate.length > 0 || toUpdate.length > 0,
  };
}
