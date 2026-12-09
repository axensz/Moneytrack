import type { PlanConfig } from '../../../../hooks/useFinancialPlan';
import type { Account, RecurringPayment, Transaction } from '../../../../types/finance';
import { isRealBudgetExpense } from '../../../../utils/budgetPlanning';
import { parseCurrency } from '../../../../utils/formatters';
import { showToast } from '../../../../utils/toastHelpers';

export interface SalaryActionItem {
  key: string;
  label: string;
  message: string;
  amount: number;
}

export interface PlanEmptyStateInfo {
  title: string;
  message: string;
}

export function buildPlanLiveContext(input: {
  accounts: Account[];
  getAccountBalance: (id: string) => number;
  getCreditUsed: (id: string) => number;
  recurringPayments: RecurringPayment[];
  expenseCategories: string[];
}) {
  const { accounts, getAccountBalance, getCreditUsed, recurringPayments, expenseCategories } = input;
  const activeAccounts = accounts.filter(a => !a.archived);
  const liquidBalance = activeAccounts
    .filter(a => a.type !== 'credit')
    .reduce((sum, a) => sum + getAccountBalance(a.id!), 0);
  const creditAccounts = activeAccounts.filter(a => a.type === 'credit');
  const limit = creditAccounts.reduce((s, a) => s + (a.creditLimit || 0), 0);
  const used = creditAccounts.reduce((s, a) => s + getCreditUsed(a.id!), 0);
  const accountSnapshots = accounts
    .filter(a => Boolean(a.id))
    .map(a => ({
      id: a.id!,
      name: a.name,
      type: a.type,
      balance: a.type !== 'credit' ? getAccountBalance(a.id!) : 0,
      creditLimit: a.creditLimit,
      creditUsed: a.type === 'credit' ? getCreditUsed(a.id!) : 0,
      interestRate: a.interestRate,
      archived: a.archived,
    }));

  return {
    liquidBalance,
    creditUtilization: limit > 0 ? { used, limit, ratio: used / limit } : null,
    recurringPayments,
    accounts: accountSnapshots,
    expenseCategories,
  };
}

export function buildPlanEmptyState(
  planConfig: PlanConfig | null,
  planTransactions: readonly Transaction[]
): PlanEmptyStateInfo | null {
  if (!planConfig) return null;
  if (!planConfig.declaredIncome || planConfig.declaredIncome <= 0) {
    return {
      title: 'Falta configurar ingreso',
      message: 'Ingresa tu ingreso mensual neto para calcular necesidades, gustos y ahorro.',
    };
  }
  const [startYear, startMo] = planConfig.startMonth.split('-').map(Number);
  const startDate = new Date(startYear, startMo - 1, 1);
  const paidExpenses = planTransactions.filter(
    t => isRealBudgetExpense(t) && new Date(t.date) >= startDate
  );
  if (paidExpenses.length === 0) {
    return {
      title: 'Faltan gastos pagados',
      message: `Registra al menos un gasto pagado desde ${planConfig.startMonth} para calcular necesidades, gustos y ahorro real.`,
    };
  }
  return {
    title: 'No hay suficientes datos',
    message: `Revisa el mes inicial (${planConfig.startMonth}) o agrega más movimientos pagados para generar el plan.`,
  };
}

export function buildSalaryActions(planConfig: PlanConfig | null): SalaryActionItem[] {
  if (!planConfig) return [];
  return [
    {
      key: 'savings',
      label: 'Aparta para ahorro',
      message: 'Meta mensual del 20% de tu sueldo.',
      amount: planConfig.declaredIncome * 0.2,
    },
    {
      key: 'needs',
      label: 'Reserva para necesidades',
      message: 'Límite mensual del 50% para vivienda, salud y demás gastos esenciales.',
      amount: planConfig.declaredIncome * 0.5,
    },
    {
      key: 'wants',
      label: 'Reserva para gustos',
      message: 'Límite mensual del 30% para compras personales y otros gastos discrecionales.',
      amount: planConfig.declaredIncome * 0.3,
    },
  ];
}

export function parseValidatedIncomeConfig(
  planConfig: PlanConfig,
  incomeEdit: string,
  paydayEdit: string
): PlanConfig | null {
  const income = parseCurrency(incomeEdit);
  if (isNaN(income) || income <= 0) {
    showToast.error('Ingresa un sueldo mensual válido');
    return null;
  }
  const trimmedPayday = paydayEdit.trim();
  let parsedPayday: number | undefined;
  if (trimmedPayday !== '') {
    const candidate = Number(trimmedPayday);
    if (!Number.isInteger(candidate) || candidate < 1 || candidate > 31) {
      showToast.error('El día de pago debe estar entre 1 y 31');
      return null;
    }
    parsedPayday = candidate;
  }
  const nextConfig: PlanConfig = { ...planConfig, declaredIncome: income };
  if (parsedPayday !== undefined) {
    nextConfig.payday = parsedPayday;
  } else {
    delete nextConfig.payday;
  }
  return nextConfig;
}
