import type { RecurringPayment } from '../../types/finance';
import type { BudgetCategoryGroup } from '../../utils/budgetPlanning';
import type {
  AccountPlanInsights,
  AccountPlanSnapshot,
  DetectedSubscription,
  IncomeInsight,
} from '../../utils/financialPlanIntelligence';
import type { MonthlySalaryPlan } from '../../utils/salarySpendingPlan';

export interface PlanConfig {
  startMonth: string; // 'YYYY-MM'
  declaredIncome: number;
  autoSyncBudgets?: boolean;
  payday?: number;
}

export interface MonthSummary {
  key: string; // 'YYYY-MM'
  label: string;
  income: number;
  expenses: number;
  savings: number;
  savingsRate: number;
}

export interface FinancialScore {
  total: number;
  breakdown: {
    savingsRate: number;
    consistency: number;
    needsRatio: number;
    debtControl: number;
  };
  level: 'excelente' | 'bueno' | 'regular' | 'crítico';
}

export interface SavingsProjection {
  currentMonthly: number;
  projectedMonthly: number;
  in3Months: number;
  in6Months: number;
  in12Months: number;
  monthsToEmergencyFund: number | null;
}

export interface Rule503020 {
  needs: number;
  needsPct: number;
  wants: number;
  wantsPct: number;
  savings: number;
  savingsPct: number;
}

export interface PlanGap {
  current: number;
  target: number;
  difference: number;
  status: 'ok' | 'over' | 'under';
}

export interface PlanTopDriver {
  category: string;
  group: BudgetCategoryGroup;
  spent: number;
  pctOfIncome: number;
  suggestedReduction: number;
  trend?: 'rising' | 'stable' | 'falling';
  trendSlopePct?: number;
}

export interface PlanActionItem {
  kind: 'increase_savings' | 'reduce_need' | 'reduce_want';
  label: string;
  message: string;
  amount: number;
  category?: string;
}

export interface RecurringForecastItem {
  id: string;
  name: string;
  category: string;
  group: BudgetCategoryGroup;
  amount: number;
  dueDate: Date;
  daysUntilDue: number;
  status: 'overdue' | 'soon' | 'scheduled';
  accountId?: string;
}

export interface RecurringMonthForecast {
  monthLabel: string;
  scheduledAmount: number;
  pendingAmount: number;
  overdueAmount: number;
  projectedExpenses: number;
  projectedSavings: number;
  projectedSavingsRate: number;
  projectedNeeds: number;
  projectedWants: number;
  projectedNeedsPct: number;
  projectedWantsPct: number;
  projectedSavingsGap: PlanGap;
  realisticProjectedExpenses: number;
  realisticProjectedSavings: number;
  items: RecurringForecastItem[];
}

export interface EmergencyFund {
  liquidBalance: number;
  monthlyExpenses: number;
  coverageMonths: number;
  target3m: number;
  target6m: number;
  monthsTo3m: number | null;
  monthsTo6m: number | null;
  status: 'none' | 'building' | 'covered' | 'ideal';
}

export interface CreditUtilization {
  used: number;
  limit: number;
  ratio: number;
}

export interface NextStep {
  dimension: 'savingsRate' | 'consistency' | 'needsRatio' | 'debtControl';
  label: string;
  message: string;
}

export interface PlanContext {
  liquidBalance?: number;
  creditUtilization?: CreditUtilization | null;
  recurringPayments?: RecurringPayment[];
  accounts?: readonly AccountPlanSnapshot[];
  expenseCategories?: readonly string[];
}

export interface FinancialPlan {
  months: MonthSummary[];
  currentMonth: MonthSummary | null;
  score: FinancialScore;
  projection: SavingsProjection;
  rule503020: Rule503020;
  needsGap: PlanGap;
  wantsGap: PlanGap;
  savingsGap: PlanGap;
  topDrivers: PlanTopDriver[];
  actionItems: PlanActionItem[];
  recurringForecast: RecurringMonthForecast;
  incomeInsight: IncomeInsight | null;
  accountInsights: AccountPlanInsights;
  detectedSubscriptions: DetectedSubscription[];
  salaryPlan: MonthlySalaryPlan;
  analysisIsEstimated: boolean;
  analysisLabel: string;
  emergencyFund: EmergencyFund;
  creditUtilization: CreditUtilization | null;
  nextStep: NextStep | null;
  healthLevel: 'excelente' | 'bueno' | 'regular' | 'crítico';
  avgMonthlyExpenses: number;
  avgMonthlySavings: number;
  trend: 'improving' | 'stable' | 'declining';
}

export interface MonthBucket {
  income: number;
  expenses: number;
  needs: number;
  wants: number;
}

export function buildSpendingGap(current: number, target: number): PlanGap {
  const overBy = current - target;
  return {
    current,
    target,
    difference: Math.abs(overBy),
    status: overBy > 0 ? 'over' : 'ok',
  };
}

export function buildSavingsGap(current: number, target: number): PlanGap {
  const missing = target - current;
  return {
    current,
    target,
    difference: Math.abs(missing),
    status: missing > 0 ? 'under' : 'ok',
  };
}
