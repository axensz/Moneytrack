/**
 * useRecurringPayments — pagos periódicos: subscripción en tiempo real a Firestore
 * (o localStorage en modo invitado), operaciones CRUD y utilidades de cálculo.
 *
 * Antes estaba partido en un compositor + recurring/{useRecurringSubscription,
 * useRecurringCRUD} (+ barrel). El compositor no añadía lógica, así que se fusionó
 * la subscripción y el CRUD aquí. `useRecurringUtils` (cómputo puro y testeable)
 * sigue en su propio archivo.
 */

import { useState, useEffect, useCallback } from 'react';
import {
  collection,
  onSnapshot,
  query,
  orderBy,
  doc,
  addDoc,
  deleteField,
  updateDoc,
} from 'firebase/firestore';
import { db } from '../lib/firebaseDb';
import { logger } from '../utils/logger';
import { safeFirestoreOperation, checkNetworkConnection, stripUndefined } from '../utils/firestoreHelpers';
import { generateId } from '../utils/formatters';
import { useGuestLedger } from './useGuestLedger';
import { useRecurringUtils } from './recurring/useRecurringUtils';
import {
  executeAuthenticatedLedgerMutation,
  loadServerLedgerTransactionsByRecurringPayment,
} from './firestore/ledgerMutationOrchestration';
import { publishTransactionCacheMutation } from './firestore/transactionPaginationCache';
import type { Transaction, RecurringPayment } from '../types/finance';

export function useRecurringPayments(
  userId: string | null,
  transactions: Transaction[],
  externalPayments?: RecurringPayment[]
) {
  const {
    ready: guestLedgerReady,
    recurringPayments: localPayments,
    mutate: mutateGuestLedger,
  } = useGuestLedger();

  // ── Subscripción Firestore (se omite si los datos vienen por externalPayments) ──
  const subscriptionUserId = externalPayments !== undefined ? null : userId;
  const [firestorePayments, setFirestorePayments] = useState<RecurringPayment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    if (!subscriptionUserId) {
      setFirestorePayments([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);

    const paymentsRef = collection(db, `users/${subscriptionUserId}/recurringPayments`);
    const paymentsQuery = query(paymentsRef, orderBy('dueDay', 'asc'));

    const unsubscribe = onSnapshot(
      paymentsQuery,
      (snapshot) => {
        const paymentsData = snapshot.docs.map((d) => ({
          id: d.id,
          ...d.data(),
          lastPaidDate: d.data().lastPaidDate?.toDate() || null,
          createdAt: d.data().createdAt?.toDate() || new Date(),
        })) as RecurringPayment[];
        setFirestorePayments(paymentsData);
        setLoading(false);
      },
      (err) => {
        logger.error('Error en pagos recurrentes', err);
        setError(new Error(`Error al cargar pagos recurrentes: ${err.message}`));
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [subscriptionUserId]);

  // Datos externos si se proveen; si no, Firestore (autenticado) o localStorage (invitado).
  const recurringPayments = externalPayments ?? (userId ? firestorePayments : localPayments);

  // ── CRUD: Firestore (autenticado) o localStorage (invitado) ──
  const addRecurringPayment = useCallback(
    async (payment: Omit<RecurringPayment, 'id' | 'createdAt'>) => {
      const cleanPayment = stripUndefined(payment);
      if (userId) {
        if (!checkNetworkConnection()) throw new Error('Sin conexión a internet');
        await safeFirestoreOperation(
          () => addDoc(collection(db, `users/${userId}/recurringPayments`), { ...cleanPayment, createdAt: new Date() }),
          'addRecurringPayment',
          { maxRetries: 2, retryRecoverableErrors: true }
        );
      } else {
        const newPayment: RecurringPayment = { ...payment, id: generateId(), createdAt: new Date() };
        await mutateGuestLedger(draft => {
          draft.recurringPayments.push(newPayment);
        }, { operationId: `guest-add-recurring:${newPayment.id}` });
      }
    },
    [userId, mutateGuestLedger]
  );

  const updateRecurringPayment = useCallback(
    async (id: string, updates: Partial<RecurringPayment>) => {
      if (userId) {
        if (!checkNetworkConnection()) throw new Error('Sin conexión a internet');
        const cleanUpdates = stripUndefined(updates);
        await safeFirestoreOperation(
          () => updateDoc(doc(db, `users/${userId}/recurringPayments`, id), cleanUpdates),
          'updateRecurringPayment',
          { maxRetries: 2, retryRecoverableErrors: true }
        );
      } else {
        await mutateGuestLedger(draft => {
          draft.recurringPayments = draft.recurringPayments.map(payment => {
            if (payment.id !== id) return payment;
            const nextPayment = { ...payment, ...updates };
            for (const key of Object.keys(updates) as Array<keyof RecurringPayment>) {
              if (updates[key] === undefined) {
                delete nextPayment[key];
              }
            }
            return nextPayment;
          });
        }, { operationId: `guest-update-recurring:${id}:${generateId()}` });
      }
    },
    [userId, mutateGuestLedger]
  );

  const deleteRecurringPayment = useCallback(
    async (id: string) => {
      if (userId) {
        if (!checkNetworkConnection()) throw new Error('Sin conexión a internet');
        const updatedTransactions = await safeFirestoreOperation(
          () => executeAuthenticatedLedgerMutation(userId, async ({ loadContext }) => {
            const linkedTransactions = await loadServerLedgerTransactionsByRecurringPayment(
              userId,
              id,
            );
            const context = await loadContext([]);
            const recurringRef = doc(db, `users/${userId}/recurringPayments`, id);
            const cleanedTransactions = linkedTransactions.map(transaction => {
              const cleaned = { ...transaction };
              delete cleaned.recurringPaymentId;
              delete cleaned.recurringCycle;
              return cleaned;
            });

            return {
              intent: {
                kind: 'edit' as const,
                before: [],
                after: [],
                metadata: { mutationSource: 'recurring' as const },
              },
              context,
              writeCount: linkedTransactions.length + 1,
              stage: batch => {
                linkedTransactions.forEach(transaction => {
                  if (!transaction.id) {
                    throw new Error('Una transacción periódica no tiene identidad válida.');
                  }
                  batch.update(
                    doc(db, `users/${userId}/transactions`, transaction.id),
                    {
                      recurringPaymentId: deleteField(),
                      recurringCycle: deleteField(),
                    },
                  );
                });
                batch.delete(recurringRef);
              },
              result: cleanedTransactions,
            };
          }),
          'deleteRecurringPayment',
          { maxRetries: 2, retryRecoverableErrors: true }
        );
        if (updatedTransactions.length > 0) {
          publishTransactionCacheMutation({
            userId,
            type: 'update',
            transactions: updatedTransactions,
          });
        }
      } else {
        await mutateGuestLedger(draft => {
          draft.recurringPayments = draft.recurringPayments.filter(payment => payment.id !== id);
          draft.transactions = draft.transactions.map(transaction => (
            transaction.recurringPaymentId === id
              ? {
                  ...transaction,
                  recurringPaymentId: undefined,
                  recurringCycle: undefined,
                }
              : transaction
          ));
        }, { operationId: `guest-delete-recurring:${id}` });
      }
    },
    [userId, mutateGuestLedger]
  );

  // ── Utilidades y estadísticas (cómputo puro) ──
  const {
    isPaidForMonth,
    getPaymentTransactionForMonth,
    getNextDueDate,
    getDaysUntilDue,
    getDaysOverdue,
    isOverdue,
    getPaymentHistory,
    stats,
  } = useRecurringUtils(recurringPayments, transactions);

  const hydrated = externalPayments !== undefined ? true : (userId ? !loading : guestLedgerReady);

  return {
    // Data
    recurringPayments,
    loading,
    hydrated,
    error,
    // CRUD
    addRecurringPayment,
    updateRecurringPayment,
    deleteRecurringPayment,
    // Utils
    isPaidForMonth,
    getPaymentTransactionForMonth,
    getNextDueDate,
    getDaysUntilDue,
    getDaysOverdue,
    isOverdue,
    getPaymentHistory,
    stats,
  };
}
