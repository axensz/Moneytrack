/**
 * Hook para gestión de préstamos/deudas.
 * Soporta Firebase (usuario autenticado) y localStorage (modo invitado).
 * Fachada retrocompatible que delega cada mutación atómica a `src/hooks/debts/*`.
 */

import { useState, useEffect, useMemo, useCallback } from 'react';
import { collection, onSnapshot, orderBy, query } from 'firebase/firestore';
import { db } from '../lib/firebaseDb';
import type { Account, Debt, Transaction } from '../types/finance';
import { logger } from '../utils/logger';
import { useGuestLedger } from './useGuestLedger';
import { executeModifyDebtBalance } from './debts/debtBalanceOps';
import { executeAddDebt } from './debts/debtCreateOps';
import { useDebtInterestSync } from './debts/debtInterestSync';
import { executeLinkDebtPayment } from './debts/debtLinkPaymentOps';
import {
  executeDeleteDebt,
  executeReassignDebtAccount,
  executeUpdateDebt,
} from './debts/debtMaintenanceOps';
import { executePayDebtCycle } from './debts/debtPayCycleOps';
import {
  executeRegisterDebtPayment,
  executeRestoreDebtPayment,
} from './debts/debtPaymentOps';
import type { DebtTransactionOps, MutateGuestLedgerFn } from './debts/debtReceipts';

const toOptionalDate = (value: unknown): Date | undefined => (
  (value as { toDate?: () => Date } | undefined)?.toDate?.()
);

const mapDebtSnapshot = (
  docSnap: { id: string; data: () => Record<string, unknown> }
): Debt => {
  const data = docSnap.data();
  return {
    id: docSnap.id,
    ...data,
    createdAt: toOptionalDate(data.createdAt) ?? new Date(),
    settledAt: toOptionalDate(data.settledAt) ?? null,
    lentDate: toOptionalDate(data.lentDate),
    dueDate: toOptionalDate(data.dueDate),
    nextPaymentDate: toOptionalDate(data.nextPaymentDate),
    nextInterestDate: toOptionalDate(data.nextInterestDate),
  } as Debt;
};

function computeDebtStats(debts: Debt[]) {
  const activeDebts = debts.filter(d => !d.isSettled);
  const lent = activeDebts.filter(d => d.type === 'lent');
  const borrowed = activeDebts.filter(d => d.type === 'borrowed');

  return {
    totalLent: lent.reduce((sum, d) => sum + d.remainingAmount, 0),
    totalBorrowed: borrowed.reduce((sum, d) => sum + d.remainingAmount, 0),
    activeLentCount: lent.length,
    activeBorrowedCount: borrowed.length,
    settledCount: debts.filter(d => d.isSettled).length,
    totalCount: debts.length,
  };
}

function useFirestoreDebtsSubscription(userId: string | null, hasExternalDebts: boolean) {
  const [firestoreDebts, setFirestoreDebts] = useState<Debt[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (hasExternalDebts) {
      setLoading(false);
      return;
    }
    if (!userId) {
      setFirestoreDebts([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    const debtsQuery = query(
      collection(db, `users/${userId}/debts`),
      orderBy('createdAt', 'desc')
    );

    const unsubscribe = onSnapshot(
      debtsQuery,
      (snapshot) => {
        setFirestoreDebts(snapshot.docs.map(mapDebtSnapshot));
        setLoading(false);
      },
      (err) => {
        logger.error('Error en deudas', err);
        setLoading(false);
      }
    );
    return () => unsubscribe();
  }, [userId, hasExternalDebts]);

  return { firestoreDebts, loading };
}

interface DebtPaymentCallbacksInput {
  userId: string | null;
  debts: Debt[];
  operationAccounts: Account[];
  restoreTransaction?: (tx: Transaction) => Promise<void>;
  mutateGuestLedger: MutateGuestLedgerFn;
  refreshDebtInterest: (debtId: string) => Promise<void>;
}

function useDebtPaymentCallbacks({
  userId,
  debts,
  operationAccounts,
  restoreTransaction,
  mutateGuestLedger,
  refreshDebtInterest,
}: DebtPaymentCallbacksInput) {
  const registerDebtPayment = useCallback(
    async (debtId: string, amount: number, paymentAccountId?: string) => {
      if (!Number.isFinite(amount) || amount <= 0) return;
      await refreshDebtInterest(debtId);
      await executeRegisterDebtPayment({
        userId, debtId, amount, paymentAccountId, mutateGuestLedger,
      });
    },
    [userId, mutateGuestLedger, refreshDebtInterest]
  );

  const linkDebtPayment = useCallback(
    async (debtId: string, transactionId: string, recurringCycle?: string) => {
      if (!debtId || !transactionId) return;
      await refreshDebtInterest(debtId);
      await executeLinkDebtPayment({
        userId, debtId, transactionId, recurringCycle, mutateGuestLedger,
      });
    },
    [userId, mutateGuestLedger, refreshDebtInterest]
  );

  const payDebtCycle = useCallback(
    async (debtId: string, recurringCycle: string, paymentAccountId?: string) => {
      if (!debtId || !recurringCycle) return;
      await refreshDebtInterest(debtId);
      await executePayDebtCycle({
        userId, debtId, recurringCycle, paymentAccountId, mutateGuestLedger,
      });
    },
    [userId, mutateGuestLedger, refreshDebtInterest]
  );

  const restoreDebtPayment = useCallback(async (transaction: Transaction) => {
    await executeRestoreDebtPayment({
      userId, transaction, restoreTransaction, mutateGuestLedger,
    });
  }, [userId, restoreTransaction, mutateGuestLedger]);

  const modifyDebtBalance = useCallback(
    async (debtId: string, amount: number, operation: 'add' | 'subtract') => {
      await executeModifyDebtBalance({
        userId, debts, debtId, amount, operation, operationAccounts, mutateGuestLedger,
      });
    },
    [userId, debts, operationAccounts, mutateGuestLedger]
  );

  return {
    registerDebtPayment,
    linkDebtPayment,
    payDebtCycle,
    restoreDebtPayment,
    modifyDebtBalance,
  };
}

export function useDebts(
  userId: string | null,
  transactions: Transaction[],
  externalDebts?: Debt[],
  txOps: DebtTransactionOps = {}
) {
  const { restoreTransaction, accounts: operationAccounts = [] } = txOps;
  const { debts: localDebts, mutate: mutateGuestLedger } = useGuestLedger();
  const { firestoreDebts, loading } = useFirestoreDebtsSubscription(
    userId,
    externalDebts !== undefined
  );
  const debts = externalDebts ?? (userId ? firestoreDebts : localDebts);
  const { refreshDebtInterest } = useDebtInterestSync(debts, userId, mutateGuestLedger);

  const addDebt = useCallback(
    async (debt: Omit<Debt, 'id' | 'createdAt'>, existingTransactionId?: string) => {
      await executeAddDebt({ userId, debt, existingTransactionId, mutateGuestLedger });
    },
    [userId, mutateGuestLedger]
  );

  const updateDebt = useCallback(
    async (id: string, updates: Partial<Debt>) => {
      await executeUpdateDebt({ userId, id, updates, mutateGuestLedger });
    },
    [userId, mutateGuestLedger]
  );

  const deleteDebt = useCallback(async (id: string) => {
    await executeDeleteDebt({ userId, id, mutateGuestLedger });
  }, [userId, mutateGuestLedger]);

  const reassignDebtAccount = useCallback(async (debtId: string, nextAccountId?: string) => {
    await executeReassignDebtAccount({ userId, debtId, nextAccountId, mutateGuestLedger });
  }, [userId, mutateGuestLedger]);

  const paymentOps = useDebtPaymentCallbacks({
    userId, debts, operationAccounts, restoreTransaction, mutateGuestLedger, refreshDebtInterest,
  });

  // Condonar una deuda: marcarla saldada con motivo, SIN mover dinero.
  const forgiveDebt = useCallback(
    async (debtId: string, reason: NonNullable<Debt['forgivenReason']>) => {
      await updateDebt(debtId, {
        remainingAmount: 0,
        isSettled: true,
        settledAt: new Date(),
        forgivenReason: reason,
        expectedPaymentDay: undefined,
        nextPaymentDate: undefined,
        isRecurringPayment: undefined,
        recurringPaymentAmount: undefined,
        nextInterestDate: undefined,
      });
    },
    [updateDebt]
  );

  const getDebtTransactions = useCallback(
    (debtId: string): Transaction[] => transactions.filter(t => t.debtId === debtId),
    [transactions]
  );

  const stats = useMemo(() => computeDebtStats(debts), [debts]);

  return {
    debts,
    loading,
    addDebt,
    updateDebt,
    deleteDebt,
    reassignDebtAccount,
    ...paymentOps,
    forgiveDebt,
    getDebtTransactions,
    stats,
  };
}
