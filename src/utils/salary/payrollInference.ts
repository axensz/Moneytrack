/**
 * payrollInference — Predicados de clasificación salarial (adelantos, primas)
 * e inferencia de cadencia (mensual / quincenal) desde meses cerrados.
 */

import type { Transaction } from '../../types/finance';
import { normalizeBudgetCategory } from '../budgetPlanning';
import { roundMoney } from '../formatters';
import { monthKeyOf, toValidDate } from '../recurringDates';
import {
  EXPLICIT_BONUS_REGEX,
  isEligibleIncome,
  median,
  PAYROLL_ADVANCE_REGEX,
  SALARY_CATEGORIES,
  SPENDING_PLAN_POLICY,
} from './spendingPlanPolicy';

export interface PayrollProfile {
  typicalPayday: number;
  paydays: number[];
  isBiweekly: boolean;
  detectedMonthlySalary: number | null;
}

interface ClosedSalaryEntry {
  day: number;
  amount: number;
  monthIdx: number;
}

interface ClosedMonthBucket {
  regularSalary: ClosedSalaryEntry[];
  advancesTotal: number;
}

export function isPayrollAdvanceTransaction(tx: Transaction): boolean {
  if (!isEligibleIncome(tx)) return false;
  const desc = normalizeBudgetCategory(tx.description || '');
  return Boolean(desc && PAYROLL_ADVANCE_REGEX.test(desc));
}

export function isSalaryCategory(category: string): boolean {
  return SALARY_CATEGORIES.has(normalizeBudgetCategory(category));
}

export function isExplicitBonusTransaction(tx: Transaction): boolean {
  if (!isEligibleIncome(tx)) return false;
  const desc = normalizeBudgetCategory(tx.description || '');
  const cat = normalizeBudgetCategory(tx.category || '');
  return EXPLICIT_BONUS_REGEX.test(desc) || EXPLICIT_BONUS_REGEX.test(cat);
}

/**
 * Predicado canónico único para detectar una prima legal colombiana (junio /
 * diciembre) recibida días antes del pago ordinario en nómina mensual.
 */
export function isColombianPrimaPayment(input: {
  monthIdx: number;
  day: number;
  amount: number;
  typicalPayday: number;
  referenceMonthlySalary: number;
  isBiweekly: boolean;
  hasLaterRegularPaymentInMonth?: boolean;
}): boolean {
  const {
    monthIdx,
    day,
    amount,
    typicalPayday,
    referenceMonthlySalary,
    isBiweekly,
    hasLaterRegularPaymentInMonth = false,
  } = input;

  if (isBiweekly || !SPENDING_PLAN_POLICY.primaMonths.includes(monthIdx)) return false;
  if (typicalPayday < SPENDING_PLAN_POLICY.primaMinTypicalPayday) return false;
  if (day > typicalPayday - SPENDING_PLAN_POLICY.primaMinDaysBeforePayday) return false;
  if (hasLaterRegularPaymentInMonth) return true;
  if (referenceMonthlySalary <= 0) return true;
  return amount <= referenceMonthlySalary * SPENDING_PLAN_POLICY.primaMaxRatioOfBaseSalary;
}

export function isLikelyColombianPrima(input: {
  tx: Transaction;
  txDate: Date;
  typicalPayday: number;
  monthlySalaryBase: number;
  isBiweekly: boolean;
}): boolean {
  const { tx, txDate, typicalPayday, monthlySalaryBase, isBiweekly } = input;
  if (!isSalaryCategory(tx.category)) return false;
  return isColombianPrimaPayment({
    monthIdx: txDate.getMonth(),
    day: txDate.getDate(),
    amount: tx.amount,
    typicalPayday,
    referenceMonthlySalary: monthlySalaryBase,
    isBiweekly,
  });
}

function clampPayday(day: number): number {
  return Math.min(31, Math.max(1, Math.round(day)));
}

function resolveOverrideOrDefault(override: number | undefined, fallback: number): number {
  return typeof override === 'number' && Number.isFinite(override)
    ? clampPayday(override)
    : clampPayday(fallback);
}

function collectClosedSalaryMonths(
  transactions: readonly Transaction[],
  currentKey: string,
): Array<[string, ClosedMonthBucket]> {
  const closedByMonth = new Map<string, ClosedMonthBucket>();

  for (const tx of transactions) {
    if (!isEligibleIncome(tx)) continue;
    const d = toValidDate(tx.date);
    if (!d) continue;
    const key = monthKeyOf(d);
    if (key >= currentKey) continue;

    if (isPayrollAdvanceTransaction(tx)) {
      const bucket = closedByMonth.get(key) ?? { regularSalary: [], advancesTotal: 0 };
      bucket.advancesTotal += tx.amount;
      closedByMonth.set(key, bucket);
      continue;
    }

    if (isExplicitBonusTransaction(tx) || !isSalaryCategory(tx.category)) continue;

    const bucket = closedByMonth.get(key) ?? { regularSalary: [], advancesTotal: 0 };
    bucket.regularSalary.push({ day: d.getDate(), amount: tx.amount, monthIdx: d.getMonth() });
    closedByMonth.set(key, bucket);
  }

  return Array.from(closedByMonth.entries())
    .filter(([, data]) => data.regularSalary.length > 0)
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-SPENDING_PLAN_POLICY.payrollLookbackMonths);
}

function detectBiweeklyPair(entries: readonly ClosedSalaryEntry[]): [number, number] | null {
  if (entries.length < 2) return null;
  const sorted = [...entries].sort((a, b) => a.day - b.day);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const total = sorted.reduce((sum, item) => sum + item.amount, 0);
  const firstShare = total > 0 ? first.amount / total : 0;
  const validGap = last.day - first.day >= SPENDING_PLAN_POLICY.biweeklyMinDayGap;
  const validShare =
    firstShare >= SPENDING_PLAN_POLICY.biweeklyShareMin &&
    firstShare <= SPENDING_PLAN_POLICY.biweeklyShareMax;
  return validGap && validShare ? [first.day, last.day] : null;
}

function inferCadence(
  recentSalaryMonths: readonly [string, ClosedMonthBucket][],
  paydayOverride?: number,
): { isBiweekly: boolean; typicalPayday: number; paydays: number[] } {
  let biweeklyMonths = 0;
  let nonPrimaMonths = 0;
  const primaryDays: number[] = [];
  const firstHalfDays: number[] = [];
  const secondHalfDays: number[] = [];

  for (const [, data] of recentSalaryMonths) {
    const largest = data.regularSalary.reduce((a, b) => (b.amount > a.amount ? b : a));
    primaryDays.push(largest.day);

    const monthIdx = data.regularSalary[0].monthIdx;
    if (SPENDING_PLAN_POLICY.primaMonths.includes(monthIdx)) continue;

    nonPrimaMonths += 1;
    const pair = detectBiweeklyPair(data.regularSalary);
    if (pair) {
      biweeklyMonths += 1;
      firstHalfDays.push(pair[0]);
      secondHalfDays.push(pair[1]);
    }
  }

  const isBiweekly =
    nonPrimaMonths > 0 &&
    biweeklyMonths / nonPrimaMonths >= SPENDING_PLAN_POLICY.biweeklyMonthRatioThreshold;
  const inferred = median(primaryDays) || SPENDING_PLAN_POLICY.defaultPayday;
  const typicalPayday = resolveOverrideOrDefault(paydayOverride, inferred);

  if (!isBiweekly) {
    return { isBiweekly: false, typicalPayday, paydays: [typicalPayday] };
  }

  if (paydayOverride !== undefined && Number.isFinite(paydayOverride) && paydayOverride >= 1 && paydayOverride <= 31) {
    const primary = clampPayday(paydayOverride);
    const companion = primary <= 15 ? clampPayday(primary + 15) : clampPayday(primary - 15);
    const paydays = Array.from(new Set([primary, companion])).sort((a, b) => a - b);
    return { isBiweekly: true, typicalPayday: primary, paydays };
  }

  const [defFirst, defSecond] = SPENDING_PLAN_POLICY.defaultBiweeklyPaydays;
  const paydays = Array.from(
    new Set([clampPayday(median(firstHalfDays) || defFirst), clampPayday(median(secondHalfDays) || defSecond)]),
  ).sort((a, b) => a - b);
  return { isBiweekly: true, typicalPayday: paydays[paydays.length - 1], paydays };
}

function computeHistoricalMonthlyTotals(
  recentSalaryMonths: readonly [string, ClosedMonthBucket][],
  cadence: { isBiweekly: boolean; typicalPayday: number },
  declaredIncome: number,
): number[] {
  const nonPrimaTotals = recentSalaryMonths
    .filter(([, data]) => !SPENDING_PLAN_POLICY.primaMonths.includes(data.regularSalary[0].monthIdx))
    .map(([, data]) =>
      roundMoney(data.regularSalary.reduce((s, item) => s + item.amount, 0) + data.advancesTotal),
    )
    .filter(total => total > 0);
  const referenceSalary = nonPrimaTotals.length > 0 ? median(nonPrimaTotals) : declaredIncome;

  const totals: number[] = [];
  for (const [, data] of recentSalaryMonths) {
    const maxDay = Math.max(...data.regularSalary.map(e => e.day));
    const regularSum = data.regularSalary
      .filter(entry => {
        const hasLaterPayment =
          data.regularSalary.length >= 2 &&
          maxDay - entry.day >= SPENDING_PLAN_POLICY.primaMinDaysBeforePayday;
        return !isColombianPrimaPayment({
          monthIdx: entry.monthIdx,
          day: entry.day,
          amount: entry.amount,
          typicalPayday: cadence.typicalPayday,
          referenceMonthlySalary: referenceSalary,
          isBiweekly: cadence.isBiweekly,
          hasLaterRegularPaymentInMonth: hasLaterPayment,
        });
      })
      .reduce((sum, item) => sum + item.amount, 0);

    const total = roundMoney(regularSum + data.advancesTotal);
    if (total > 0) totals.push(total);
  }
  return totals;
}

export function inferPayrollProfile(
  transactions: readonly Transaction[],
  currentKey: string,
  declaredIncome: number,
  paydayOverride?: number,
): PayrollProfile {
  const recentSalaryMonths = collectClosedSalaryMonths(transactions, currentKey);
  if (recentSalaryMonths.length === 0) {
    const fallbackDay = resolveOverrideOrDefault(paydayOverride, SPENDING_PLAN_POLICY.defaultPayday);
    return { typicalPayday: fallbackDay, paydays: [fallbackDay], isBiweekly: false, detectedMonthlySalary: null };
  }

  const cadence = inferCadence(recentSalaryMonths, paydayOverride);
  const totals = computeHistoricalMonthlyTotals(recentSalaryMonths, cadence, declaredIncome);

  return {
    ...cadence,
    detectedMonthlySalary: totals.length > 0 ? totals[totals.length - 1] : null,
  };
}
