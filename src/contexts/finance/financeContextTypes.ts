import type { AccountUpdateOptions, MergeCreditCardsParams } from '../../hooks/useAccounts';
import type { BudgetStatus } from '../../hooks/useBudgets';
import type { GoalStatus } from '../../hooks/useSavingsGoals';
import type {
  Account,
  Budget,
  Categories,
  Debt,
  RecurringPayment,
  SavingsGoal,
  Transaction,
} from '../../types/finance';

export interface RecurringStats {
  total: number;
  active: number;
  paidThisMonth: number;
  pendingThisMonth: number;
  totalMonthlyAmount: number;
  totalYearlyAmount: number;
  upcomingPayments: RecurringPayment[];
  overduePayments: RecurringPayment[];
}

export interface FinanceContextValue {
  // Datos
  transactions: Transaction[];
  balanceTransactions: Transaction[];
  balancesReady: boolean;
  notificationSourcesHydrated: boolean;
  balanceTransactionsServerSettled: boolean;
  transactionsServerSettled: boolean;
  transactionsHeadExhaustive: boolean;
  transactionsUnresolvedReason: 'cache' | 'pending-writes' | 'error' | null;
  transactionsRetrying: boolean;
  accounts: Account[];
  categories: Categories;
  transactionBeneficiaries: string[];
  recurringPayments: RecurringPayment[];
  defaultAccount: Account | null;
  totalBalance: number;

  // Loading
  transactionsLoading: boolean;
  accountsLoading: boolean;

  // Pagination
  hasMoreTransactions: boolean;
  loadingMoreTransactions: boolean;
  loadMoreTransactions: () => Promise<void>;

  // Error
  firestoreError: Error | null;
  retryLoad: () => void;

  // Transaction CRUD
  addTransaction: (tx: Omit<Transaction, 'id' | 'createdAt'>) => Promise<void>;
  addCreditPaymentAtomic: (
    creditTx: Omit<Transaction, 'id' | 'createdAt'>,
    sourceTx: Omit<Transaction, 'id' | 'createdAt'>,
  ) => Promise<void>;
  addRecurringTransactionAtomic: (tx: Omit<Transaction, 'id' | 'createdAt'>) => Promise<void>;
  linkRecurringTransactionAtomic: (
    transactionId: string,
    recurringPaymentId: string,
    recurringCycle: string,
  ) => Promise<void>;
  restoreTransaction: (tx: Transaction) => Promise<void>;
  deleteTransaction: (id: string) => Promise<Transaction | null>;
  updateTransaction: (id: string, updates: Partial<Transaction>) => Promise<void>;

  // Account CRUD
  addAccount: (account: Omit<Account, 'id'>) => Promise<void>;
  updateAccount: (
    id: string,
    updates: Partial<Account>,
    options?: AccountUpdateOptions,
  ) => Promise<void>;
  deleteAccount: (
    id: string,
    options?: { preserveTransactions?: boolean; allowDefaultDelete?: boolean },
  ) => Promise<void>;
  archiveAccount: (id: string) => Promise<void>;
  unarchiveAccount: (id: string) => Promise<void>;
  mergeCreditCards: (params: MergeCreditCardsParams) => Promise<void>;
  setDefaultAccount: (id: string) => Promise<void>;
  getAccountBalance: (id: string) => number;
  getCreditUsed: (id: string) => number;
  getTransactionCountForAccount: (id: string) => number;

  // Category & Beneficiary CRUD
  addCategory: (type: 'expense' | 'income', name: string) => Promise<void>;
  deleteCategory: (type: 'expense' | 'income', name: string) => Promise<void>;
  addTransactionBeneficiary: (name: string) => Promise<void>;
  deleteTransactionBeneficiary: (name: string) => Promise<void>;

  // Recurring CRUD + Utils
  addRecurringPayment: (payment: Omit<RecurringPayment, 'id' | 'createdAt'>) => Promise<void>;
  updateRecurringPayment: (id: string, updates: Partial<RecurringPayment>) => Promise<void>;
  deleteRecurringPayment: (id: string) => Promise<void>;
  isPaidForMonth: (paymentId: string, month?: Date) => boolean;
  getNextDueDate: (payment: RecurringPayment) => Date;
  getDaysUntilDue: (payment: RecurringPayment) => number;
  getDaysOverdue: (payment: RecurringPayment) => number;
  isOverdue: (payment: RecurringPayment) => boolean;
  getPaymentHistory: (paymentId: string, limit?: number) => Transaction[];
  recurringStats: RecurringStats;
  recurringHydrated: boolean;

  // Debts CRUD
  debts: Debt[];
  addDebt: (debt: Omit<Debt, 'id' | 'createdAt'>, existingTransactionId?: string) => Promise<void>;
  updateDebt: (id: string, updates: Partial<Debt>) => Promise<void>;
  deleteDebt: (id: string) => Promise<void>;
  reassignDebtAccount: (debtId: string, nextAccountId?: string) => Promise<void>;
  registerDebtPayment: (debtId: string, amount: number, paymentAccountId?: string) => Promise<void>;
  linkDebtPayment: (debtId: string, transactionId: string, recurringCycle?: string) => Promise<void>;
  payDebtCycle: (debtId: string, recurringCycle: string, paymentAccountId?: string) => Promise<void>;
  modifyDebtBalance: (debtId: string, amount: number, operation: 'add' | 'subtract') => Promise<void>;
  forgiveDebt: (debtId: string, reason: 'unpaid' | 'gift' | 'other') => Promise<void>;
  getDebtTransactions: (debtId: string) => Transaction[];
  debtStats: {
    totalLent: number;
    totalBorrowed: number;
    activeLentCount: number;
    activeBorrowedCount: number;
    settledCount: number;
    totalCount: number;
  };

  // Budgets CRUD
  budgets: Budget[];
  budgetsHydrated: boolean;
  addBudget: (budget: Omit<Budget, 'id' | 'createdAt'>) => Promise<void>;
  updateBudget: (id: string, updates: Partial<Budget>) => Promise<void>;
  deleteBudget: (id: string) => Promise<void>;
  budgetStatuses: BudgetStatus[];
  budgetStats: {
    active: number;
    exceeded: number;
    warning: number;
    totalBudgeted: number;
    totalSpent: number;
  };

  // Savings Goals CRUD
  savingsGoals: SavingsGoal[];
  addGoal: (goal: Omit<SavingsGoal, 'id' | 'createdAt'>) => Promise<void>;
  updateGoal: (id: string, updates: Partial<SavingsGoal>) => Promise<void>;
  deleteGoal: (id: string) => Promise<void>;
  addSavings: (goalId: string, amount: number) => Promise<void>;
  goalStatuses: GoalStatus[];
  goalStats: {
    activeCount: number;
    completedCount: number;
    totalTarget: number;
    totalSaved: number;
    overallPercentage: number;
  };

  // Utilidades
  formatCurrency: (amount: number) => string;
}
