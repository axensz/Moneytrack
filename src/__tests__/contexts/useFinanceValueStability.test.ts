import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useFinanceValue } from '../../contexts/finance/useFinanceValue';
import type { Budget } from '../../types/finance';

const state = {
  retryLoad: vi.fn(),
  loadMoreTransactions: vi.fn(),
  budgets: [] as Budget[],
  addBudget: vi.fn(),
  updateBudget: vi.fn(),
  deleteBudget: vi.fn(),
  addTransaction: vi.fn(),
  updateTransaction: vi.fn(),
  deleteTransaction: vi.fn(),
  restoreTransaction: vi.fn(),
  addCreditPaymentAtomic: vi.fn(),
  addRecurringTransactionAtomic: vi.fn(),
  linkRecurringTransactionAtomic: vi.fn(),
  restoreDebtPayment: vi.fn(),
  addAccount: vi.fn(),
  updateAccount: vi.fn(),
  deleteAccount: vi.fn(),
  archiveAccount: vi.fn(),
  unarchiveAccount: vi.fn(),
  mergeCreditCards: vi.fn(),
  setDefaultAccount: vi.fn(),
  getAccountBalance: vi.fn(() => 0),
  getCreditUsed: vi.fn(() => 0),
  getTransactionCountForAccount: vi.fn(() => 0),
};

const emptyArr: never[] = [];
const emptyStats = {};

vi.mock('../../contexts/FirestoreContext', () => ({
  useFirestoreData: () => ({
    transactionsServerSettled: true,
    transactionsHeadExhaustive: true,
    retryGeneration: 0,
    recurringPayments: emptyArr,
    debts: emptyArr,
    budgets: state.budgets,
    savingsGoals: emptyArr,
    notificationSourcesHydrated: true,
    transactionsUnresolvedReason: null,
    transactionsRetrying: false,
    hasMoreTransactions: false,
    loadingMoreTransactions: false,
    loadMoreTransactions: state.loadMoreTransactions,
    error: null,
    retryLoad: state.retryLoad,
    budgetsHydrated: true,
    recurringHydrated: true,
  }),
}));

vi.mock('../../hooks/useTransactions', () => ({
  useTransactions: () => ({
    transactions: emptyArr,
    loading: false,
    addTransaction: state.addTransaction,
    updateTransaction: state.updateTransaction,
    deleteTransaction: state.deleteTransaction,
    restoreTransaction: state.restoreTransaction,
    addCreditPaymentAtomic: state.addCreditPaymentAtomic,
    addRecurringTransactionAtomic: state.addRecurringTransactionAtomic,
    linkRecurringTransactionAtomic: state.linkRecurringTransactionAtomic,
  }),
}));

vi.mock('../../hooks/useBalanceTransactions', () => ({
  useBalanceTransactions: () => ({
    transactions: emptyArr,
    ready: true,
    currentServerSettled: true,
    error: null,
  }),
}));

vi.mock('../../hooks/useAccounts', () => ({
  useAccounts: () => ({
    accounts: emptyArr,
    defaultAccount: null,
    totalBalance: 0,
    loading: false,
    addAccount: state.addAccount,
    updateAccount: state.updateAccount,
    deleteAccount: state.deleteAccount,
    archiveAccount: state.archiveAccount,
    unarchiveAccount: state.unarchiveAccount,
    mergeCreditCards: state.mergeCreditCards,
    setDefaultAccount: state.setDefaultAccount,
    getAccountBalance: state.getAccountBalance,
    getCreditUsed: state.getCreditUsed,
    getTransactionCountForAccount: state.getTransactionCountForAccount,
  }),
}));

vi.mock('../../hooks/firestore/useCreditMigration', () => ({
  useCreditMigration: () => undefined,
}));

const recurringMocks = {
  addRecurringPayment: vi.fn(),
  updateRecurringPayment: vi.fn(),
  deleteRecurringPayment: vi.fn(),
  isPaidForMonth: vi.fn(),
  getNextDueDate: vi.fn(),
  getDaysUntilDue: vi.fn(),
  getDaysOverdue: vi.fn(),
  isOverdue: vi.fn(),
  getPaymentHistory: vi.fn(),
};
vi.mock('../../hooks/useRecurringPayments', () => ({
  useRecurringPayments: () => ({
    recurringPayments: emptyArr,
    ...recurringMocks,
    stats: emptyStats,
    hydrated: true,
  }),
}));

const catMocks = { addCategory: vi.fn(), deleteCategory: vi.fn() };
vi.mock('../../hooks/useCategories', () => ({
  useCategories: () => ({ categories: emptyArr, ...catMocks }),
}));

const benMocks = { addBeneficiary: vi.fn(), deleteBeneficiary: vi.fn() };
vi.mock('../../hooks/useBeneficiaries', () => ({
  useBeneficiaries: () => ({ beneficiaries: emptyArr, ...benMocks }),
}));

const debtMocks = {
  addDebt: vi.fn(),
  updateDebt: vi.fn(),
  deleteDebt: vi.fn(),
  reassignDebtAccount: vi.fn(),
  registerDebtPayment: vi.fn(),
  linkDebtPayment: vi.fn(),
  payDebtCycle: vi.fn(),
  modifyDebtBalance: vi.fn(),
  forgiveDebt: vi.fn(),
  getDebtTransactions: vi.fn(),
};
vi.mock('../../hooks/useDebts', () => ({
  useDebts: () => ({
    debts: emptyArr,
    ...debtMocks,
    restoreDebtPayment: state.restoreDebtPayment,
    stats: emptyStats,
  }),
}));

vi.mock('../../hooks/useBudgets', () => ({
  useBudgets: () => ({
    budgets: state.budgets,
    hydrated: true,
    addBudget: state.addBudget,
    updateBudget: state.updateBudget,
    deleteBudget: state.deleteBudget,
    budgetStatuses: emptyArr,
    stats: emptyStats,
  }),
}));

const goalMocks = {
  addGoal: vi.fn(),
  updateGoal: vi.fn(),
  deleteGoal: vi.fn(),
  addSavings: vi.fn(),
};
vi.mock('../../hooks/useSavingsGoals', () => ({
  useSavingsGoals: () => ({
    goals: emptyArr,
    ...goalMocks,
    goalStatuses: emptyArr,
    stats: emptyStats,
  }),
}));

describe('H2 — useFinanceValue estabilidad referencial y dependencias completas', () => {
  it('mantiene idéntico el objeto FinanceContextValue y restoreTransaction en re-renders sin cambios reales', () => {
    const { result, rerender } = renderHook(() => useFinanceValue('user-1'));
    const firstSnapshot = result.current;

    rerender();

    expect(result.current.restoreTransaction).toBe(firstSnapshot.restoreTransaction);
    expect(result.current).toBe(firstSnapshot);
  });

  it('refleja inmediatamente nuevos callbacks de dominio sin stale closures', () => {
    const { result, rerender } = renderHook(() => useFinanceValue('user-1'));
    const firstAddAccount = result.current.addAccount;
    const firstAddBudget = result.current.addBudget;

    const nextAddAccount = vi.fn();
    const nextAddBudget = vi.fn();
    state.addAccount = nextAddAccount;
    state.addBudget = nextAddBudget;

    rerender();

    expect(result.current.addAccount).toBe(nextAddAccount);
    expect(result.current.addAccount).not.toBe(firstAddAccount);
    expect(result.current.addBudget).toBe(nextAddBudget);
    expect(result.current.addBudget).not.toBe(firstAddBudget);
  });
});
