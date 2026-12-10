/**
 * payrollCycle — Clasificación del ciclo salarial del mes actual y proyección
 * de la próxima fecha de pago (mensual y quincenal).
 */

import type { Transaction } from '../../types/finance';
import { roundMoney } from '../formatters';
import { calendarDayDifference, effectiveDueDay } from '../recurringDates';
import {
  inferPayrollProfile,
  isColombianPrimaPayment,
  isExplicitBonusTransaction,
  isLikelyColombianPrima,
  isPayrollAdvanceTransaction,
  isSalaryCategory,
  type PayrollProfile,
} from './payrollInference';
import { SPENDING_PLAN_POLICY } from './spendingPlanPolicy';

export {
  inferPayrollProfile,
  isColombianPrimaPayment,
  isExplicitBonusTransaction,
  isLikelyColombianPrima,
  isPayrollAdvanceTransaction,
  isSalaryCategory,
};
export type { PayrollProfile };

export type SalaryCycleStatus = 'pending' | 'partial' | 'completed';

export interface SalaryIncomeEntry {
  id: string;
  date: Date;
  description: string;
  amount: number;
  kind: 'regular' | 'advance' | 'bonus';
}

export interface SalaryCycleSummary {
  monthlySalaryBase: number;
  detectedMonthlySalary: number | null;
  typicalPayday: number;
  isBiweekly: boolean;
  advancesReceivedThisMonth: number;
  regularSalaryReceivedThisMonth: number;
  salaryReceivedTowardsBase: number;
  bonusReceivedThisMonth: number;
  otherIncomeThisMonth: number;
  remainingSalaryThisMonth: number;
  receivedPct: number;
  cycleStatus: SalaryCycleStatus;
  nextPaydayDate: Date;
  daysUntilPayday: number;
  isPaydayOverdue: boolean;
  incomeEntriesThisMonth: SalaryIncomeEntry[];
}

function classifyIncomeEntry(
  tx: Transaction,
  txDate: Date,
  profile: PayrollProfile,
  monthlySalaryBase: number,
): SalaryIncomeEntry['kind'] | 'other' {
  if (isPayrollAdvanceTransaction(tx)) return 'advance';
  if (
    isExplicitBonusTransaction(tx) ||
    isLikelyColombianPrima({
      tx,
      txDate,
      typicalPayday: profile.typicalPayday,
      monthlySalaryBase,
      isBiweekly: profile.isBiweekly,
    })
  ) {
    return 'bonus';
  }
  if (isSalaryCategory(tx.category)) return 'regular';
  return 'other';
}

const DEFAULT_INCOME_LABELS: Record<SalaryIncomeEntry['kind'], string> = {
  advance: 'Adelanto de nómina',
  bonus: 'Prima / ingreso extra',
  regular: 'Salario',
};

function summarizeCurrentMonthIncome(
  currentMonthIncomeTxs: ReadonlyArray<{ tx: Transaction; txDate: Date }>,
  profile: PayrollProfile,
  monthlySalaryBase: number,
) {
  let advances = 0;
  let regular = 0;
  let bonus = 0;
  let other = 0;
  let regularCount = 0;
  const entries: SalaryIncomeEntry[] = [];

  for (const { tx, txDate } of currentMonthIncomeTxs) {
    const kind = classifyIncomeEntry(tx, txDate, profile, monthlySalaryBase);
    if (kind === 'other') {
      other += tx.amount;
      continue;
    }
    if (kind === 'advance') advances += tx.amount;
    else if (kind === 'bonus') bonus += tx.amount;
    else {
      regular += tx.amount;
      regularCount += 1;
    }
    entries.push({
      id: tx.id || `${kind}-${txDate.getTime()}-${tx.amount}`,
      date: txDate,
      description: tx.description || DEFAULT_INCOME_LABELS[kind],
      amount: tx.amount,
      kind,
    });
  }

  entries.sort((a, b) => b.date.getTime() - a.date.getTime());
  return {
    advances: roundMoney(advances),
    regular: roundMoney(regular),
    bonus: roundMoney(bonus),
    other: roundMoney(other),
    regularCount,
    entries,
  };
}

function resolveNextPayday(input: {
  referenceDate: Date;
  profile: PayrollProfile;
  remainingSalaryThisMonth: number;
  regularSalaryEntriesCount: number;
}): { nextPaydayDate: Date; daysUntilPayday: number; isPaydayOverdue: boolean } {
  const { referenceDate, profile, remainingSalaryThisMonth, regularSalaryEntriesCount } = input;
  const year = referenceDate.getFullYear();
  const month = referenceDate.getMonth();

  if (remainingSalaryThisMonth > 0) {
    const candidateDays = profile.paydays.map(day => effectiveDueDay(day, year, month));
    let targetDay = candidateDays[candidateDays.length - 1];
    if (profile.isBiweekly && candidateDays.length >= 2) {
      const expectedIdx = Math.min(regularSalaryEntriesCount, candidateDays.length - 1);
      const upcoming = candidateDays.find(
        (day, idx) => idx >= expectedIdx && day >= referenceDate.getDate(),
      );
      targetDay = upcoming ?? candidateDays[expectedIdx];
    }
    const nextPaydayDate = new Date(year, month, targetDay);
    const dayDiff = calendarDayDifference(referenceDate, nextPaydayDate);
    return {
      nextPaydayDate,
      daysUntilPayday: Math.max(0, dayDiff),
      isPaydayOverdue: dayDiff < 0,
    };
  }

  const nextYear = month === 11 ? year + 1 : year;
  const nextMonth = (month + 1) % 12;
  const nextPaydayDate = new Date(
    nextYear,
    nextMonth,
    effectiveDueDay(profile.paydays[0], nextYear, nextMonth),
  );
  return {
    nextPaydayDate,
    daysUntilPayday: Math.max(1, calendarDayDifference(referenceDate, nextPaydayDate)),
    isPaydayOverdue: false,
  };
}

function resolveCycleStatus(
  monthlySalaryBase: number,
  remainingSalaryThisMonth: number,
  receivedTowardsBase: number,
): SalaryCycleStatus {
  if (monthlySalaryBase <= 0) return 'pending';
  if (remainingSalaryThisMonth === 0) return 'completed';
  return receivedTowardsBase > 0 ? 'partial' : 'pending';
}

export function computeSalaryCycle(input: {
  transactions: readonly Transaction[];
  currentMonthIncomeTxs: ReadonlyArray<{ tx: Transaction; txDate: Date }>;
  currentKey: string;
  declaredIncome: number;
  payday?: number;
  referenceDate: Date;
}): SalaryCycleSummary {
  const { transactions, currentMonthIncomeTxs, currentKey, declaredIncome, payday, referenceDate } =
    input;
  const profile = inferPayrollProfile(transactions, currentKey, declaredIncome, payday);
  const monthlySalaryBase =
    declaredIncome > 0 ? declaredIncome : (profile.detectedMonthlySalary ?? 0);

  const summary = summarizeCurrentMonthIncome(currentMonthIncomeTxs, profile, monthlySalaryBase);
  const salaryReceivedTowardsBase = roundMoney(summary.advances + summary.regular);
  const rawRemaining = Math.max(0, roundMoney(monthlySalaryBase - salaryReceivedTowardsBase));
  const remainingSalaryThisMonth =
    rawRemaining <= SPENDING_PLAN_POLICY.salaryCompletedTolerance ? 0 : rawRemaining;
  const receivedPct =
    monthlySalaryBase > 0
      ? Math.min(100, Math.round((salaryReceivedTowardsBase / monthlySalaryBase) * 100))
      : 0;

  const { nextPaydayDate, daysUntilPayday, isPaydayOverdue } = resolveNextPayday({
    referenceDate,
    profile,
    remainingSalaryThisMonth,
    regularSalaryEntriesCount: summary.regularCount,
  });

  return {
    monthlySalaryBase,
    detectedMonthlySalary: profile.detectedMonthlySalary,
    typicalPayday: profile.typicalPayday,
    isBiweekly: profile.isBiweekly,
    advancesReceivedThisMonth: summary.advances,
    regularSalaryReceivedThisMonth: summary.regular,
    salaryReceivedTowardsBase,
    bonusReceivedThisMonth: summary.bonus,
    otherIncomeThisMonth: summary.other,
    remainingSalaryThisMonth,
    receivedPct,
    cycleStatus: resolveCycleStatus(
      monthlySalaryBase,
      remainingSalaryThisMonth,
      salaryReceivedTowardsBase,
    ),
    nextPaydayDate,
    daysUntilPayday,
    isPaydayOverdue,
    incomeEntriesThisMonth: summary.entries,
  };
}
