/**
 * Hook para operaciones CRUD de transacciones.
 * Fachada retrocompatible que delega cada mutación atómica a
 * `src/hooks/firestore/transactions/*`.
 */

import { useCallback } from 'react';
import type { Account, Transaction } from '../../types/finance';
import { DEFAULT_RECURRING_TIME_ZONE } from '../../utils/recurringPayments';
import { executeAddCreditPaymentAtomic } from './transactions/creditPaymentWrites';
import { executeAddTransaction } from './transactions/createTransactionWrite';
import { executeDeleteTransaction } from './transactions/deleteTransactionWrite';
import { executeLinkRecurringTransactionAtomic } from './transactions/recurringLinkWrite';
import { executeAddRecurringTransactionAtomic } from './transactions/recurringPostWrite';
import { executeRestoreTransaction } from './transactions/restoreTransactionWrite';
import { executeUpdateTransaction } from './transactions/updateTransactionWrite';

type NewTransaction = Omit<Transaction, 'id' | 'createdAt'>;

interface UseTransactionsCRUDReturn {
  addTransaction: (transaction: NewTransaction) => Promise<void>;
  addCreditPaymentAtomic: (creditTx: NewTransaction, sourceTx: NewTransaction) => Promise<void>;
  addRecurringTransactionAtomic: (transaction: NewTransaction) => Promise<void>;
  linkRecurringTransactionAtomic: (
    transactionId: string,
    recurringPaymentId: string,
    recurringCycle: string
  ) => Promise<void>;
  restoreTransaction: (transaction: Transaction) => Promise<void>;
  deleteTransaction: (id: string) => Promise<Transaction | null>;
  updateTransaction: (id: string, updates: Partial<Transaction>) => Promise<void>;
}

/**
 * Hook para CRUD de transacciones.
 */
export function useTransactionsCRUD(
  userId: string | null,
  _accounts: Account[] = [],
  timeZone: string = DEFAULT_RECURRING_TIME_ZONE,
): UseTransactionsCRUDReturn {
  // Conserva la firma pública; la autoridad financiera siempre se recarga del servidor.
  void _accounts;

  const addCreditPaymentAtomic = useCallback(async (
    creditTx: NewTransaction,
    sourceTx: NewTransaction
  ): Promise<void> => {
    if (userId) await executeAddCreditPaymentAtomic(userId, creditTx, sourceTx);
  }, [userId]);

  const addTransaction = useCallback(async (transaction: NewTransaction): Promise<void> => {
    if (userId) await executeAddTransaction(userId, transaction);
  }, [userId]);

  const addRecurringTransactionAtomic = useCallback(async (
    transaction: NewTransaction
  ): Promise<void> => {
    if (userId) await executeAddRecurringTransactionAtomic({ userId, transaction, timeZone });
  }, [userId, timeZone]);

  const linkRecurringTransactionAtomic = useCallback(async (
    transactionId: string,
    recurringPaymentId: string,
    recurringCycle: string
  ): Promise<void> => {
    if (!userId) return;
    await executeLinkRecurringTransactionAtomic({
      userId, transactionId, recurringPaymentId, recurringCycle, timeZone,
    });
  }, [userId, timeZone]);

  const restoreTransaction = useCallback(async (transaction: Transaction): Promise<void> => {
    if (userId) await executeRestoreTransaction(userId, transaction);
  }, [userId]);

  const deleteTransaction = useCallback(async (id: string): Promise<Transaction | null> => {
    return userId ? executeDeleteTransaction(userId, id) : null;
  }, [userId]);

  const updateTransaction = useCallback(async (
    id: string,
    updates: Partial<Transaction>
  ): Promise<void> => {
    if (userId) await executeUpdateTransaction(userId, id, updates);
  }, [userId]);

  return {
    addTransaction,
    addCreditPaymentAtomic,
    addRecurringTransactionAtomic,
    linkRecurringTransactionAtomic,
    restoreTransaction,
    deleteTransaction,
    updateTransaction,
  };
}
