import { SPECIAL_CATEGORIES } from '../../config/constants';
import type { Account, Categories, Transaction } from '../../types/finance';
import { getCreditCardUsedCredit } from '../../utils/accountStrategies';
import { findAccountForTransaction } from '../../utils/accountTransactions';
import { BalanceCalculator } from '../../utils/balanceCalculator';
import { ensureDate } from '../../utils/dateUtils';
import { detectHiddenSubscriptions } from '../../utils/financialPlanIntelligence';
import { formatCurrency } from '../../utils/formatters';
import type { FinancialContextOptions } from './chatTypes';

interface CategoryExpenseTotals {
  paid: number;
  pending: number;
  count: number;
}

const sumAmounts = (rows: readonly Transaction[]): number =>
  rows.reduce((sum, tx) => sum + tx.amount, 0);

const filterByMonth = (rows: readonly Transaction[], month: number, year: number): Transaction[] =>
  rows.filter(t => {
    const d = new Date(t.date);
    return d.getMonth() === month && d.getFullYear() === year;
  });

function buildExpenseAndIncomeBreakdowns(
  monthlyTransactions: readonly Transaction[],
  totalMonthlyExpenses: number
) {
  const expensesByCategory: Record<string, CategoryExpenseTotals> = {};
  monthlyTransactions
    .filter(t => t.type === 'expense')
    .forEach(t => {
      if (!expensesByCategory[t.category]) {
        expensesByCategory[t.category] = { paid: 0, pending: 0, count: 0 };
      }
      if (t.paid) expensesByCategory[t.category].paid += t.amount;
      else expensesByCategory[t.category].pending += t.amount;
      expensesByCategory[t.category].count++;
    });

  const categoryBreakdown = Object.entries(expensesByCategory)
    .sort(([, a], [, b]) => (b.paid + b.pending) - (a.paid + a.pending))
    .slice(0, 10)
    .map(([cat, data]) => {
      const total = data.paid + data.pending;
      const pct = totalMonthlyExpenses > 0 ? Math.round((total / totalMonthlyExpenses) * 100) : 0;
      const pendingNote = data.pending > 0 ? ` (${formatCurrency(data.pending)} pendiente)` : '';
      return `  - ${cat}: ${formatCurrency(total)} (${pct}%, ${data.count} transacciones)${pendingNote}`;
    })
    .join('\n');

  const incomeByCategory: Record<string, number> = {};
  monthlyTransactions
    .filter(t => t.type === 'income' && t.paid)
    .forEach(t => {
      incomeByCategory[t.category] = (incomeByCategory[t.category] || 0) + t.amount;
    });
  const incomeBreakdown = Object.entries(incomeByCategory)
    .sort(([, a], [, b]) => b - a)
    .map(([cat, amount]) => `  - ${cat}: ${formatCurrency(amount)}`)
    .join('\n');

  return { expensesByCategory, categoryBreakdown, incomeBreakdown };
}

function buildAccountsOverview(accounts: Account[], transactions: Transaction[]) {
  const activeAccounts = accounts.filter(a => !a.archived);
  const accountsSummary = activeAccounts
    .map(a => {
      const balance = BalanceCalculator.calculateAccountBalance(a, transactions);
      if (a.type === 'credit') {
        const used = getCreditCardUsedCredit(a, transactions);
        return `  - [ID:${a.id}] ${a.name} (Crédito): Usado ${formatCurrency(used)} de ${formatCurrency(a.creditLimit || 0)} (Disponible: ${formatCurrency(balance)})`;
      }
      const type = a.type === 'savings' ? 'Ahorro' : 'Efectivo';
      return `  - [ID:${a.id}] ${a.name} (${type}): ${formatCurrency(balance)}`;
    })
    .join('\n');

  const totalBalance = activeAccounts
    .filter(a => a.type !== 'credit')
    .reduce((sum, a) => sum + BalanceCalculator.calculateAccountBalance(a, transactions), 0);

  const totalCreditDebt = activeAccounts
    .filter(a => a.type === 'credit')
    .reduce((sum, a) => sum + getCreditCardUsedCredit(a, transactions), 0);

  return { accountsSummary, totalBalance, totalCreditDebt };
}

function buildRecentTransactionsSection(
  realTransactions: readonly Transaction[],
  accounts: Account[],
  includeRecentTransactions: boolean
): string {
  if (!includeRecentTransactions) {
    return '  (Omitidas para minimizar datos; pide detalle o recategorizacion para incluirlas)';
  }
  return [...realTransactions]
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    .slice(0, 20)
    .map(t => {
      const tipo = t.type === 'income' ? '📈 Ingreso' : t.type === 'expense' ? '📉 Gasto' : '🔄 Transferencia';
      const fecha = new Date(t.date).toLocaleDateString('es-CO');
      const account = findAccountForTransaction(accounts, t.accountId);
      const estado = t.paid ? '' : ' [PENDIENTE]';
      return `  - [ID:${t.id}] ${fecha} | ${tipo} | ${formatCurrency(t.amount)} | ${t.category} | ${t.description} | ${account?.name || 'N/A'} [ACC:${t.accountId}]${estado}`;
    })
    .join('\n');
}

function buildTrackingSections(input: {
  options: FinancialContextOptions;
  accounts: Account[];
  realTransactions: Transaction[];
  monthlyTransactions: readonly Transaction[];
  expensesByCategory: Record<string, CategoryExpenseTotals>;
}) {
  const { options, accounts, realTransactions, monthlyTransactions, expensesByCategory } = input;
  const budgetsSummary = (options.budgets ?? [])
    .filter(b => b.isActive)
    .map(b => {
      const catData = expensesByCategory[b.category];
      const spent = catData ? catData.paid + catData.pending : 0;
      const pct = b.monthlyLimit > 0 ? Math.round((spent / b.monthlyLimit) * 100) : 0;
      const alert = pct >= 100 ? ' [⚠️ EXCEDIDO]' : pct >= 85 ? ' [⚡ CERCA DEL LÍMITE]' : '';
      return `  - ${b.category}: ${formatCurrency(spent)} / ${formatCurrency(b.monthlyLimit)} (${pct}%)${alert}`;
    })
    .join('\n');

  const recurringSummary = (options.recurringPayments ?? [])
    .filter(r => r.isActive)
    .map(r => {
      const account = r.accountId ? findAccountForTransaction(accounts, r.accountId) : undefined;
      const paidThisMonth = monthlyTransactions.some(
        t => t.recurringPaymentId === r.id
          || (t.category === r.category && t.description.toLowerCase().includes(r.name.toLowerCase()))
      );
      const status = paidThisMonth ? '✓ Pagado este mes' : `⏳ Vence día ${r.dueDay}`;
      const freqLabel = r.frequency === 'yearly' ? 'Anual' : 'Mensual';
      return `  - ${r.name}: ${formatCurrency(r.amount)} (${freqLabel}, ${r.category}${account ? `, ${account.name}` : ''}) — ${status}`;
    })
    .join('\n');

  const debtsSummary = (options.debts ?? [])
    .filter(d => !d.isSettled && d.remainingAmount > 0)
    .map(d => {
      const kind = d.type === 'lent' ? 'Me deben' : 'Yo debo';
      const dueNote = d.dueDate
        ? ` | Vence: ${ensureDate(d.dueDate).toLocaleDateString('es-CO')}`
        : d.expectedPaymentDay
          ? ` | Pago esperado: día ${d.expectedPaymentDay}`
          : '';
      return `  - [${kind}] ${d.personName}: ${formatCurrency(d.remainingAmount)} pendiente de ${formatCurrency(d.originalAmount)}${d.description ? ` (${d.description})` : ''}${dueNote}`;
    })
    .join('\n');

  const goalsSummary = (options.savingsGoals ?? [])
    .filter(g => !g.isCompleted)
    .map(g => {
      const pct = g.targetAmount > 0 ? Math.round((g.currentAmount / g.targetAmount) * 100) : 0;
      return `  - ${g.name}: ${formatCurrency(g.currentAmount)} / ${formatCurrency(g.targetAmount)} (${pct}%)`;
    })
    .join('\n');

  const hiddenSubsSummary = detectHiddenSubscriptions({
    transactions: realTransactions,
    recurringPayments: options.recurringPayments ?? [],
  })
    .slice(0, 5)
    .map(s => `  - ${s.merchant}: ~${formatCurrency(s.estimatedAmount)}/mes (${s.monthsDetected} meses en ${s.category})`)
    .join('\n');

  return { budgetsSummary, recurringSummary, debtsSummary, goalsSummary, hiddenSubsSummary };
}

const pctDiff = (current: number, previous: number): number =>
  previous > 0 ? Math.round(((current - previous) / previous) * 100) : 0;

const signedPct = (value: number): string => `${value >= 0 ? '+' : ''}${value}%`;

interface MonthlyMetricsSummary {
  monthlyTransactions: Transaction[];
  monthlyIncome: number;
  monthlyExpensesPaid: number;
  monthlyExpensesPending: number;
  totalMonthlyExpenses: number;
  prevMonthIncome: number;
  prevMonthExpenses: number;
  prevMonthName: string;
  dayOfMonth: number;
  daysInMonth: number;
  avgDailyExpense: number;
  projectedMonthlyExpense: number;
  expenseDiff: number;
  incomeDiff: number;
  allPending: number;
  pendingCount: number;
}

function computeMonthlyMetrics(
  realTransactions: readonly Transaction[],
  now: Date
): MonthlyMetricsSummary {
  const currentMonth = now.getMonth();
  const currentYear = now.getFullYear();
  const prevMonth = currentMonth === 0 ? 11 : currentMonth - 1;
  const prevYear = currentMonth === 0 ? currentYear - 1 : currentYear;

  const monthlyTransactions = filterByMonth(realTransactions, currentMonth, currentYear);
  const prevMonthTransactions = filterByMonth(realTransactions, prevMonth, prevYear);
  const monthlyIncome = sumAmounts(monthlyTransactions.filter(t => t.type === 'income' && t.paid));
  const monthlyExpensesPaid = sumAmounts(monthlyTransactions.filter(t => t.type === 'expense' && t.paid));
  const monthlyExpensesPending = sumAmounts(monthlyTransactions.filter(t => t.type === 'expense' && !t.paid));
  const totalMonthlyExpenses = monthlyExpensesPaid + monthlyExpensesPending;
  const prevMonthIncome = sumAmounts(prevMonthTransactions.filter(t => t.type === 'income' && t.paid));
  const prevMonthExpenses = sumAmounts(prevMonthTransactions.filter(t => t.type === 'expense'));
  const pendingExpenses = realTransactions.filter(t => t.type === 'expense' && !t.paid);
  const dayOfMonth = now.getDate();
  const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
  const avgDailyExpense = dayOfMonth > 0 ? totalMonthlyExpenses / dayOfMonth : 0;

  return {
    monthlyTransactions,
    monthlyIncome,
    monthlyExpensesPaid,
    monthlyExpensesPending,
    totalMonthlyExpenses,
    prevMonthIncome,
    prevMonthExpenses,
    prevMonthName: new Date(prevYear, prevMonth).toLocaleDateString('es-CO', { month: 'long' }),
    dayOfMonth,
    daysInMonth,
    avgDailyExpense,
    projectedMonthlyExpense: avgDailyExpense * daysInMonth,
    expenseDiff: pctDiff(totalMonthlyExpenses, prevMonthExpenses),
    incomeDiff: pctDiff(monthlyIncome, prevMonthIncome),
    allPending: sumAmounts(pendingExpenses),
    pendingCount: pendingExpenses.length,
  };
}

/**
 * Genera el contexto financiero del usuario para el prompt del sistema.
 */
export function buildFinancialContext(
  transactions: Transaction[],
  accounts: Account[],
  categories: Categories,
  options: FinancialContextOptions = {},
): string {
  const now = new Date();
  const realTransactions = transactions.filter(
    t => !SPECIAL_CATEGORIES.adjustmentCategories.includes(t.category)
  );
  const m = computeMonthlyMetrics(realTransactions, now);
  const { expensesByCategory, categoryBreakdown, incomeBreakdown } =
    buildExpenseAndIncomeBreakdowns(m.monthlyTransactions, m.totalMonthlyExpenses);
  const { accountsSummary, totalBalance, totalCreditDebt } =
    buildAccountsOverview(accounts, transactions);
  const recentTx = buildRecentTransactionsSection(
    realTransactions,
    accounts,
    options.includeRecentTransactions ?? true
  );
  const tracking = buildTrackingSections({
    options, accounts, realTransactions, monthlyTransactions: m.monthlyTransactions, expensesByCategory,
  });
  const savingsRateLine = m.monthlyIncome > 0
    ? `- Tasa de ahorro: ${Math.round(((m.monthlyIncome - m.totalMonthlyExpenses) / m.monthlyIncome) * 100)}%`
    : '';
  const hiddenSubsBlock = tracking.hiddenSubsSummary
    ? `\n🔍 CARGOS REPETIDOS DETECTADOS (posibles suscripciones sin registrar):\n${tracking.hiddenSubsSummary}`
    : '';

  return `
CONTEXTO FINANCIERO DEL USUARIO (${now.toLocaleDateString('es-CO', { month: 'long', year: 'numeric' })}):
Fecha actual: ${now.toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
Día ${m.dayOfMonth} de ${m.daysInMonth} del mes (${Math.round((m.dayOfMonth / m.daysInMonth) * 100)}% del mes transcurrido)

💰 BALANCE GENERAL:
- Dinero disponible (cuentas y efectivo): ${formatCurrency(totalBalance)}
- Deuda en créditos: ${formatCurrency(totalCreditDebt)}
- Patrimonio neto: ${formatCurrency(totalBalance - totalCreditDebt)}
- Gastos pendientes de pago: ${formatCurrency(m.allPending)} (${m.pendingCount} transacciones)

📊 RESUMEN DEL MES ACTUAL:
- Ingresos recibidos: ${formatCurrency(m.monthlyIncome)}
- Gastos pagados: ${formatCurrency(m.monthlyExpensesPaid)}
- Gastos pendientes: ${formatCurrency(m.monthlyExpensesPending)}
- Total gastos: ${formatCurrency(m.totalMonthlyExpenses)}
- Balance del mes: ${formatCurrency(m.monthlyIncome - m.totalMonthlyExpenses)}
- Promedio diario de gasto: ${formatCurrency(m.avgDailyExpense)}
- Proyección de gasto a fin de mes: ${formatCurrency(m.projectedMonthlyExpense)}
${savingsRateLine}

📈 INGRESOS POR FUENTE ESTE MES:
${incomeBreakdown || '  (Sin ingresos registrados)'}

📉 GASTOS POR CATEGORÍA ESTE MES (de mayor a menor):
${categoryBreakdown || '  (Sin gastos este mes)'}

📅 COMPARACIÓN CON ${m.prevMonthName.toUpperCase()}:
- Ingresos mes anterior: ${formatCurrency(m.prevMonthIncome)} (${signedPct(m.incomeDiff)} vs actual)
- Gastos mes anterior: ${formatCurrency(m.prevMonthExpenses)} (${signedPct(m.expenseDiff)} vs actual)

🏦 CUENTAS:
${accountsSummary || '  (Sin cuentas)'}

🎯 PRESUPUESTOS ACTIVOS ESTE MES:
${tracking.budgetsSummary || '  (Sin presupuestos configurados)'}

🔄 PAGOS PERIÓDICOS Y SUSCRIPCIONES:
${tracking.recurringSummary || '  (Sin pagos periódicos registrados)'}${hiddenSubsBlock}

🤝 PRÉSTAMOS Y DEUDAS ACTIVAS:
${tracking.debtsSummary || '  (Sin préstamos ni deudas pendientes)'}

🏆 METAS DE AHORRO ACTIVAS:
${tracking.goalsSummary || '  (Sin metas de ahorro activas)'}

📋 ÚLTIMAS 20 TRANSACCIONES:
${recentTx || '  (Sin transacciones)'}

🏷️ CATEGORÍAS DISPONIBLES:
Gastos: ${categories.expense.join(', ')}
Ingresos: ${categories.income.join(', ')}

Total de transacciones históricas: ${transactions.length} (reales: ${realTransactions.length})
`.trim();
}
