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

  const restoreTransactionWithDebtSync = useCallback(
    async (transaction: Transaction) => {
      if (transaction.debtId && transaction.category === LOAN_PAYMENT_CATEGORY) {
        await debtDomain.restoreDebtPayment(transaction);
        return;
      }
      await txDomain.restoreTransaction(transaction);
    },
    [debtDomain, txDomain],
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

function assembleCoreFields(
  core: ReturnType<typeof useCoreFinanceDomains>,
  planning: ReturnType<typeof usePlanningAndDebtDomains>,
) {
  const { firestoreData, txDomain, balanceDomain, accountDomain, categoryDomain, beneficiaryDomain } = core;
  return {
    transactions: txDomain.transactions,
    balanceTransactions: balanceDomain.transactions,
    balancesReady: balanceDomain.ready,
    notificationSourcesHydrated: firestoreData.notificationSourcesHydrated && balanceDomain.ready,
    balanceTransactionsServerSettled: balanceDomain.currentServerSettled,
    transactionsServerSettled: firestoreData.transactionsServerSettled,
    transactionsHeadExhaustive: firestoreData.transactionsHeadExhaustive,
    transactionsUnresolvedReason: firestoreData.transactionsUnresolvedReason,
    transactionsRetrying: firestoreData.transactionsRetrying,
    accounts: accountDomain.accounts,
    categories: categoryDomain.categories,
    transactionBeneficiaries: beneficiaryDomain.beneficiaries,
    defaultAccount: accountDomain.defaultAccount || null,
    totalBalance: accountDomain.totalBalance,
    transactionsLoading: txDomain.loading,
    accountsLoading: accountDomain.loading,
    hasMoreTransactions: firestoreData.hasMoreTransactions,
    loadingMoreTransactions: firestoreData.loadingMoreTransactions,
    loadMoreTransactions: firestoreData.loadMoreTransactions,
    firestoreError: firestoreData.error ?? balanceDomain.error,
    retryLoad: firestoreData.retryLoad,
    addTransaction: txDomain.addTransaction,
    addCreditPaymentAtomic: txDomain.addCreditPaymentAtomic,
    addRecurringTransactionAtomic: txDomain.addRecurringTransactionAtomic,
    linkRecurringTransactionAtomic: txDomain.linkRecurringTransactionAtomic,
    restoreTransaction: planning.restoreTransactionWithDebtSync,
    deleteTransaction: planning.deleteTransactionWithDebtSync,
    updateTransaction: txDomain.updateTransaction,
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
  };
}

function assemblePlanningFields(
  userId: string | null,
  core: ReturnType<typeof useCoreFinanceDomains>,
  planning: ReturnType<typeof usePlanningAndDebtDomains>,
) {
  const { firestoreData, recurringDomain } = core;
  const { debtDomain, budgetDomain, savingsDomain } = planning;
  return {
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
    recurringHydrated: userId ? firestoreData.recurringHydrated : recurringDomain.hydrated,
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
    budgets: budgetDomain.budgets,
    budgetsHydrated: userId ? firestoreData.budgetsHydrated : budgetDomain.hydrated,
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
  };
}

function assembleFinanceValue(
  userId: string | null,
  core: ReturnType<typeof useCoreFinanceDomains>,
  planning: ReturnType<typeof usePlanningAndDebtDomains>,
): FinanceContextValue {
  return {
    ...assembleCoreFields(core, planning),
    ...assemblePlanningFields(userId, core, planning),
  };
}

export function useFinanceValue(userId: string | null): FinanceContextValue {
  const core = useCoreFinanceDomains(userId);
  const planning = usePlanningAndDebtDomains(userId, core);

  return useMemo(
    () => assembleFinanceValue(userId, core, planning),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      userId,
      core.txDomain.transactions,
      core.balanceDomain.transactions,
      core.balanceDomain.ready,
      core.balanceDomain.currentServerSettled,
      core.balanceDomain.error,
      core.firestoreData.notificationSourcesHydrated,
      core.firestoreData.transactionsServerSettled,
      core.firestoreData.transactionsHeadExhaustive,
      core.firestoreData.transactionsUnresolvedReason,
      core.firestoreData.transactionsRetrying,
      core.firestoreData.hasMoreTransactions,
      core.firestoreData.loadingMoreTransactions,
      core.firestoreData.loadMoreTransactions,
      core.firestoreData.error,
      core.firestoreData.retryLoad,
      core.firestoreData.budgetsHydrated,
      core.firestoreData.recurringHydrated,
      core.accountDomain.accounts,
      core.accountDomain.defaultAccount,
      core.accountDomain.totalBalance,
      core.accountDomain.loading,
      core.txDomain.loading,
      core.categoryDomain.categories,
      core.beneficiaryDomain.beneficiaries,
      core.recurringDomain.recurringPayments,
      core.recurringDomain.stats,
      core.recurringDomain.hydrated,
      planning.debtDomain.debts,
      planning.debtDomain.stats,
      planning.budgetDomain.budgets,
      planning.budgetDomain.hydrated,
      planning.budgetDomain.budgetStatuses,
      planning.budgetDomain.stats,
      planning.savingsDomain.goals,
      planning.savingsDomain.goalStatuses,
      planning.savingsDomain.stats,
      planning.deleteTransactionWithDebtSync,
      planning.restoreTransactionWithDebtSync,
    ],
  );
}
