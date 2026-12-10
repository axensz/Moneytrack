import React from 'react';
import { render, renderHook, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useFinancialPlanViewState } from '../../components/views/financial-plan/hooks/useFinancialPlanViewState';
import { SalarySpendingPlanCard } from '../../components/views/financial-plan/components/SalarySpendingPlanCard';
import { buildMonthlySalaryPlan, computeBudgetSyncDiff } from '../../utils/salarySpendingPlan';

vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('../../contexts/UIPreferencesContext', () => ({
  useUIPreferences: () => ({ hideBalances: false }),
}));
vi.mock('../../hooks/usePlanConfig', () => ({
  usePlanConfig: () => ({
    config: null,
    saveConfig: vi.fn().mockResolvedValue(true),
    clearConfig: vi.fn().mockResolvedValue(true),
    loading: false,
  }),
}));
vi.mock('../../hooks/useFinanceSelectors', () => ({
  useTransactionDomain: () => ({ transactions: [], balanceTransactions: [], balancesReady: true }),
  useAccountDomain: () => ({ accounts: [], getAccountBalance: () => 0, getCreditUsed: () => 0 }),
  useCategoryDomain: () => ({ categories: { expense: [], income: [] } }),
  useRecurringDomain: () => ({ recurringPayments: [], recurringHydrated: true }),
  useBudgetsDomain: () => ({
    budgets: [],
    budgetsHydrated: true,
    addBudget: vi.fn().mockResolvedValue(undefined),
    updateBudget: vi.fn().mockResolvedValue(undefined),
  }),
}));

describe('M1, M2 y M3 — UI y estado del plan financiero', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('M1: setupForm.startMonth usa mes local (monthKeyOf) y no UTC toISOString en horas nocturnas', () => {
    // Simula 31 mayo local cuando en UTC ya es 1 junio
    vi.spyOn(Date.prototype, 'toISOString').mockReturnValue('2026-06-01T02:30:00.000Z');
    vi.spyOn(Date.prototype, 'getFullYear').mockReturnValue(2026);
    vi.spyOn(Date.prototype, 'getMonth').mockReturnValue(4); // Mayo (0-indexed)

    const { result } = renderHook(() => useFinancialPlanViewState());

    expect(result.current.setupForm.startMonth).toBe('2026-05');
  });

  it('M2 y M3: muestra copia honesta cuando el pago esperado ya pasó y banner de aviso en mes ajustado (isTightMonth)', () => {
    const tightOverduePlan = buildMonthlySalaryPlan({
      transactions: [],
      declaredIncome: 1_000_000,
      payday: 10,
      recurringPayments: [
        {
          id: 'rp-rent',
          name: 'Arriendo',
          amount: 1_100_000,
          category: 'Vivienda',
          accountId: 'acc-1',
          dueDay: 1,
          frequency: 'monthly',
          isActive: true,
          createdAt: new Date('2026-01-01'),
        },
      ],
      referenceDate: new Date('2026-06-18T12:00:00'),
    });

    expect(tightOverduePlan.isTightMonth).toBe(true);

    render(
      <SalarySpendingPlanCard
        salaryPlan={tightOverduePlan}
        autoSyncBudgets={false}
        syncDiff={computeBudgetSyncDiff(tightOverduePlan.categoryAllocations, [])}
        isSyncing={false}
        isSavingAutoSync={false}
        onToggleAutoSync={vi.fn()}
        onSyncNow={vi.fn()}
        displayAmount={n => `$${n}`}
      />,
    );

    expect(screen.queryByText(/muy pronto/i)).toBeNull();
    expect(screen.getByText(/pendiente de registro/i)).toBeInTheDocument();
    expect(screen.getByText(/mes ajustado/i)).toBeInTheDocument();
  });
});
