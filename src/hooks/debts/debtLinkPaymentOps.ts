import { doc, getDocFromServer } from 'firebase/firestore';
import { db } from '../../lib/firebaseDb';
import { LOAN_PAYMENT_CATEGORY } from '../../config/constants';
import type { Debt, Transaction } from '../../types/finance';
import {
  checkNetworkConnection,
  safeFirestoreOperation,
} from '../../utils/firestoreHelpers';
import { createAccountOperationId } from '../firestore/accountOrchestration';
import {
  executeAuthenticatedLedgerMutation,
  loadServerLedgerTransaction,
  planCreditAuthorityChanges,
  type LedgerMutationPreparation,
  type LedgerMutationPreparationTools,
} from '../firestore/ledgerMutationOrchestration';
import { publishTransactionCacheMutation } from '../firestore/transactionPaginationCache';
import {
  appendDebtPaymentReceipt,
  buildDebtNoopPreparation,
  findCommittedDebtReceiptTransaction,
  loadCommittedDebtTransaction,
  readDebtPaymentReceipts,
  validateLinkableDebtPayment,
  type MutateGuestLedgerFn,
} from './debtReceipts';

interface PrepareLinkDebtPaymentInput {
  userId: string;
  debtId: string;
  transactionId: string;
  recurringCycle?: string;
  operationId: string;
}

const buildLinkedTransactionPatch = (
  debtId: string,
  operationId: string,
  recurringCycle?: string
) => ({
  debtId,
  category: LOAN_PAYMENT_CATEGORY,
  operationId,
  mutationSource: 'debt' as const,
  ...(recurringCycle ? { recurringCycle } : {}),
});

const prepareLinkDebtPaymentMutation = async (
  input: PrepareLinkDebtPaymentInput,
  tools: LedgerMutationPreparationTools
): Promise<LedgerMutationPreparation<Transaction | null>> => {
  const { userId, debtId, transactionId, recurringCycle, operationId } = input;
  const debtRef = doc(db, `users/${userId}/debts`, debtId);
  const [debtSnapshot, transaction] = await Promise.all([
    getDocFromServer(debtRef),
    loadServerLedgerTransaction(userId, transactionId),
  ]);
  if (!debtSnapshot.exists()) {
    throw new Error('El préstamo cambió o ya no existe. Actualiza e intenta de nuevo.');
  }
  if (!transaction) {
    throw new Error('La transacción ya no existe. Actualiza e intenta de nuevo.');
  }

  const persistedDebt = { ...(debtSnapshot.data() as Omit<Debt, 'id'>), id: debtId } as Debt;
  const paymentReceipts = readDebtPaymentReceipts(persistedDebt.recentPaymentOperations);
  const committedReceipt = paymentReceipts.find(receipt => receipt.operationId === operationId);
  if (committedReceipt) {
    const committedTx = await loadCommittedDebtTransaction(userId, debtId, committedReceipt);
    return buildDebtNoopPreparation('edit', operationId, committedTx, tools);
  }
  if (transaction.debtId === debtId) {
    return buildDebtNoopPreparation('edit', operationId, transaction, tools);
  }

  const { effectiveAmount, newRemaining, isSettled } = validateLinkableDebtPayment(
    persistedDebt,
    transaction
  );
  const txPatch = buildLinkedTransactionPatch(debtId, operationId, recurringCycle);
  const linkedTransaction = { ...transaction, ...txPatch } as Transaction;
  const context = await tools.loadContext([transaction.accountId]);
  const intent = {
    kind: 'edit' as const,
    before: [transaction],
    after: [linkedTransaction],
    metadata: { operationId, mutationSource: 'debt' as const },
  };
  if (planCreditAuthorityChanges(intent, context).length > 0) {
    throw new Error(
      'Enlazar esta transacción alteraría la autoridad de la tarjeta; requiere reconciliación.'
    );
  }
  const nextPaymentReceipts = appendDebtPaymentReceipt(paymentReceipts, {
    operationId,
    amount: effectiveAmount,
    transactionId,
  });

  return {
    intent,
    context,
    writeCount: 2,
    stage: (batch) => {
      batch.update(doc(db, `users/${userId}/transactions`, transactionId), txPatch);
      batch.update(debtRef, {
        remainingAmount: newRemaining,
        isSettled,
        ...(isSettled ? { settledAt: new Date() } : {}),
        recentPaymentOperations: nextPaymentReceipts,
      });
    },
    result: linkedTransaction,
  };
};

async function executeGuestLinkDebtPayment(input: {
  debtId: string;
  transactionId: string;
  recurringCycle?: string;
  mutateGuestLedger: MutateGuestLedgerFn;
}): Promise<void> {
  const { debtId, transactionId, recurringCycle, mutateGuestLedger } = input;
  const operationId = `guest-debt-link:${debtId}:${transactionId}`;
  await mutateGuestLedger(draft => {
    const debt = draft.debts.find(candidate => candidate.id === debtId);
    if (!debt) throw new Error('Préstamo no encontrado');
    const transaction = draft.transactions.find(candidate => candidate.id === transactionId);
    if (!transaction) throw new Error('La transacción ya no existe.');
    if (transaction.debtId === debtId) return;

    const { newRemaining, isSettled } = validateLinkableDebtPayment(debt, transaction);

    draft.transactions = draft.transactions.map(candidate => (
      candidate.id === transactionId
        ? {
            ...candidate,
            debtId,
            category: LOAN_PAYMENT_CATEGORY,
            mutationSource: 'debt',
            ...(recurringCycle ? { recurringCycle } : {}),
          }
        : candidate
    ));
    draft.debts = draft.debts.map(candidate => (
      candidate.id === debtId
        ? {
            ...candidate,
            remainingAmount: newRemaining,
            isSettled,
            settledAt: isSettled ? new Date() : candidate.settledAt,
          }
        : candidate
    ));
  }, { operationId });
}

export async function executeLinkDebtPayment(input: {
  userId: string | null;
  debtId: string;
  transactionId: string;
  recurringCycle?: string;
  mutateGuestLedger: MutateGuestLedgerFn;
}): Promise<void> {
  const { userId, debtId, transactionId, recurringCycle, mutateGuestLedger } = input;
  if (userId) {
    if (!checkNetworkConnection()) throw new Error('Sin conexión a internet');
    const operationId = createAccountOperationId('ledger-mutation');

    const linkedTransaction = await safeFirestoreOperation(async () => {
      const committed = await findCommittedDebtReceiptTransaction(userId, debtId, operationId);
      if (committed !== undefined) return committed;

      return executeAuthenticatedLedgerMutation(
        userId,
        (tools) => prepareLinkDebtPaymentMutation({
          userId,
          debtId,
          transactionId,
          recurringCycle,
          operationId,
        }, tools),
        { operationId }
      );
    }, 'linkDebtPayment', { maxRetries: 2, retryRecoverableErrors: true });

    if (linkedTransaction) {
      publishTransactionCacheMutation({
        userId,
        type: 'update',
        transactions: [linkedTransaction],
      });
    }
    return;
  }

  await executeGuestLinkDebtPayment({ debtId, transactionId, recurringCycle, mutateGuestLedger });
}
