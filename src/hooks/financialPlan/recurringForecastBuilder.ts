import type { RecurringPayment, Transaction } from '../../types/finance';
import { classifyBudgetCategory } from '../../utils/budgetPlanning';
import {
  calendarDayDifference,
  indexPaidRecurringTransactions,
  isRecurringPaidForMonth,
  monthKeyOf,
  recurringDueDateForMonth,
} from '../../utils/recurringDates';
import {
  buildSavingsGap,
  type MonthBucket,
  type RecurringForecastItem,
  type RecurringMonthForecast,
} from './financialPlanTypes';

function buildPendingRecurringItems(params: {
  dueRecurringPayments: ReadonlyArray<{ payment: RecurringPayment; dueDate: Date }>;
  paidRecurringIndex: ReturnType<typeof indexPaidRecurringTransactions>;
  now: Date;
}): RecurringForecastItem[] {
  const { dueRecurringPayments, paidRecurringIndex, now } = params;
  const year = now.getFullYear();
  const month = now.getMonth();
  return dueRecurringPayments
    .filter(({ payment }) => !isRecurringPaidForMonth(payment, paidRecurringIndex, year, month))
    .map(({ payment, dueDate }) => {
      const daysUntilDue = calendarDayDifference(now, dueDate);
      const group = classifyBudgetCategory(payment.category);
      const status: RecurringForecastItem['status'] =
        daysUntilDue < 0 ? 'overdue' : daysUntilDue <= 7 ? 'soon' : 'scheduled';
      return {
        id: payment.id || `${payment.name}-${payment.category}-${payment.dueDay}`,
        name: payment.name,
        category: payment.category,
        group,
        amount: payment.amount,
        dueDate,
        daysUntilDue,
        status,
        accountId: payment.accountId,
      };
    })
    .sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime() || b.amount - a.amount);
}

function computeRealisticProjectedExpenses(params: {
  now: Date;
  currentKey: string;
  relevantTx: readonly Transaction[];
  avgMonthlyExpenses: number;
  scheduledMonthlyTotal: number;
  projectedExpenses: number;
}): number {
  const {
    now,
    currentKey,
    relevantTx,
    avgMonthlyExpenses,
    scheduledMonthlyTotal,
    projectedExpenses,
  } = params;
  const daysInCurrentMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const elapsedDays = Math.max(1, now.getDate());
  const remainingDays = Math.max(0, daysInCurrentMonth - elapsedDays);
  const historicalVariableMonthly = Math.max(0, avgMonthlyExpenses - scheduledMonthlyTotal);
  const currentVariablePaid = relevantTx
    .filter(
      t => t.type === 'expense' && monthKeyOf(new Date(t.date)) === currentKey && !t.recurringPaymentId,
    )
    .reduce((sum, t) => sum + t.amount, 0);
  const dailyVariableRate = currentVariablePaid > 0
    ? (currentVariablePaid / elapsedDays) * 0.6 + (historicalVariableMonthly / daysInCurrentMonth) * 0.4
    : historicalVariableMonthly / daysInCurrentMonth;
  return Math.round(projectedExpenses + dailyVariableRate * remainingDays);
}

export function buildRecurringMonthForecast(params: {
  transactions: readonly Transaction[];
  relevantTx: readonly Transaction[];
  recurringPayments: readonly RecurringPayment[];
  currentMonthData: MonthBucket;
  currentKey: string;
  declaredIncome: number;
  avgMonthlyExpenses: number;
  now: Date;
}) {
  const {
    transactions,
    relevantTx,
    recurringPayments,
    currentMonthData,
    currentKey,
    declaredIncome,
    avgMonthlyExpenses,
    now,
  } = params;

  const paidRecurringIndex = indexPaidRecurringTransactions(transactions);
  const dueRecurringPayments = recurringPayments
    .map(payment => ({
      payment,
      dueDate: recurringDueDateForMonth(payment, now.getFullYear(), now.getMonth()),
    }))
    .filter((entry): entry is { payment: RecurringPayment; dueDate: Date } => Boolean(entry.dueDate));

  const items = buildPendingRecurringItems({ dueRecurringPayments, paidRecurringIndex, now });
  const pendingAmount = items.reduce((sum, item) => sum + item.amount, 0);
  const overdueAmount = items
    .filter(item => item.status === 'overdue')
    .reduce((sum, item) => sum + item.amount, 0);
  const pendingNeeds = items.filter(item => item.group === 'need').reduce((sum, i) => sum + i.amount, 0);
  const pendingWants = items.filter(item => item.group === 'want').reduce((sum, i) => sum + i.amount, 0);

  const projectedExpenses = currentMonthData.expenses + pendingAmount;
  const projectedNeeds = currentMonthData.needs + pendingNeeds;
  const projectedWants = currentMonthData.wants + pendingWants;
  const projectedSavings = declaredIncome - projectedExpenses;
  const scheduledMonthlyTotal = dueRecurringPayments.reduce(
    (sum, { payment }) => sum + payment.amount,
    0,
  );
  const realisticProjectedExpenses = computeRealisticProjectedExpenses({
    now, currentKey, relevantTx, avgMonthlyExpenses, scheduledMonthlyTotal, projectedExpenses,
  });

  const recurringForecast: RecurringMonthForecast = {
    monthLabel: now.toLocaleDateString('es-CO', { month: 'long', year: 'numeric' }),
    scheduledAmount: scheduledMonthlyTotal,
    pendingAmount,
    overdueAmount,
    projectedExpenses,
    projectedSavings,
    projectedSavingsRate: declaredIncome > 0 ? Math.round((projectedSavings / declaredIncome) * 100) : 0,
    projectedNeeds,
    projectedWants,
    projectedNeedsPct: declaredIncome > 0 ? Math.round((projectedNeeds / declaredIncome) * 100) : 0,
    projectedWantsPct: declaredIncome > 0 ? Math.round((projectedWants / declaredIncome) * 100) : 0,
    projectedSavingsGap: buildSavingsGap(projectedSavings, declaredIncome * 0.2),
    realisticProjectedExpenses,
    realisticProjectedSavings: declaredIncome - realisticProjectedExpenses,
    items,
  };

  return { recurringForecast, recurringItems: items, paidRecurringIndex };
}
