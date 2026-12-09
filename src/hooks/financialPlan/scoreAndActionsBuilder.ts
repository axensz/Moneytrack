import type { BudgetCategoryGroup } from '../../utils/budgetPlanning';
import type { CategoryTrendInsight } from '../../utils/financialPlanIntelligence';
import type {
  EmergencyFund,
  FinancialScore,
  MonthSummary,
  NextStep,
  PlanActionItem,
  PlanGap,
  PlanTopDriver,
  Rule503020,
  SavingsProjection,
} from './financialPlanTypes';

const NEXT_STEP_COPY: Record<NextStep['dimension'], { label: string; message: string }> = {
  savingsRate: {
    label: 'Ahorro',
    message: 'Tu ahorro es el punto más flojo. Aumenta tu tasa de ahorro recortando gastos no esenciales antes de fin de mes.',
  },
  consistency: {
    label: 'Consistencia',
    message: 'Ahorras de forma irregular. Aparta un monto fijo apenas recibes tu ingreso, antes de gastar.',
  },
  needsRatio: {
    label: 'Necesidades',
    message: 'Tus necesidades superan el 50% ideal. Revisa los fijos grandes (vivienda, servicios) o renegocia tarifas.',
  },
  debtControl: {
    label: 'Control',
    message: 'Estás gastando casi todo lo que ingresas. Deja un margen mensual para no terminar endeudándote.',
  },
};

export function buildDriversAndActions(params: {
  categoryTrends: ReadonlyMap<string, CategoryTrendInsight>;
  declaredIncome: number;
  needsGap: PlanGap;
  wantsGap: PlanGap;
  savingsGap: PlanGap;
}): { topDrivers: PlanTopDriver[]; actionItems: PlanActionItem[] } {
  const { categoryTrends, declaredIncome, needsGap, wantsGap, savingsGap } = params;
  const gapForGroup = (group: BudgetCategoryGroup) => (
    group === 'need'
      ? (needsGap.status === 'over' ? needsGap.difference : 0)
      : (wantsGap.status === 'over' ? wantsGap.difference : 0)
  );

  const categorySummaries: PlanTopDriver[] = Array.from(categoryTrends.values())
    .map(data => ({
      category: data.category,
      group: data.group,
      spent: data.ewmaSpent,
      pctOfIncome: declaredIncome > 0 ? Math.round((data.ewmaSpent / declaredIncome) * 100) : 0,
      suggestedReduction: Math.min(data.ewmaSpent, gapForGroup(data.group)),
      trend: data.trend,
      trendSlopePct: data.trendSlopePct,
    }))
    .sort((a, b) => b.spent - a.spent);

  const topDrivers = categorySummaries
    .filter(d => d.suggestedReduction > 0)
    .sort((a, b) => b.suggestedReduction - a.suggestedReduction || b.spent - a.spent);

  const topNeed = categorySummaries.find(d => d.group === 'need');
  const topWant = categorySummaries.find(d => d.group === 'want');
  const actionItems: PlanActionItem[] = [];

  if (savingsGap.status === 'under') {
    actionItems.push({
      kind: 'increase_savings',
      label: topWant ? `Libera ahorro desde ${topWant.category}` : 'Aparta ahorro primero',
      message: topWant
        ? 'Recorta primero el gasto discrecional más grande para acercarte al 20% de ahorro.'
        : 'Separa este monto apenas recibas tu ingreso para acercarte al 20% de ahorro.',
      amount: topWant ? Math.min(savingsGap.difference, topWant.spent) : savingsGap.difference,
      category: topWant?.category,
    });
  }
  if (needsGap.status === 'over' && topNeed) {
    actionItems.push({
      kind: 'reduce_need',
      label: `Ajusta ${topNeed.category}`,
      message: 'Esta necesidad explica la mayor parte del exceso frente al 50% ideal.',
      amount: Math.min(needsGap.difference, topNeed.spent),
      category: topNeed.category,
    });
  }
  if (wantsGap.status === 'over' && topWant) {
    actionItems.push({
      kind: 'reduce_want',
      label: `Recorta ${topWant.category}`,
      message: 'Este gusto es el mejor candidato para recuperar margen este mes.',
      amount: Math.min(wantsGap.difference, topWant.spent),
      category: topWant.category,
    });
  }

  return {
    topDrivers,
    actionItems: actionItems.sort((a, b) => b.amount - a.amount).slice(0, 3),
  };
}

const scoreSavingsRatePoints = (savingsPct: number): number => {
  if (savingsPct >= 20) return 30;
  if (savingsPct >= 10) return 20;
  return savingsPct > 0 ? 10 : 0;
};

const scoreLevelFromTotal = (totalScore: number): FinancialScore['level'] => {
  if (totalScore >= 80) return 'excelente';
  if (totalScore >= 60) return 'bueno';
  return totalScore >= 40 ? 'regular' : 'crítico';
};

export function computeFinancialScoreAndNextStep(params: {
  rule503020: Rule503020;
  completedMonths: readonly MonthSummary[];
  currentMonth: MonthSummary | null;
  declaredIncome: number;
  avgMonthlyExpenses: number;
}): { score: FinancialScore; nextStep: NextStep | null } {
  const { rule503020, completedMonths, currentMonth, declaredIncome, avgMonthlyExpenses } = params;
  const numCompleted = completedMonths.length;
  const savingsRatePts = scoreSavingsRatePoints(rule503020.savingsPct);

  const positiveSavingsMonths = completedMonths.filter(m => m.savings > 0).length;
  const consistencyPts = numCompleted > 0
    ? Math.round((positiveSavingsMonths / numCompleted) * 25)
    : (currentMonth && currentMonth.savings > 0 ? 25 : 0);

  const needsRatioPts = rule503020.needsPct <= 50 ? 25 : rule503020.needsPct <= 60 ? 15 : 5;
  const expenseRatio = declaredIncome > 0 ? avgMonthlyExpenses / declaredIncome : 1;
  const debtControlPts = expenseRatio <= 1 ? 20 : expenseRatio <= 1.1 ? 10 : 0;

  const totalScore = savingsRatePts + consistencyPts + needsRatioPts + debtControlPts;
  const level = scoreLevelFromTotal(totalScore);

  const dims = [
    { dimension: 'savingsRate' as const, pts: savingsRatePts, max: 30 },
    { dimension: 'consistency' as const, pts: consistencyPts, max: 25 },
    { dimension: 'needsRatio' as const, pts: needsRatioPts, max: 25 },
    { dimension: 'debtControl' as const, pts: debtControlPts, max: 20 },
  ];
  const weakest = dims.reduce((a, b) => (b.pts / b.max < a.pts / a.max ? b : a));

  return {
    score: {
      total: totalScore,
      breakdown: {
        savingsRate: savingsRatePts,
        consistency: consistencyPts,
        needsRatio: needsRatioPts,
        debtControl: debtControlPts,
      },
      level,
    },
    nextStep: totalScore >= 100
      ? null
      : { dimension: weakest.dimension, ...NEXT_STEP_COPY[weakest.dimension] },
  };
}

export function buildEmergencyFundAndProjection(params: {
  liquidBalance: number;
  declaredIncome: number;
  avgMonthlyExpenses: number;
  avgMonthlySavings: number;
  completedMonths: readonly MonthSummary[];
}): {
  emergencyFund: EmergencyFund;
  projection: SavingsProjection;
  trend: 'improving' | 'stable' | 'declining';
} {
  const {
    liquidBalance,
    declaredIncome,
    avgMonthlyExpenses,
    avgMonthlySavings,
    completedMonths,
  } = params;
  const reliableMonthlySavings = declaredIncome - avgMonthlyExpenses;
  const monthlySavingsForProjection = Math.max(0, reliableMonthlySavings);

  const liquidForFund = Math.max(0, liquidBalance);
  const target3m = avgMonthlyExpenses * 3;
  const target6m = avgMonthlyExpenses * 6;
  const coverageMonths = avgMonthlyExpenses > 0 ? liquidForFund / avgMonthlyExpenses : 0;
  const monthsToReach = (remaining: number): number | null => (
    remaining <= 0
      ? 0
      : monthlySavingsForProjection > 0
        ? Math.ceil(remaining / monthlySavingsForProjection)
        : null
  );

  const emergencyFund: EmergencyFund = {
    liquidBalance: liquidForFund,
    monthlyExpenses: avgMonthlyExpenses,
    coverageMonths,
    target3m,
    target6m,
    monthsTo3m: monthsToReach(Math.max(0, target3m - liquidForFund)),
    monthsTo6m: monthsToReach(Math.max(0, target6m - liquidForFund)),
    status: coverageMonths >= 6
      ? 'ideal'
      : coverageMonths >= 3 ? 'covered' : coverageMonths >= 1 ? 'building' : 'none',
  };

  const projection: SavingsProjection = {
    currentMonthly: completedMonths.length > 0 ? avgMonthlySavings : monthlySavingsForProjection,
    projectedMonthly: monthlySavingsForProjection,
    in3Months: monthlySavingsForProjection * 3,
    in6Months: monthlySavingsForProjection * 6,
    in12Months: monthlySavingsForProjection * 12,
    monthsToEmergencyFund: emergencyFund.monthsTo3m,
  };

  let trend: 'improving' | 'stable' | 'declining' = 'stable';
  if (completedMonths.length >= 2) {
    const last = completedMonths[completedMonths.length - 1];
    const prev = completedMonths[completedMonths.length - 2];
    if (last.savingsRate > prev.savingsRate + 5) trend = 'improving';
    else if (last.savingsRate < prev.savingsRate - 5) trend = 'declining';
  }

  return { emergencyFund, projection, trend };
}
