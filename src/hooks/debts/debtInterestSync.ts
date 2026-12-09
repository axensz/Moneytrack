import { useCallback, useEffect, useRef } from 'react';
import { doc, getDocFromServer } from 'firebase/firestore';
import { db } from '../../lib/firebaseDb';
import type { Debt } from '../../types/finance';
import { ensureDate } from '../../utils/dateUtils';
import { safeFirestoreOperation } from '../../utils/firestoreHelpers';
import { generateId } from '../../utils/formatters';
import { logger } from '../../utils/logger';
import { getMonthlyInterestAccrual } from '../../../functions/src/shared/debtMonthlyInterest';
import { createAccountOperationId } from '../firestore/accountOrchestration';
import { executeAuthenticatedLedgerMutation } from '../firestore/ledgerMutationOrchestration';
import type { MutateGuestLedgerFn } from './debtReceipts';

async function executeRefreshDebtInterest(input: {
  userId: string | null;
  debtId: string;
  mutateGuestLedger: MutateGuestLedgerFn;
}): Promise<void> {
  const { userId, debtId, mutateGuestLedger } = input;
  if (!userId) {
    await mutateGuestLedger(draft => {
      draft.debts = draft.debts.map(debt => (
        debt.id === debtId
          ? { ...debt, ...getMonthlyInterestAccrual(debt, new Date()) }
          : debt
      ));
    }, { operationId: `guest-loan-interest:${debtId}:${generateId()}` });
    return;
  }

  const operationId = createAccountOperationId('ledger-mutation');
  await safeFirestoreOperation(
    () => executeAuthenticatedLedgerMutation(userId, async ({ loadContext }) => {
      const debtRef = doc(db, `users/${userId}/debts`, debtId);
      const snapshot = await getDocFromServer(debtRef);
      const debt = snapshot.exists() ? (snapshot.data() as Debt) : null;
      const updates = debt ? getMonthlyInterestAccrual(debt, new Date()) : null;
      const context = await loadContext([]);
      return {
        intent: {
          kind: 'edit' as const,
          before: [],
          after: [],
          metadata: { operationId, mutationSource: 'debt' as const },
        },
        context,
        writeCount: updates ? 1 : 0,
        stage: batch => {
          if (updates) batch.update(debtRef, updates);
        },
        result: undefined,
      };
    }, { operationId }),
    'refreshDebtInterest',
    { maxRetries: 2, retryRecoverableErrors: true }
  );
}

const isDebtDueForInterestSync = (debt: Debt, now: Date): boolean => (
  Boolean(debt.id)
  && !debt.isSettled
  && debt.interestAccrual === 'monthly'
  && Boolean(debt.nextInterestDate)
  && ensureDate(debt.nextInterestDate!) <= now
);

export function useDebtInterestSync(
  debts: Debt[],
  userId: string | null,
  mutateGuestLedger: MutateGuestLedgerFn
) {
  const interestQueueRef = useRef<Promise<void>>(Promise.resolve());

  const refreshDebtInterest = useCallback((debtId: string): Promise<void> => {
    const targetDebt = debts.find(
      debt => debt.id === debtId && debt.interestAccrual === 'monthly' && !debt.isSettled
    );
    if (!targetDebt || !getMonthlyInterestAccrual(targetDebt, new Date())) {
      return Promise.resolve();
    }
    const task = interestQueueRef.current
      .catch(() => undefined)
      .then(() => executeRefreshDebtInterest({ userId, debtId, mutateGuestLedger }));
    interestQueueRef.current = task.catch(() => undefined);
    return task;
  }, [debts, userId, mutateGuestLedger]);

  useEffect(() => {
    let active = true;
    const sync = async () => {
      const now = new Date();
      for (const debt of debts) {
        if (!active) return;
        if (!isDebtDueForInterestSync(debt, now)) continue;
        try {
          await refreshDebtInterest(debt.id!);
        } catch (error) {
          logger.warn('No se pudo actualizar el interés mensual del préstamo', {
            error: error instanceof Error ? error.message : 'Error desconocido',
          });
        }
      }
    };
    void sync();
    const timer = setInterval(() => {
      void sync();
    }, 60_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [debts, refreshDebtInterest]);

  return { refreshDebtInterest };
}
