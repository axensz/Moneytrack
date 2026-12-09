import type { Transaction } from '../../types/finance';
import { classifyBudgetCategory } from '../../utils/budgetPlanning';
import { computeNormalizedEwma, dampenOutliers } from '../../utils/financialPlanIntelligence';
import {
  buildSavingsGap,
  buildSpendingGap,
  type MonthBucket,
  type MonthSummary,
  type PlanGap,
  type Rule503020,
} from './financialPlanTypes';

const MONTHS_SHORT = [
  'Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic',
];

export function buildMonthlyBuckets(params: {
  startYear: number;
  startMonthIndex: number;
  now: Date;
  relevantTx: readonly Transaction[];
}): Map<string, MonthBucket> {
  const { startYear, startMonthIndex, now, relevantTx } = params;
  const monthsMap = new Map<string, MonthBucket>();

  const cursor = new Date(startYear, startMonthIndex, 1);
  while (cursor <= now) {
    const key = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`;
    monthsMap.set(key, { income: 0, expenses: 0, needs: 0, wants: 0 });
    cursor.setMonth(cursor.getMonth() + 1);
  }

  relevantTx.forEach(transaction => {
    const d = new Date(transaction.date);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const entry = monthsMap.get(key);
    if (!entry) return;
    if (transaction.type === 'income') {
      entry.income += transaction.amount;
    } else if (transaction.type === 'expense') {
      entry.expenses += transaction.amount;
      if (classifyBudgetCategory(transaction.category) === 'need') entry.needs += transaction.amount;
      else entry.wants += transaction.amount;
    }
  });

  return monthsMap;
}

export function buildMonthSummaries(
  monthsMap: ReadonlyMap<string, MonthBucket>,
  declaredIncome: number,
): MonthSummary[] {
  return Array.from(monthsMap.entries()).map(([key, data]) => {
    const income = data.income || declaredIncome;
    const savings = income - data.expenses;
    const savingsRate = income > 0 ? Math.round((savings / income) * 100) : 0;
    const [year, month] = key.split('-');
    return {
      key,
      label: `${MONTHS_SHORT[parseInt(month, 10) - 1]} ${year.slice(2)}`,
      income,
      expenses: data.expenses,
      savings,
      savingsRate,
    };
  });
}

export function selectAnalysisWindow(months: readonly MonthSummary[], currentKey: string) {
  const currentMonth = months.find(m => m.key === currentKey) || null;
  const completedMonths = months.filter(m => m.key !== currentKey && m.expenses > 0);
  const numCompleted = completedMonths.length;
  const analysisMonths = numCompleted > 0
    ? completedMonths
    : (currentMonth && currentMonth.expenses > 0 ? [currentMonth] : []);
  const analysisIsEstimated = numCompleted === 0;
  const analysisLabel = analysisIsEstimated
    ? 'Mes actual (estimado)'
    : `${numCompleted} ${numCompleted === 1 ? 'mes completo' : 'meses completos'}`;

  return {
    currentMonth,
    completedMonths,
    numCompleted,
    analysisMonths,
    analysisMonthKeyList: analysisMonths.map(m => m.key),
    analysisIsEstimated,
    analysisLabel,
  };
}

export function computeRule503020AndGaps(params: {
  analysisMonths: readonly MonthSummary[];
  analysisMonthKeyList: readonly string[];
  monthsMap: ReadonlyMap<string, MonthBucket>;
  declaredIncome: number;
}): {
  avgMonthlyExpenses: number;
  avgMonthlySavings: number;
  rule503020: Rule503020;
  needsGap: PlanGap;
  wantsGap: PlanGap;
  savingsGap: PlanGap;
} {
  const { analysisMonths, analysisMonthKeyList, monthsMap, declaredIncome } = params;
  const expenseSeries = dampenOutliers(analysisMonths.map(m => m.expenses));
  const avgMonthlyExpenses = computeNormalizedEwma(expenseSeries);
  const savingsSeries = analysisMonths.map((m, idx) => m.income - expenseSeries[idx]);
  const avgMonthlySavings = computeNormalizedEwma(savingsSeries);

  const needsSeries = dampenOutliers(analysisMonthKeyList.map(k => monthsMap.get(k)?.needs ?? 0));
  const wantsSeries = dampenOutliers(analysisMonthKeyList.map(k => monthsMap.get(k)?.wants ?? 0));
  const avgNeeds = computeNormalizedEwma(needsSeries);
  const avgWants = computeNormalizedEwma(wantsSeries);

  const rule503020: Rule503020 = {
    needs: avgNeeds,
    needsPct: declaredIncome > 0 ? Math.round((avgNeeds / declaredIncome) * 100) : 0,
    wants: avgWants,
    wantsPct: declaredIncome > 0 ? Math.round((avgWants / declaredIncome) * 100) : 0,
    savings: avgMonthlySavings,
    savingsPct: declaredIncome > 0 ? Math.round((avgMonthlySavings / declaredIncome) * 100) : 0,
  };

  return {
    avgMonthlyExpenses,
    avgMonthlySavings,
    rule503020,
    needsGap: buildSpendingGap(rule503020.needs, declaredIncome * 0.5),
    wantsGap: buildSpendingGap(rule503020.wants, declaredIncome * 0.3),
    savingsGap: buildSavingsGap(rule503020.savings, declaredIncome * 0.2),
  };
}
