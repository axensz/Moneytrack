/**
 * useFinancialPlan — Plan financiero con análisis multi-mes,
 * score financiero y proyección de ahorro.
 */

import { useMemo } from 'react';
import type { RecurringPayment, Transaction } from '../types/finance';
import { isRealBudgetTransaction } from '../utils/budgetPlanning';
import {
  buildAccountPlanInsights,
  buildCategoryTrendInsights,
  detectHiddenSubscriptions,
  detectIncomeInsight,
  type AccountPlanSnapshot,
} from '../utils/financialPlanIntelligence';
import { monthKeyOf } from '../utils/recurringDates';
import { buildMonthlySalaryPlan } from '../utils/salarySpendingPlan';
import type {
  CreditUtilization,
  EmergencyFund,
  FinancialPlan,
  FinancialScore,
  MonthSummary,
  NextStep,
  PlanActionItem,
  PlanConfig,
  PlanContext,
  PlanGap,
  PlanTopDriver,
  RecurringForecastItem,
  RecurringMonthForecast,
  Rule503020,
  SavingsProjection,
} from './financialPlan/financialPlanTypes';
import {
  buildMonthlyBuckets,
  buildMonthSummaries,
  computeRule503020AndGaps,
  selectAnalysisWindow,
} from './financialPlan/monthlySeriesBuilder';
import { buildRecurringMonthForecast } from './financialPlan/recurringForecastBuilder';
import {
  buildDriversAndActions,
  buildEmergencyFundAndProjection,
  computeFinancialScoreAndNextStep,
} from './financialPlan/scoreAndActionsBuilder';

export type {
  CreditUtilization,
  EmergencyFund,
  FinancialPlan,
  FinancialScore,
  MonthSummary,
  NextStep,
  PlanActionItem,
  PlanConfig,
  PlanContext,
  PlanGap,
  PlanTopDriver,
  RecurringForecastItem,
  RecurringMonthForecast,
  Rule503020,
  SavingsProjection,
};

const EMPTY_RECURRING_PAYMENTS: RecurringPayment[] = [];
const EMPTY_ACCOUNTS: readonly AccountPlanSnapshot[] = [];
const EMPTY_EXPENSE_CATEGORIES: readonly string[] = [];

function buildPlanIntelligenceExtras(params: {
  transactions: Transaction[];
  relevantTx: Transaction[];
  config: PlanConfig;
  monthsMap: ReadonlyMap<string, { income: number }>;
  currentMonthIncome: number;
  window: ReturnType<typeof selectAnalysisWindow>;
  recurringPayments: RecurringPayment[];
  recurringItems: RecurringForecastItem[];
  paidRecurringIndex: ReturnType<typeof buildRecurringMonthForecast>['paidRecurringIndex'];
  accounts: readonly AccountPlanSnapshot[];
  expenseCategories: readonly string[];
  categoryTrends: ReturnType<typeof buildCategoryTrendInsights>;
  now: Date;
}) {
  const {
    transactions, relevantTx, config, monthsMap, currentMonthIncome, window,
    recurringPayments, recurringItems, paidRecurringIndex, accounts,
    expenseCategories, categoryTrends, now,
  } = params;
  const analysisMonthKeys = new Set(window.analysisMonthKeyList);
  const analysisExpenseTx = relevantTx.filter(
    t => t.type === 'expense' && analysisMonthKeys.has(monthKeyOf(new Date(t.date))),
  );

  return {
    incomeInsight: detectIncomeInsight({
      declaredIncome: config.declaredIncome,
      completedRealIncomes: window.completedMonths.map(m => monthsMap.get(m.key)?.income ?? 0),
      currentMonthRealIncome: currentMonthIncome,
    }),
    accountInsights: buildAccountPlanInsights({
      accounts,
      pendingRecurringItems: recurringItems,
      expenseTransactions: analysisExpenseTx,
      monthsForAvg: Math.max(1, window.analysisMonths.length),
    }),
    detectedSubscriptions: detectHiddenSubscriptions({ transactions: relevantTx, recurringPayments, accounts }),
    salaryPlan: buildMonthlySalaryPlan({
      transactions, declaredIncome: config.declaredIncome, recurringPayments, accounts, categoryTrends,
      expenseCategories: expenseCategories.length > 0 ? expenseCategories : undefined,
      paidRecurringIndex, payday: config.payday, referenceDate: now,
    }),
  };
}

function computeFinancialPlan(params: {
  transactions: Transaction[];
  config: PlanConfig | null;
  liquidBalance: number;
  creditUtilization: CreditUtilization | null;
  recurringPayments: RecurringPayment[];
  accounts: readonly AccountPlanSnapshot[];
  expenseCategories: readonly string[];
}): FinancialPlan | null {
  const {
    transactions, config, liquidBalance, creditUtilization,
    recurringPayments, accounts, expenseCategories,
  } = params;
  if (!config || !config.declaredIncome || config.declaredIncome <= 0) return null;

  const { startMonth, declaredIncome } = config;
  const [startYear, startMo] = startMonth.split('-').map(Number);
  const startDate = new Date(startYear, startMo - 1, 1);
  const now = new Date();
  const relevantTx = transactions.filter(t => isRealBudgetTransaction(t) && new Date(t.date) >= startDate);
  if (!relevantTx.some(t => t.type === 'expense')) return null;

  const monthsMap = buildMonthlyBuckets({ startYear, startMonthIndex: startMo - 1, now, relevantTx });
  const months = buildMonthSummaries(monthsMap, declaredIncome);
  const currentKey = monthKeyOf(now);
  const window = selectAnalysisWindow(months, currentKey);
  if (window.analysisMonths.length === 0) return null;

  const distribution = computeRule503020AndGaps({
    analysisMonths: window.analysisMonths,
    analysisMonthKeyList: window.analysisMonthKeyList,
    monthsMap,
    declaredIncome,
  });
  const currentMonthData = monthsMap.get(currentKey) ?? { income: 0, expenses: 0, needs: 0, wants: 0 };
  const { recurringForecast, recurringItems, paidRecurringIndex } = buildRecurringMonthForecast({
    transactions, relevantTx, recurringPayments, currentMonthData, currentKey,
    declaredIncome, avgMonthlyExpenses: distribution.avgMonthlyExpenses, now,
  });
  const categoryTrends = buildCategoryTrendInsights({
    monthKeys: window.analysisMonthKeyList,
    transactions: relevantTx,
  });
  const { topDrivers, actionItems } = buildDriversAndActions({
    categoryTrends, declaredIncome,
    needsGap: distribution.needsGap,
    wantsGap: distribution.wantsGap,
    savingsGap: distribution.savingsGap,
  });
  const { score, nextStep } = computeFinancialScoreAndNextStep({
    rule503020: distribution.rule503020,
    completedMonths: window.completedMonths,
    currentMonth: window.currentMonth,
    declaredIncome,
    avgMonthlyExpenses: distribution.avgMonthlyExpenses,
  });
  const { emergencyFund, projection, trend } = buildEmergencyFundAndProjection({
    liquidBalance, declaredIncome,
    avgMonthlyExpenses: distribution.avgMonthlyExpenses,
    avgMonthlySavings: distribution.avgMonthlySavings,
    completedMonths: window.completedMonths,
  });
  const extras = buildPlanIntelligenceExtras({
    transactions, relevantTx, config, monthsMap, currentMonthIncome: currentMonthData.income,
    window, recurringPayments, recurringItems, paidRecurringIndex, accounts,
    expenseCategories, categoryTrends, now,
  });

  return {
    months, currentMonth: window.currentMonth, score, projection, ...distribution,
    topDrivers, actionItems, recurringForecast, ...extras,
    analysisIsEstimated: window.analysisIsEstimated,
    analysisLabel: window.analysisLabel,
    emergencyFund, creditUtilization, nextStep, healthLevel: score.level, trend,
  };
}

export function useFinancialPlan(
  transactions: Transaction[],
  config: PlanConfig | null,
  context: PlanContext = {},
): FinancialPlan | null {
  const {
    liquidBalance = 0,
    creditUtilization = null,
    recurringPayments = EMPTY_RECURRING_PAYMENTS,
    accounts = EMPTY_ACCOUNTS,
    expenseCategories = EMPTY_EXPENSE_CATEGORIES,
  } = context;

  return useMemo(
    () => computeFinancialPlan({
      transactions, config, liquidBalance, creditUtilization,
      recurringPayments, accounts, expenseCategories,
    }),
    [transactions, config, liquidBalance, creditUtilization, recurringPayments, accounts, expenseCategories],
  );
}
