/**
 * salarySpendingPlan — Fachada pública del motor de salario restante y plan
 * de gasto mensual automático (Ola 0 / SPEC-6).
 */

import type { RecurringPayment, Transaction } from '../types/finance';
import {
  isFixedBudgetCategory,
  isRealBudgetExpense,
  normalizeBudgetCategory,
} from './budgetPlanning';
import type {
  AccountPlanSnapshot,
  CategoryTrendInsight,
} from './financialPlanIntelligence';
import { roundMoney } from './formatters';
import {
  indexPaidRecurringTransactions,
  isRecurringPaidForCycle,
  monthKeyOf,
  recurringDueDateForMonth,
  toValidDate,
} from './recurringDates';
import {
  buildCategoryAllocations,
  computeMacroAllocation,
  computeRemainingSalaryBreakdown,
  type CategorySpendingAllocation,
  type CurrentMonthCategorySpend,
  type RemainingSalaryBreakdown,
} from './salary/categoryAllocator';
import {
  computeSalaryCycle,
  isColombianPrimaPayment,
  isExplicitBonusTransaction,
  isLikelyColombianPrima,
  isPayrollAdvanceTransaction,
  isSalaryCategory,
  type SalaryCycleStatus,
  type SalaryIncomeEntry,
} from './salary/payrollCycle';
import {
  computeBudgetSyncDiff,
  type BudgetSyncDiff,
  type BudgetSyncTarget,
} from './salary/budgetSyncDiff';
import {
  isEligibleIncome,
  resolveCanonicalCategory,
  roundToStep,
  SPENDING_PLAN_POLICY,
} from './salary/spendingPlanPolicy';

export {
  computeBudgetSyncDiff,
  isColombianPrimaPayment,
  isExplicitBonusTransaction,
  isLikelyColombianPrima,
  isPayrollAdvanceTransaction,
  isSalaryCategory,
  SPENDING_PLAN_POLICY,
};
export type {
  BudgetSyncDiff,
  BudgetSyncTarget,
  CategorySpendingAllocation,
  RemainingSalaryBreakdown,
  SalaryCycleStatus,
  SalaryIncomeEntry,
};

export interface MonthlySalaryPlan {
  monthKey: string;
  monthLabel: string;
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
  incomeEntriesThisMonth: SalaryIncomeEntry[];
  liquidAvailableNow: number;
  creditCardDebtTotal: number;
  creditUtilizationRatio: number;
  fixedCommitmentsTotal: number;
  fixedPaidThisMonth: number;
  fixedPendingThisMonth: number;
  recommendedCreditPaydown: number;
  recommendedSavings: number;
  variableSpendingCap: number;
  isTightMonth: boolean;
  variableSpentThisMonth: number;
  unbudgetedVariableSpentThisMonth: number;
  variableRemainingThisMonth: number;
  variableUsedPct: number;
  daysInMonth: number;
  remainingDaysInMonth: number;
  safeWeeklySpend: number;
  safeDailySpend: number;
  monthlyWeeklyTarget: number;
  remainingSalaryBreakdown: RemainingSalaryBreakdown | null;
  categoryAllocations: CategorySpendingAllocation[];
}

export interface BuildMonthlySalaryPlanInput {
  transactions: readonly Transaction[];
  declaredIncome: number;
  recurringPayments?: readonly RecurringPayment[];
  accounts?: readonly AccountPlanSnapshot[];
  categoryTrends?: ReadonlyMap<string, CategoryTrendInsight>;
  expenseCategories?: readonly string[];
  paidRecurringIndex?: ReadonlyMap<string, readonly Transaction[]>;
  payday?: number;
  referenceDate?: Date;
}

function scanCurrentMonthTransactions(
  transactions: readonly Transaction[],
  currentKey: string,
  expenseCategories?: readonly string[],
) {
  const currentMonthIncomeTxs: Array<{ tx: Transaction; txDate: Date }> = [];
  const currentSpentByNorm = new Map<string, CurrentMonthCategorySpend>();

  for (const tx of transactions) {
    const txDate = toValidDate(tx.date);
    if (!txDate || monthKeyOf(txDate) !== currentKey) continue;

    if (isEligibleIncome(tx)) {
      currentMonthIncomeTxs.push({ tx, txDate });
      continue;
    }

    if (isRealBudgetExpense(tx)) {
      const norm = normalizeBudgetCategory(tx.category);
      const entry = currentSpentByNorm.get(norm) ?? {
        label: resolveCanonicalCategory(tx.category, expenseCategories),
        totalAmount: 0,
        variableOnlyAmount: 0,
      };
      entry.totalAmount += tx.amount;
      if (!tx.recurringPaymentId) entry.variableOnlyAmount += tx.amount;
      currentSpentByNorm.set(norm, entry);
    }
  }

  return { currentMonthIncomeTxs, currentSpentByNorm };
}

function summarizeActiveAccounts(accounts: readonly AccountPlanSnapshot[]) {
  const activeAccounts = accounts.filter(a => !a.archived);
  const liquidAvailableNow = roundMoney(
    activeAccounts
      .filter(a => a.type !== 'credit')
      .reduce((sum, a) => sum + Math.max(0, a.balance), 0),
  );
  const creditCardDebtTotal = roundMoney(
    activeAccounts
      .filter(a => a.type === 'credit')
      .reduce((sum, a) => sum + Math.max(0, a.creditUsed ?? 0), 0),
  );
  const creditCardLimitTotal = roundMoney(
    activeAccounts
      .filter(a => a.type === 'credit')
      .reduce((sum, a) => sum + Math.max(0, a.creditLimit ?? 0), 0),
  );
  return {
    liquidAvailableNow,
    creditCardDebtTotal,
    creditUtilizationRatio:
      creditCardLimitTotal > 0 ? creditCardDebtTotal / creditCardLimitTotal : 0,
  };
}

function summarizeFixedCommitments(input: {
  recurringPayments: readonly RecurringPayment[];
  paidRecurringIndex: ReadonlyMap<string, readonly Transaction[]>;
  year: number;
  month: number;
  referenceDate: Date;
}) {
  const { recurringPayments, paidRecurringIndex, year, month, referenceDate } = input;
  let total = 0;
  let paid = 0;

  for (const payment of recurringPayments) {
    if (!recurringDueDateForMonth(payment, year, month)) continue;
    total += payment.amount;
    if (isRecurringPaidForCycle(payment, paidRecurringIndex, referenceDate)) {
      paid += payment.amount;
    }
  }

  const fixedCommitmentsTotal = roundMoney(total);
  const fixedPaidThisMonth = roundMoney(paid);
  return {
    fixedCommitmentsTotal,
    fixedPaidThisMonth,
    fixedPendingThisMonth: Math.max(0, roundMoney(fixedCommitmentsTotal - fixedPaidThisMonth)),
  };
}

function computeVariableSpendingMetrics(input: {
  categoryAllocations: readonly CategorySpendingAllocation[];
  currentSpentByNorm: ReadonlyMap<string, CurrentMonthCategorySpend>;
  variableSpendingCap: number;
  remainingDaysInMonth: number;
}) {
  const { categoryAllocations, currentSpentByNorm, variableSpendingCap, remainingDaysInMonth } =
    input;
  const allocatedNormSet = new Set(
    categoryAllocations.map(alloc => normalizeBudgetCategory(alloc.category)),
  );

  let budgeted = 0;
  let unbudgeted = 0;
  for (const [norm, entry] of currentSpentByNorm.entries()) {
    if (allocatedNormSet.has(norm)) budgeted += entry.variableOnlyAmount;
    else if (!isFixedBudgetCategory(entry.label)) unbudgeted += entry.variableOnlyAmount;
  }

  const variableSpentThisMonth = roundMoney(budgeted);
  const unbudgetedVariableSpentThisMonth = roundMoney(unbudgeted);
  const variableRemainingThisMonth = Math.max(
    0,
    roundMoney(variableSpendingCap - variableSpentThisMonth),
  );
  const remainingWeeks = Math.max(1, remainingDaysInMonth / 7);

  return {
    variableSpentThisMonth,
    unbudgetedVariableSpentThisMonth,
    variableRemainingThisMonth,
    variableUsedPct:
      variableSpendingCap > 0 ? Math.round((variableSpentThisMonth / variableSpendingCap) * 100) : 0,
    safeDailySpend: roundToStep(
      variableRemainingThisMonth / remainingDaysInMonth,
      SPENDING_PLAN_POLICY.smallCapRoundStep,
    ),
    safeWeeklySpend: roundToStep(
      variableRemainingThisMonth / remainingWeeks,
      SPENDING_PLAN_POLICY.smallCapRoundStep,
    ),
    monthlyWeeklyTarget: roundToStep(
      variableSpendingCap / SPENDING_PLAN_POLICY.weeksPerMonth,
      SPENDING_PLAN_POLICY.smallCapRoundStep,
    ),
  };
}

export function buildMonthlySalaryPlan(input: BuildMonthlySalaryPlanInput): MonthlySalaryPlan {
  const {
    transactions,
    declaredIncome,
    recurringPayments = [],
    accounts = [],
    categoryTrends,
    expenseCategories,
    payday,
    referenceDate = new Date(),
  } = input;

  const year = referenceDate.getFullYear();
  const month = referenceDate.getMonth();
  const currentKey = monthKeyOf(referenceDate);
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const remainingDaysInMonth = Math.max(1, daysInMonth - referenceDate.getDate() + 1);

  const { currentMonthIncomeTxs, currentSpentByNorm } = scanCurrentMonthTransactions(
    transactions,
    currentKey,
    expenseCategories,
  );
  const salaryCycle = computeSalaryCycle({
    transactions, currentMonthIncomeTxs, currentKey, declaredIncome, payday, referenceDate,
  });
  const accountSummary = summarizeActiveAccounts(accounts);
  const paidRecurringIndex =
    input.paidRecurringIndex ?? indexPaidRecurringTransactions(transactions);
  const fixedSummary = summarizeFixedCommitments({
    recurringPayments, paidRecurringIndex, year, month, referenceDate,
  });
  const macro = computeMacroAllocation({
    monthlySalaryBase: salaryCycle.monthlySalaryBase,
    fixedCommitmentsTotal: fixedSummary.fixedCommitmentsTotal,
    creditCardDebtTotal: accountSummary.creditCardDebtTotal,
    creditUtilizationRatio: accountSummary.creditUtilizationRatio,
  });
  const categoryAllocations = buildCategoryAllocations({
    variableSpendingCap: macro.variableSpendingCap,
    transactions, currentKey, currentSpentByNorm, recurringPayments, categoryTrends, expenseCategories,
  });
  const variableMetrics = computeVariableSpendingMetrics({
    categoryAllocations, currentSpentByNorm, variableSpendingCap: macro.variableSpendingCap, remainingDaysInMonth,
  });

  return {
    monthKey: currentKey,
    monthLabel: referenceDate.toLocaleDateString('es-CO', { month: 'long', year: 'numeric' }),
    ...salaryCycle,
    ...accountSummary,
    ...fixedSummary,
    ...macro,
    ...variableMetrics,
    daysInMonth,
    remainingDaysInMonth,
    remainingSalaryBreakdown: computeRemainingSalaryBreakdown({
      remainingSalaryThisMonth: salaryCycle.remainingSalaryThisMonth,
      fixedPendingThisMonth: fixedSummary.fixedPendingThisMonth,
      variableRemainingThisMonth: variableMetrics.variableRemainingThisMonth,
      creditCardDebtTotal: accountSummary.creditCardDebtTotal,
    }),
    categoryAllocations,
  };
}
