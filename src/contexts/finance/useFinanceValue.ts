import { useCallback, useMemo } from 'react';
import { LOAN_PAYMENT_CATEGORY } from '../../config/constants';
import { useCreditMigration } from '../../hooks/firestore/useCreditMigration';
import { useAccounts } from '../../hooks/useAccounts';
import { useBalanceTransactions } from '../../hooks/useBalanceTransactions';
import { useBeneficiaries } from '../../hooks/useBeneficiaries';
import { useBudgets } from '../../hooks/useBudgets';
import { useCategories } from '../../hooks/useCategories';
import { useDebts } from '../../hooks/useDebts';
import { useRecurringPayments } from '../../hooks/useRecurringPayments';
import { useSavingsGoals } from '../../hooks/useSavingsGoals';
import { useTransactions } from '../../hooks/useTransactions';
import type { Transaction } from '../../types/finance';
import { executeDebtAwareTransactionDelete } from '../../utils/debtAwareTransactionDelete';
import { formatCurrency } from '../../utils/formatters';
import { useFirestoreData } from '../FirestoreContext';
import type { FinanceContextValue } from './financeContextTypes';

function useCoreFinanceDomains(userId: string | null) {
  const firestoreData = useFirestoreData();
  const txDomain = useTransactions(userId);
  const balanceDomain = useBalanceTransactions(
    userId,
    txDomain.transactions,
    firestoreData.transactionsServerSettled,
    firestoreData.transactionsHeadExhaustive,
    firestoreData.retryGeneration,
  );
  const accountDomain = useAccounts(
    userId,
    balanceDomain.transactions,
    txDomain.deleteTransaction,
    balanceDomain.ready,
  );
  useCreditMigration(userId, accountDomain.accounts);

  const recurringDomain = useRecurringPayments(
    userId,
    balanceDomain.transactions,
    userId ? firestoreData.recurringPayments : undefined,
  );

  const fullLedgerTransactions = balanceDomain.transactions.length >= txDomain.transactions.length
    ? balanceDomain.transactions
    : txDomain.transactions;
  const categoryDomain = useCategories(fullLedgerTransactions, userId);
  const beneficiaryDomain = useBeneficiaries(fullLedgerTransactions, userId);

  return {
    firestoreData,
    txDomain,
    balanceDomain,
    accountDomain,
    recurringDomain,
    categoryDomain,
    beneficiaryDomain,
    fullLedgerTransactions,
  };
}

function usePlanningAndDebtDomains(
  userId: string | null,
  core: ReturnType<typeof useCoreFinanceDomains>,
) {
  const { firestoreData, txDomain, accountDomain, fullLedgerTransactions } = core;

  const debtDomain = useDebts(
    userId,
    fullLedgerTransactions,
    userId ? firestoreData.debts : undefined,
    {
      addTransaction: txDomain.addTransaction,
      restoreTransaction: txDomain.restoreTransaction,
      deleteTransaction: txDomain.deleteTransaction,
      updateTransaction: txDomain.updateTransaction,
      accounts: accountDomain.accounts,
    },
  );

  const deleteTransactionWithDebtSync = useCallback(
    (id: string) => executeDebtAwareTransactionDelete(id, {
      userId,
      transactions: fullLedgerTransactions,
      debts: debtDomain.debts,
      deleteTransaction: txDomain.deleteTransaction,
      deleteDebt: debtDomain.deleteDebt,
      updateDebt: debtDomain.updateDebt,
    }),
    [
      fullLedgerTransactions,
      debtDomain.debts,
      userId,
      txDomain.deleteTransaction,
      debtDomain.deleteDebt,
      debtDomain.updateDebt,
    ],
  );

  const { restoreDebtPayment } = debtDomain;
  const { restoreTransaction } = txDomain;
  const restoreTransactionWithDebtSync = useCallback(
    async (transaction: Transaction) => {
      if (transaction.debtId && transaction.category === LOAN_PAYMENT_CATEGORY) {
        await restoreDebtPayment(transaction);
        return;
      }
      await restoreTransaction(transaction);
    },
    [restoreDebtPayment, restoreTransaction],
  );

  const budgetDomain = useBudgets(
    userId,
    fullLedgerTransactions,
    userId ? firestoreData.budgets : undefined,
  );
  const savingsDomain = useSavingsGoals(
    userId,
    userId ? firestoreData.savingsGoals : undefined,
  );

  return {
    debtDomain,
    budgetDomain,
    savingsDomain,
    deleteTransactionWithDebtSync,
    restoreTransactionWithDebtSync,
  };
}

function useStatusAndTransactionFields(
  core: ReturnType<typeof useCoreFinanceDomains>,
  planning: ReturnType<typeof usePlanningAndDebtDomains>,
) {
  const { firestoreData, txDomain, balanceDomain } = core;
  const { deleteTransactionWithDebtSync, restoreTransactionWithDebtSync } = planning;
  const notificationSourcesHydrated = firestoreData.notificationSourcesHydrated && balanceDomain.ready;
  const firestoreError = firestoreData.error ?? balanceDomain.error;

  return useMemo(() => ({
    transactions: txDomain.transactions,
    balanceTransactions: balanceDomain.transactions,
    balancesReady: balanceDomain.ready,
    notificationSourcesHydrated,
    balanceTransactionsServerSettled: balanceDomain.currentServerSettled,
    transactionsServerSettled: firestoreData.transactionsServerSettled,
    transactionsHeadExhaustive: firestoreData.transactionsHeadExhaustive,
    transactionsUnresolvedReason: firestoreData.transactionsUnresolvedReason,
    transactionsRetrying: firestoreData.transactionsRetrying,
    transactionsLoading: txDomain.loading,
    hasMoreTransactions: firestoreData.hasMoreTransactions,
    loadingMoreTransactions: firestoreData.loadingMoreTransactions,
    loadMoreTransactions: firestoreData.loadMoreTransactions,
    firestoreError,
    retryLoad: firestoreData.retryLoad,
    addTransaction: txDomain.addTransaction,
    addCreditPaymentAtomic: txDomain.addCreditPaymentAtomic,
    addRecurringTransactionAtomic: txDomain.addRecurringTransactionAtomic,
    linkRecurringTransactionAtomic: txDomain.linkRecurringTransactionAtomic,
    restoreTransaction: restoreTransactionWithDebtSync,
    deleteTransaction: deleteTransactionWithDebtSync,
    updateTransaction: txDomain.updateTransaction,
  }), [
    txDomain.transactions, txDomain.loading, txDomain.addTransaction,
    txDomain.addCreditPaymentAtomic, txDomain.addRecurringTransactionAtomic,
    txDomain.linkRecurringTransactionAtomic, txDomain.updateTransaction,
    balanceDomain.transactions, balanceDomain.ready, balanceDomain.currentServerSettled,
    notificationSourcesHydrated, firestoreError,
    firestoreData.transactionsServerSettled, firestoreData.transactionsHeadExhaustive,
    firestoreData.transactionsUnresolvedReason, firestoreData.transactionsRetrying,
    firestoreData.hasMoreTransactions, firestoreData.loadingMoreTransactions,
    firestoreData.loadMoreTransactions, firestoreData.retryLoad,
    restoreTransactionWithDebtSync, deleteTransactionWithDebtSync,
  ]);
}

function useAccountAndCatalogFields(core: ReturnType<typeof useCoreFinanceDomains>) {
  const { accountDomain, categoryDomain, beneficiaryDomain } = core;
  const defaultAccount = accountDomain.defaultAccount || null;

  return useMemo(() => ({
    accounts: accountDomain.accounts,
    categories: categoryDomain.categories,
    transactionBeneficiaries: beneficiaryDomain.beneficiaries,
    defaultAccount,
    totalBalance: accountDomain.totalBalance,
    accountsLoading: accountDomain.loading,
    addAccount: accountDomain.addAccount,
    updateAccount: accountDomain.updateAccount,
    deleteAccount: accountDomain.deleteAccount,
    archiveAccount: accountDomain.archiveAccount,
    unarchiveAccount: accountDomain.unarchiveAccount,
    mergeCreditCards: accountDomain.mergeCreditCards,
    setDefaultAccount: accountDomain.setDefaultAccount,
    getAccountBalance: accountDomain.getAccountBalance,
    getCreditUsed: accountDomain.getCreditUsed,
    getTransactionCountForAccount: accountDomain.getTransactionCountForAccount,
    addCategory: categoryDomain.addCategory,
    deleteCategory: categoryDomain.deleteCategory,
    addTransactionBeneficiary: beneficiaryDomain.addBeneficiary,
    deleteTransactionBeneficiary: beneficiaryDomain.deleteBeneficiary,
  }), [
    accountDomain.accounts, defaultAccount, accountDomain.totalBalance, accountDomain.loading,
    accountDomain.addAccount, accountDomain.updateAccount, accountDomain.deleteAccount,
    accountDomain.archiveAccount, accountDomain.unarchiveAccount, accountDomain.mergeCreditCards,
    accountDomain.setDefaultAccount, accountDomain.getAccountBalance, accountDomain.getCreditUsed,
    accountDomain.getTransactionCountForAccount,
    categoryDomain.categories, categoryDomain.addCategory, categoryDomain.deleteCategory,
    beneficiaryDomain.beneficiaries, beneficiaryDomain.addBeneficiary, beneficiaryDomain.deleteBeneficiary,
  ]);
}

function useRecurringAndDebtFields(
  userId: string | null,
  core: ReturnType<typeof useCoreFinanceDomains>,
  planning: ReturnType<typeof usePlanningAndDebtDomains>,
) {
  const { firestoreData, recurringDomain } = core;
  const { debtDomain } = planning;
  const recurringHydrated = userId ? firestoreData.recurringHydrated : recurringDomain.hydrated;

  return useMemo(() => ({
    recurringPayments: recurringDomain.recurringPayments,
    addRecurringPayment: recurringDomain.addRecurringPayment,
    updateRecurringPayment: recurringDomain.updateRecurringPayment,
    deleteRecurringPayment: recurringDomain.deleteRecurringPayment,
    isPaidForMonth: recurringDomain.isPaidForMonth,
    getNextDueDate: recurringDomain.getNextDueDate,
    getDaysUntilDue: recurringDomain.getDaysUntilDue,
    getDaysOverdue: recurringDomain.getDaysOverdue,
    isOverdue: recurringDomain.isOverdue,
    getPaymentHistory: recurringDomain.getPaymentHistory,
    recurringStats: recurringDomain.stats,
    recurringHydrated,
    debts: debtDomain.debts,
    addDebt: debtDomain.addDebt,
    updateDebt: debtDomain.updateDebt,
    deleteDebt: debtDomain.deleteDebt,
    reassignDebtAccount: debtDomain.reassignDebtAccount,
    registerDebtPayment: debtDomain.registerDebtPayment,
    linkDebtPayment: debtDomain.linkDebtPayment,
    payDebtCycle: debtDomain.payDebtCycle,
    modifyDebtBalance: debtDomain.modifyDebtBalance,
    forgiveDebt: debtDomain.forgiveDebt,
    getDebtTransactions: debtDomain.getDebtTransactions,
    debtStats: debtDomain.stats,
  }), [
    recurringDomain.recurringPayments, recurringDomain.addRecurringPayment,
    recurringDomain.updateRecurringPayment, recurringDomain.deleteRecurringPayment,
    recurringDomain.isPaidForMonth, recurringDomain.getNextDueDate,
    recurringDomain.getDaysUntilDue, recurringDomain.getDaysOverdue,
    recurringDomain.isOverdue, recurringDomain.getPaymentHistory,
    recurringDomain.stats, recurringHydrated,
    debtDomain.debts, debtDomain.addDebt, debtDomain.updateDebt, debtDomain.deleteDebt,
    debtDomain.reassignDebtAccount, debtDomain.registerDebtPayment, debtDomain.linkDebtPayment,
    debtDomain.payDebtCycle, debtDomain.modifyDebtBalance, debtDomain.forgiveDebt,
    debtDomain.getDebtTransactions, debtDomain.stats,
  ]);
}

function useBudgetAndGoalFields(
  userId: string | null,
  core: ReturnType<typeof useCoreFinanceDomains>,
  planning: ReturnType<typeof usePlanningAndDebtDomains>,
) {
  const { firestoreData } = core;
  const { budgetDomain, savingsDomain } = planning;
  const budgetsHydrated = userId ? firestoreData.budgetsHydrated : budgetDomain.hydrated;

  return useMemo(() => ({
    budgets: budgetDomain.budgets,
    budgetsHydrated,
    addBudget: budgetDomain.addBudget,
    updateBudget: budgetDomain.updateBudget,
    deleteBudget: budgetDomain.deleteBudget,
    budgetStatuses: budgetDomain.budgetStatuses,
    budgetStats: budgetDomain.stats,
    savingsGoals: savingsDomain.goals,
    addGoal: savingsDomain.addGoal,
    updateGoal: savingsDomain.updateGoal,
    deleteGoal: savingsDomain.deleteGoal,
    addSavings: savingsDomain.addSavings,
    goalStatuses: savingsDomain.goalStatuses,
    goalStats: savingsDomain.stats,
    formatCurrency,
  }), [
    budgetDomain.budgets, budgetsHydrated, budgetDomain.addBudget,
    budgetDomain.updateBudget, budgetDomain.deleteBudget,
    budgetDomain.budgetStatuses, budgetDomain.stats,
    savingsDomain.goals, savingsDomain.addGoal, savingsDomain.updateGoal,
    savingsDomain.deleteGoal, savingsDomain.addSavings,
    savingsDomain.goalStatuses, savingsDomain.stats,
  ]);
}

export function useFinanceValue(userId: string | null): FinanceContextValue {
  const core = useCoreFinanceDomains(userId);
  const planning = usePlanningAndDebtDomains(userId, core);
  const statusAndTx = useStatusAndTransactionFields(core, planning);
  const accountAndCatalog = useAccountAndCatalogFields(core);
  const recurringAndDebt = useRecurringAndDebtFields(userId, core, planning);
  const budgetAndGoal = useBudgetAndGoalFields(userId, core, planning);

  return useMemo(
    () => ({
      ...statusAndTx,
      ...accountAndCatalog,
      ...recurringAndDebt,
      ...budgetAndGoal,
    }),
    [statusAndTx, accountAndCatalog, recurringAndDebt, budgetAndGoal],
  );
}
