import { useMemo, useState } from 'react';
import { useUIPreferences } from '../../../../contexts/UIPreferencesContext';
import { useAuth } from '../../../../hooks/useAuth';
import { useAutoBudgetSync } from '../../../../hooks/useAutoBudgetSync';
import { useBudgetRecommendations } from '../../../../hooks/useBudgetRecommendations';
import { useFinancialPlan, type PlanConfig } from '../../../../hooks/useFinancialPlan';
import {
  useAccountDomain,
  useBudgetsDomain,
  useCategoryDomain,
  useRecurringDomain,
  useTransactionDomain,
} from '../../../../hooks/useFinanceSelectors';
import { usePlanConfig } from '../../../../hooks/usePlanConfig';
import { formatCurrency, parseCurrency } from '../../../../utils/formatters';
import { monthKeyOf } from '../../../../utils/recurringDates';
import { computeBudgetSyncDiff } from '../../../../utils/salarySpendingPlan';
import { showToast } from '../../../../utils/toastHelpers';
import {
  buildPlanEmptyState,
  buildPlanLiveContext,
  buildSalaryActions,
  parseValidatedIncomeConfig,
  type PlanEmptyStateInfo,
  type SalaryActionItem,
} from './financialPlanViewHelpers';

export type { PlanEmptyStateInfo, SalaryActionItem };

const notifyBudgetSyncResult = (
  result: { created: number; updated: number },
  mode: 'auto' | 'manual'
) => {
  const totalChanged = result.created + result.updated;
  if (totalChanged <= 0) return;
  showToast.success(
    mode === 'auto'
      ? `Presupuestos actualizados automáticamente (${totalChanged})`
      : `Presupuestos sincronizados (${totalChanged})`,
  );
};

const notifyBudgetSyncError = (
  _error: unknown,
  mode: 'auto' | 'manual',
  result: { created: number; updated: number; failed: number }
) => {
  const totalSucceeded = result.created + result.updated;
  if (totalSucceeded > 0 && result.failed > 0) {
    showToast.error(
      `Se sincronizaron ${totalSucceeded} presupuestos, pero ${result.failed} fallaron. Puedes reintentar.`,
    );
    return;
  }
  if (mode === 'manual') {
    showToast.error('No se pudieron sincronizar los presupuestos. Intenta de nuevo.');
  }
};

function usePlanIncomeControls(input: {
  planConfig: PlanConfig | null;
  saveConfig: (config: PlanConfig) => Promise<boolean>;
}) {
  const { planConfig, saveConfig } = input;
  const [showIncomeEditor, setShowIncomeEditor] = useState(false);
  const [incomeEdit, setIncomeEdit] = useState('');
  const [paydayEdit, setPaydayEdit] = useState('');
  const [isSavingAutoSync, setIsSavingAutoSync] = useState(false);

  const handleOpenIncomeEditor = () => {
    if (!planConfig) return;
    setIncomeEdit(String(planConfig.declaredIncome));
    setPaydayEdit(planConfig.payday ? String(planConfig.payday) : '');
    setShowIncomeEditor(true);
  };

  const handleIncomeUpdate = async () => {
    if (!planConfig) return;
    const nextConfig = parseValidatedIncomeConfig(planConfig, incomeEdit, paydayEdit);
    if (!nextConfig) return;
    try {
      if (!(await saveConfig(nextConfig))) return;
      setShowIncomeEditor(false);
      showToast.success('Sueldo mensual actualizado');
    } catch {
      showToast.error('No se pudo actualizar el sueldo. Intenta de nuevo.');
    }
  };

  const handleApplyDetectedIncome = async (detectedIncome: number) => {
    if (!planConfig || detectedIncome <= 0) return;
    try {
      if (!(await saveConfig({ ...planConfig, declaredIncome: detectedIncome }))) return;
      setShowIncomeEditor(false);
      showToast.success('Sueldo mensual actualizado según tus ingresos reales');
    } catch {
      showToast.error('No se pudo actualizar el sueldo. Intenta de nuevo.');
    }
  };

  const handleToggleAutoSyncBudgets = async (nextEnabled: boolean) => {
    if (!planConfig || isSavingAutoSync) return;
    setIsSavingAutoSync(true);
    try {
      if (!(await saveConfig({ ...planConfig, autoSyncBudgets: nextEnabled }))) return;
      showToast.success(
        nextEnabled
          ? 'Sincronización automática de presupuestos activada'
          : 'Sincronización automática desactivada',
      );
    } catch {
      showToast.error('No se pudo guardar esta preferencia. Intenta de nuevo.');
    } finally {
      setIsSavingAutoSync(false);
    }
  };

  return {
    showIncomeEditor, setShowIncomeEditor,
    incomeEdit, setIncomeEdit,
    paydayEdit, setPaydayEdit,
    isSavingAutoSync,
    handleOpenIncomeEditor,
    handleIncomeUpdate,
    handleApplyDetectedIncome,
    handleToggleAutoSyncBudgets,
  };
}

function useFinancialPlanControls(input: {
  planConfig: PlanConfig | null;
  saveConfig: (config: PlanConfig) => Promise<boolean>;
  clearConfig: () => Promise<boolean>;
  onUseBudgetSuggestion?: (category: string, suggestedLimit: number) => void;
}) {
  const { planConfig, saveConfig, clearConfig, onUseBudgetSuggestion } = input;
  const [showSetup, setShowSetup] = useState(false);
  const [showCloseConfirm, setShowCloseConfirm] = useState(false);
  const [planMinimized, setPlanMinimized] = useState(false);
  const [setupForm, setSetupForm] = useState({
    startMonth: monthKeyOf(new Date()),
    income: '',
  });
  const incomeControls = usePlanIncomeControls({ planConfig, saveConfig });

  const handleSetupSubmit = async () => {
    const income = parseCurrency(setupForm.income);
    if (isNaN(income) || income <= 0) {
      showToast.error('Ingresa tu ingreso mensual');
      return;
    }
    try {
      if (!(await saveConfig({ startMonth: setupForm.startMonth, declaredIncome: income }))) return;
      setShowSetup(false);
      setShowCloseConfirm(false);
      showToast.success('Plan financiero iniciado');
    } catch {
      showToast.error('No se pudo iniciar el plan. Intenta de nuevo.');
    }
  };

  const handleClosePlan = async () => {
    try {
      if (!(await clearConfig())) return;
      setShowCloseConfirm(false);
      setShowSetup(false);
      incomeControls.setShowIncomeEditor(false);
      showToast.success('Plan financiero cerrado');
    } catch {
      showToast.error('No se pudo cerrar el plan. Intenta de nuevo.');
    }
  };

  const handleUseRecommendation = (category: string, suggestedLimit: number) => {
    if (!onUseBudgetSuggestion) return;
    onUseBudgetSuggestion(category, suggestedLimit);
    showToast.success('Sugerencia lista en Presupuestos');
  };

  return {
    showSetup, setShowSetup,
    showCloseConfirm, setShowCloseConfirm,
    planMinimized, setPlanMinimized,
    setupForm, setSetupForm,
    ...incomeControls,
    handleSetupSubmit,
    handleClosePlan,
    handleUseRecommendation,
  };
}

const isAutoBudgetSyncReady = (flags: {
  planLoading: boolean;
  balancesReady: boolean;
  budgetsHydrated?: boolean;
  recurringHydrated?: boolean;
  hasPlan: boolean;
}): boolean => (
  !flags.planLoading
  && flags.balancesReady
  && (flags.budgetsHydrated ?? true)
  && (flags.recurringHydrated ?? true)
  && flags.hasPlan
);

export function useFinancialPlanViewState(
  onUseBudgetSuggestion?: (category: string, suggestedLimit: number) => void
) {
  const { budgets, addBudget, updateBudget, budgetsHydrated } = useBudgetsDomain();
  const { categories } = useCategoryDomain();
  const { transactions, balanceTransactions } = useTransactionDomain();
  const { accounts, getAccountBalance, getCreditUsed, balancesReady } = useAccountDomain();
  const { recurringPayments, recurringHydrated } = useRecurringDomain();
  const { hideBalances } = useUIPreferences();
  const { user, loading: authLoading } = useAuth();
  const planTransactions = balanceTransactions?.length ? balanceTransactions : transactions;

  const planLiveContext = useMemo(
    () => buildPlanLiveContext({
      accounts, getAccountBalance, getCreditUsed, recurringPayments,
      expenseCategories: categories.expense,
    }),
    [accounts, getAccountBalance, getCreditUsed, recurringPayments, categories.expense]
  );

  const { config: planConfig, loading: planLoading, saveConfig, clearConfig } =
    usePlanConfig(user?.uid ?? null, authLoading);
  const plan = useFinancialPlan(planTransactions, planConfig, planLiveContext);
  const budgetSyncDiff = useMemo(
    () => computeBudgetSyncDiff(plan?.salaryPlan.categoryAllocations ?? [], budgets, categories.expense),
    [plan, budgets, categories.expense],
  );
  const syncReady = isAutoBudgetSyncReady({
    planLoading, balancesReady, budgetsHydrated, recurringHydrated, hasPlan: Boolean(plan),
  });

  const { isSyncing: isSyncingBudgets, syncNow: syncBudgetsNow } = useAutoBudgetSync({
    enabled: Boolean(planConfig?.autoSyncBudgets),
    ready: syncReady,
    sessionKey: user?.uid ?? 'guest',
    diff: budgetSyncDiff,
    addBudget,
    updateBudget,
    onSynced: notifyBudgetSyncResult,
    onError: notifyBudgetSyncError,
  });

  const budgetAnalysis = useBudgetRecommendations(planTransactions, budgets, planConfig?.declaredIncome);
  const planEmptyState = useMemo(
    () => buildPlanEmptyState(planConfig, planTransactions),
    [planConfig, planTransactions]
  );
  const controls = useFinancialPlanControls({
    planConfig, saveConfig, clearConfig, onUseBudgetSuggestion,
  });

  return {
    planConfig, planLoading, balancesReady, plan, budgetSyncDiff,
    isSyncingBudgets, syncBudgetsNow,
    visibleRecommendations: budgetAnalysis?.recommendations.slice(0, 3) ?? [],
    salaryActions: buildSalaryActions(planConfig),
    planEmptyState,
    displayAmount: (amount: number) => (hideBalances ? '\u2022\u2022\u2022\u2022\u2022\u2022' : formatCurrency(amount)),
    ...controls,
  };
}
