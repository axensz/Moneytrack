import type {
  Account,
  Budget,
  Categories,
  Debt,
  RecurringPayment,
  SavingsGoal,
  Transaction,
} from '../../types/finance';

export type ChatAction =
  | {
      type: 'add_transaction';
      data: {
        txType: 'income' | 'expense';
        amount: number;
        category: string;
        description: string;
        accountId: string;
        accountName: string;
        paid: boolean;
        date?: string; // ISO string, defaults to today
      };
    }
  | {
      type: 'add_transfer';
      data: {
        fromAccountId: string;
        fromAccountName: string;
        toAccountId: string;
        toAccountName: string;
        amount: number;
        description: string;
        date?: string;
      };
    }
  | {
      type: 'upsert_budget';
      data: {
        category: string;
        amount: number;
      };
    }
  | {
      type: 'add_recurring_payment';
      data: {
        name: string;
        amount: number;
        category: string;
        dueDay: number;
        frequency: 'monthly' | 'yearly';
        accountId?: string;
        accountName?: string;
      };
    }
  | {
      type: 'update_category';
      data: {
        transactionId: string;
        oldCategory: string;
        newCategory: string;
        description: string;
      };
    }
  | {
      type: 'bulk_update_category';
      data: {
        updates: Array<{
          transactionId: string;
          oldCategory: string;
          newCategory: string;
          description: string;
        }>;
      };
    }
  | {
      type: 'add_category';
      data: {
        categoryType: 'expense' | 'income';
        name: string;
      };
    };

export interface TokenUsage {
  promptTokens: number;
  responseTokens: number;
  totalTokens: number;
  thinkingTokens?: number;
}

export interface ChatMessage {
  role: 'user' | 'model';
  content: string;
  action?: ChatAction;
  actionExecuted?: boolean;
  tokenUsage?: TokenUsage;
}

export interface FinancialContextOptions {
  includeRecentTransactions?: boolean;
  budgets?: Budget[];
  recurringPayments?: RecurringPayment[];
  debts?: Debt[];
  savingsGoals?: SavingsGoal[];
}

export interface ChatFinancialData {
  transactions: Transaction[];
  accounts: Account[];
  categories: Categories;
  budgets?: Budget[];
  recurringPayments?: RecurringPayment[];
  debts?: Debt[];
  savingsGoals?: SavingsGoal[];
}
