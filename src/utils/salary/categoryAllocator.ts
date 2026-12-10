/**
 * categoryAllocator — Cálculo de topes automáticos por categoría variable
 * (blending de historial EWMA + pesos saludables, sin doble descuento de
 * pagos periódicos en categorías mixtas — SPEC-3 / INV-4).
 */

import type { RecurringPayment, Transaction } from '../../types/finance';
import {
  classifyBudgetCategory,
  isFixedBudgetCategory,
  isRealBudgetExpense,
  normalizeBudgetCategory,
  type BudgetCategoryGroup,
} from '../budgetPlanning';
import {
  buildCategoryTrendInsights,
  type CategoryTrendInsight,
} from '../financialPlanIntelligence';
import { roundMoney } from '../formatters';
import { monthKeyOf, recurringDueDateForMonth, toValidDate } from '../recurringDates';
import {
  DEFAULT_VARIABLE_WEIGHTS,
  EXCLUDED_ALLOCATION_CATEGORIES,
  REFERENCE_WEIGHT_BY_KEY,
  resolveCanonicalCategory,
  roundToStep,
  SPENDING_PLAN_POLICY,
} from './spendingPlanPolicy';

export {
  computeMacroAllocation,
  computeRemainingSalaryBreakdown,
  type MacroAllocation,
  type RemainingSalaryBreakdown,
} from './macroAllocation';

export interface CategorySpendingAllocation {
  category: string;
  group: BudgetCategoryGroup;
  monthlyLimit: number;
  weeklyLimit: number;
  spentThisMonth: number;
  remainingThisMonth: number;
  pctUsed: number;
  status: 'ok' | 'warning' | 'exceeded';
  historicalMonthlyAvg: number;
}

export interface CurrentMonthCategorySpend {
  label: string;
  totalAmount: number;
  variableOnlyAmount: number;
}

interface CandidateCategory {
  norm: string;
  category: string;
  historicalTotal: number;
  historicalVariableNet: number;
  recurringDueThisMonth: number;
  group: BudgetCategoryGroup;
  refWeight: number;
}

function resolveTrends(
  transactions: readonly Transaction[],
  currentKey: string,
  provided?: ReadonlyMap<string, CategoryTrendInsight>,
): ReadonlyMap<string, CategoryTrendInsight> {
  if (provided) return provided;
  const pastKeys = Array.from(
    new Set(
      transactions
        .filter(isRealBudgetExpense)
        .map(tx => toValidDate(tx.date))
        .filter((d): d is Date => d !== null)
        .map(monthKeyOf)
        .filter(key => key < currentKey),
    ),
  )
    .sort()
    .slice(-4);
  const keysToUse = pastKeys.length > 0 ? pastKeys : [currentKey];
  return buildCategoryTrendInsights({ monthKeys: keysToUse, transactions });
}

function isEligibleVariableCategory(input: {
  category: string;
  totalHistorical: number;
  recurringByNormCat: ReadonlyMap<string, number>;
  validNormSet: ReadonlySet<string> | null;
}): boolean {
  const { category, totalHistorical, recurringByNormCat, validNormSet } = input;
  const norm = normalizeBudgetCategory(category);
  if (!norm || EXCLUDED_ALLOCATION_CATEGORIES.has(norm)) return false;
  if (isFixedBudgetCategory(category)) return false;
  if (validNormSet && !validNormSet.has(norm)) return false;
  const recurringAmt = recurringByNormCat.get(norm) ?? 0;
  if (
    recurringAmt > 0 &&
    totalHistorical > 0 &&
    recurringAmt >= totalHistorical * SPENDING_PLAN_POLICY.recurringDominanceRatio
  ) {
    return false;
  }
  return true;
}

function buildFallbackCandidates(
  dueThisMonthByNormCat: ReadonlyMap<string, number>,
  expenseCategories?: readonly string[],
): Map<string, Omit<CandidateCategory, 'norm' | 'refWeight'>> {
  const map = new Map<string, Omit<CandidateCategory, 'norm' | 'refWeight'>>();
  for (const def of DEFAULT_VARIABLE_WEIGHTS) {
    const canonical = resolveCanonicalCategory(def.category, expenseCategories);
    map.set(def.normalized, {
      category: canonical,
      historicalTotal: 0,
      historicalVariableNet: 0,
      recurringDueThisMonth: dueThisMonthByNormCat.get(def.normalized) ?? 0,
      group: classifyBudgetCategory(canonical),
    });
  }
  return map;
}

function collectEligibleCandidates(input: {
  trends: ReadonlyMap<string, CategoryTrendInsight>;
  currentSpentByNorm: ReadonlyMap<string, CurrentMonthCategorySpend>;
  monthlyRecurringByNormCat: ReadonlyMap<string, number>;
  dueThisMonthByNormCat: ReadonlyMap<string, number>;
  expenseCategories?: readonly string[];
}): CandidateCategory[] {
  const {
    trends,
    currentSpentByNorm,
    monthlyRecurringByNormCat,
    dueThisMonthByNormCat,
    expenseCategories,
  } = input;
  const validNormSet =
    expenseCategories && expenseCategories.length > 0
      ? new Set(expenseCategories.map(normalizeBudgetCategory))
      : null;

  let candidates = new Map<string, Omit<CandidateCategory, 'norm' | 'refWeight'>>();

  for (const trend of trends.values()) {
    if (!isEligibleVariableCategory({
      category: trend.category,
      totalHistorical: trend.ewmaSpent,
      recurringByNormCat: monthlyRecurringByNormCat,
      validNormSet,
    })) {
      continue;
    }
    const norm = normalizeBudgetCategory(trend.category);
    const canonical = resolveCanonicalCategory(trend.category, expenseCategories);
    const monthlyRecurringAmt = monthlyRecurringByNormCat.get(norm) ?? 0;
    const nextTotal = (candidates.get(norm)?.historicalTotal ?? 0) + trend.ewmaSpent;
    candidates.set(norm, {
      category: canonical,
      historicalTotal: nextTotal,
      historicalVariableNet: Math.max(0, nextTotal - monthlyRecurringAmt),
      recurringDueThisMonth: dueThisMonthByNormCat.get(norm) ?? 0,
      group: classifyBudgetCategory(canonical),
    });
  }

  for (const [norm, entry] of currentSpentByNorm.entries()) {
    if (candidates.has(norm)) continue;
    if (!isEligibleVariableCategory({
      category: entry.label,
      totalHistorical: entry.totalAmount,
      recurringByNormCat: monthlyRecurringByNormCat,
      validNormSet,
    })) {
      continue;
    }
    const monthlyRecurringAmt = monthlyRecurringByNormCat.get(norm) ?? 0;
    candidates.set(norm, {
      category: entry.label,
      historicalTotal: entry.totalAmount,
      historicalVariableNet: Math.max(0, entry.totalAmount - monthlyRecurringAmt),
      recurringDueThisMonth: dueThisMonthByNormCat.get(norm) ?? 0,
      group: classifyBudgetCategory(entry.label),
    });
  }

  if (candidates.size === 0) {
    candidates = buildFallbackCandidates(dueThisMonthByNormCat, expenseCategories);
  }

  return Array.from(candidates.entries())
    .map(([norm, item]) => ({
      norm,
      ...item,
      refWeight:
        REFERENCE_WEIGHT_BY_KEY.get(norm) ?? SPENDING_PLAN_POLICY.defaultUnknownReferenceWeight,
    }))
    .sort((a, b) => b.historicalVariableNet - a.historicalVariableNet || b.refWeight - a.refWeight)
    .slice(0, SPENDING_PLAN_POLICY.maxSyncCategories);
}

function rebalanceToCap(
  provisional: Array<CandidateCategory & { variablePortion: number }>,
  variableSpendingCap: number,
  effectiveMinCap: number,
  roundStep: number,
): Array<CandidateCategory & { variablePortion: number }> {
  if (provisional.length === 0) return provisional;
  const targetTotal = Math.min(
    variableSpendingCap,
    Math.max(effectiveMinCap, roundToStep(variableSpendingCap, roundStep)),
  );
  const sumVar = provisional.reduce((sum, item) => sum + item.variablePortion, 0);
  const residual = targetTotal - sumVar;
  if (residual > 0) {
    const largestIdx = provisional.reduce(
      (best, item, idx) => (item.variablePortion > provisional[best].variablePortion ? idx : best),
      0,
    );
    provisional[largestIdx].variablePortion += residual;
    return provisional;
  }

  let excess = sumVar - variableSpendingCap;
  while (excess > 0) {
    const largestIdx = provisional.reduce(
      (best, item, idx) => (item.variablePortion > provisional[best].variablePortion ? idx : best),
      0,
    );
    const available = provisional[largestIdx].variablePortion - effectiveMinCap;
    if (available <= 0) {
      const cut = Math.min(excess, provisional[largestIdx].variablePortion);
      if (cut <= 0) break;
      provisional[largestIdx].variablePortion -= cut;
      excess -= cut;
    } else {
      const cut = Math.min(excess, available);
      provisional[largestIdx].variablePortion -= cut;
      excess -= cut;
    }
  }
  return provisional;
}

function distributeVariablePortions(
  ranked: readonly CandidateCategory[],
  variableSpendingCap: number,
  roundStep: number,
): Array<CandidateCategory & { variablePortion: number }> {
  if (ranked.length === 0 || variableSpendingCap <= 0) return [];
  const minCap =
    variableSpendingCap >= SPENDING_PLAN_POLICY.minCategoryCapThreshold
      ? SPENDING_PLAN_POLICY.minCategoryCapLarge
      : SPENDING_PLAN_POLICY.minCategoryCapSmall;
  const maxFitCategories = Math.max(1, Math.floor(variableSpendingCap / minCap));
  const selected = ranked.slice(0, maxFitCategories);
  const effectiveMinCap = Math.min(minCap, Math.floor(variableSpendingCap / selected.length));

  const totalHist = selected.reduce((sum, item) => sum + item.historicalVariableNet, 0);
  const totalRef = selected.reduce((sum, item) => sum + item.refWeight, 0);

  const weighted = selected.map(item => {
    const histShare = totalHist > 0 ? item.historicalVariableNet / totalHist : 0;
    const refShare = totalRef > 0 ? item.refWeight / totalRef : 1 / selected.length;
    const blended =
      totalHist > 0
        ? histShare * SPENDING_PLAN_POLICY.historicalWeightShare +
          refShare * SPENDING_PLAN_POLICY.referenceWeightShare
        : refShare;
    const weight =
      item.group === 'need' ? blended * SPENDING_PLAN_POLICY.variableNeedWeightBoost : blended;
    return { ...item, weight };
  });

  const weightSum = weighted.reduce((sum, item) => sum + item.weight, 0);
  const provisional = weighted.map(item => ({
    ...item,
    variablePortion: Math.max(
      effectiveMinCap,
      roundToStep(weightSum > 0 ? (item.weight / weightSum) * variableSpendingCap : 0, roundStep),
    ),
  }));

  return rebalanceToCap(provisional, variableSpendingCap, effectiveMinCap, roundStep);
}

function toAllocationItem(
  item: CandidateCategory & { variablePortion: number },
  currentSpentByNorm: ReadonlyMap<string, CurrentMonthCategorySpend>,
  roundStep: number,
): CategorySpendingAllocation {
  const monthlyLimit =
    item.recurringDueThisMonth > 0
      ? roundToStep(item.variablePortion + item.recurringDueThisMonth, roundStep)
      : item.variablePortion;
  const spentThisMonth = roundMoney(currentSpentByNorm.get(item.norm)?.totalAmount ?? 0);
  const remainingThisMonth = Math.max(0, roundMoney(monthlyLimit - spentThisMonth));
  const pctUsed = monthlyLimit > 0 ? Math.round((spentThisMonth / monthlyLimit) * 100) : 0;
  const status: CategorySpendingAllocation['status'] =
    pctUsed >= SPENDING_PLAN_POLICY.budgetExceededPct
      ? 'exceeded'
      : pctUsed >= SPENDING_PLAN_POLICY.budgetWarningPct
        ? 'warning'
        : 'ok';

  return {
    category: item.category,
    group: item.group,
    monthlyLimit,
    weeklyLimit: roundToStep(
      monthlyLimit / SPENDING_PLAN_POLICY.weeksPerMonth,
      SPENDING_PLAN_POLICY.smallCapRoundStep,
    ),
    spentThisMonth,
    remainingThisMonth,
    pctUsed,
    status,
    historicalMonthlyAvg: Math.round(item.historicalTotal),
  };
}

export function buildCategoryAllocations(input: {
  variableSpendingCap: number;
  transactions: readonly Transaction[];
  currentKey: string;
  currentSpentByNorm: ReadonlyMap<string, CurrentMonthCategorySpend>;
  recurringPayments: readonly RecurringPayment[];
  categoryTrends?: ReadonlyMap<string, CategoryTrendInsight>;
  expenseCategories?: readonly string[];
}): CategorySpendingAllocation[] {
  const {
    variableSpendingCap,
    transactions,
    currentKey,
    currentSpentByNorm,
    recurringPayments,
    expenseCategories,
  } = input;

  if (variableSpendingCap <= 0) return [];

  const [yearStr, monthStr] = currentKey.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr) - 1;
  const monthlyRecurringByNormCat = new Map<string, number>();
  const dueThisMonthByNormCat = new Map<string, number>();
  for (const rp of recurringPayments) {
    if (!recurringDueDateForMonth(rp, year, month)) continue;
    const norm = normalizeBudgetCategory(rp.category);
    dueThisMonthByNormCat.set(norm, (dueThisMonthByNormCat.get(norm) ?? 0) + rp.amount);
    if (rp.frequency === 'monthly') {
      monthlyRecurringByNormCat.set(norm, (monthlyRecurringByNormCat.get(norm) ?? 0) + rp.amount);
    }
  }

  const trends = resolveTrends(transactions, currentKey, input.categoryTrends);
  const ranked = collectEligibleCandidates({
    trends,
    currentSpentByNorm,
    monthlyRecurringByNormCat,
    dueThisMonthByNormCat,
    expenseCategories,
  });

  const roundStep =
    variableSpendingCap >= SPENDING_PLAN_POLICY.largeCapThreshold
      ? SPENDING_PLAN_POLICY.largeCapRoundStep
      : SPENDING_PLAN_POLICY.smallCapRoundStep;

  return distributeVariablePortions(ranked, variableSpendingCap, roundStep)
    .map(item => toAllocationItem(item, currentSpentByNorm, roundStep))
    .sort((a, b) => b.monthlyLimit - a.monthlyLimit);
}
