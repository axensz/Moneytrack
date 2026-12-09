import { doc } from 'firebase/firestore';
import { db } from '../../../lib/firebaseDb';
import type { Transaction } from '../../../types/finance';
import {
  isRecurringCycleKeyForPayment,
  recurringTransactionSatisfiesCycleKey,
} from '../../../utils/recurringPayments';
import {
  executeAuthenticatedLedgerMutation,
  loadServerLedgerTransaction,
  loadServerLedgerTransactionsByRecurringPayment,
  type LedgerMutationPreparation,
  type LedgerMutationPreparationTools,
} from '../ledgerMutationOrchestration';
import {
  assertOnlineWrite,
  publishUpdatedTransactions,
} from './transactionWriteHelpers';
import {
  buildRecurringNoopPreparation,
  loadServerRecurringPayment,
  recurringCycleOperationId,
  recurringMetadata,
} from './recurringPostWrite';

export interface LinkRecurringTransactionInput {
  userId: string;
  transactionId: string;
  recurringPaymentId: string;
  recurringCycle: string;
  timeZone: string;
}

const assertLinkableRecurringTransaction = (
  transaction: Transaction | null,
  recurringPaymentId: string
): Transaction => {
  if (!transaction) {
    throw new Error('La transacción ya no existe. Actualiza e intenta de nuevo.');
  }
  if (transaction.type !== 'expense' || transaction.paid !== true) {
    throw new Error('Solo un gasto pagado puede vincularse a un ciclo periódico.');
  }
  if (
    transaction.recurringPaymentId
    && transaction.recurringPaymentId !== recurringPaymentId
  ) {
    throw new Error('La transacción ya pertenece a otro pago periódico.');
  }
  return transaction;
};

const tryRecoverLinkedRecurring = async ({
  userId,
  transactionId,
  recurringPaymentId,
  recurringCycle,
  timeZone,
}: LinkRecurringTransactionInput): Promise<Transaction | null> => {
  try {
    const committed = await loadServerLedgerTransaction(userId, transactionId);
    if (
      committed
      && committed.recurringPaymentId === recurringPaymentId
      && committed.recurringCycle === recurringCycle
      && committed.paid === true
    ) {
      return committed;
    }
    const payment = await loadServerRecurringPayment(userId, recurringPaymentId);
    const linkedTransactions = await loadServerLedgerTransactionsByRecurringPayment(
      userId,
      recurringPaymentId
    );
    return linkedTransactions.find(candidate => (
      recurringTransactionSatisfiesCycleKey(payment, candidate, recurringCycle, timeZone)
    )) ?? null;
  } catch {
    // Conservar el error original; un reintento vuelve a leer autoridad.
    return null;
  }
};

const prepareLinkRecurringMutation = async (
  input: LinkRecurringTransactionInput,
  operationId: string,
  tools: LedgerMutationPreparationTools
): Promise<LedgerMutationPreparation<Transaction>> => {
  const { userId, transactionId, recurringPaymentId, recurringCycle, timeZone } = input;
  const [payment, existingTx, linkedTransactions] = await Promise.all([
    loadServerRecurringPayment(userId, recurringPaymentId),
    loadServerLedgerTransaction(userId, transactionId),
    loadServerLedgerTransactionsByRecurringPayment(userId, recurringPaymentId),
  ]);
  if (!isRecurringCycleKeyForPayment(payment, recurringCycle, timeZone)) {
    throw new Error('La identidad del ciclo no corresponde al pago periódico.');
  }
  const transaction = assertLinkableRecurringTransaction(existingTx, recurringPaymentId);
  if (
    transaction.recurringPaymentId === recurringPaymentId
    && transaction.recurringCycle === recurringCycle
  ) {
    return buildRecurringNoopPreparation(operationId, transaction, tools);
  }

  const duplicate = linkedTransactions.find(candidate => (
    candidate.id !== transactionId
    && recurringTransactionSatisfiesCycleKey(payment, candidate, recurringCycle, timeZone)
  ));
  if (duplicate) {
    return buildRecurringNoopPreparation(operationId, duplicate, tools);
  }

  const candidate = {
    ...transaction,
    recurringPaymentId,
    recurringCycle,
    operationId,
    mutationKind: 'recurring-post' as const,
    mutationSource: 'recurring' as const,
  } as Transaction;
  const context = await tools.loadContext([candidate.accountId]);
  const normalized: Transaction = {
    ...candidate,
    accountId: context.canonicalAccountId(candidate.accountId),
  };

  return {
    intent: {
      kind: 'recurring-post' as const,
      before: [transaction],
      after: [normalized],
      metadata: { operationId, mutationSource: 'recurring' as const },
    },
    context,
    writeCount: 2,
    stage: (batch) => {
      batch.update(doc(db, `users/${userId}/transactions`, transactionId), {
        recurringPaymentId,
        recurringCycle,
        operationId,
        mutationKind: 'recurring-post',
        mutationSource: 'recurring',
      });
      batch.update(
        doc(db, `users/${userId}/recurringPayments`, recurringPaymentId),
        recurringMetadata(normalized)
      );
    },
    result: normalized,
  };
};

export async function executeLinkRecurringTransactionAtomic(
  input: LinkRecurringTransactionInput
): Promise<void> {
  assertOnlineWrite();
  const operationId = recurringCycleOperationId(
    input.recurringPaymentId,
    input.recurringCycle
  );

  try {
    const linked = await executeAuthenticatedLedgerMutation(
      input.userId,
      (tools) => prepareLinkRecurringMutation(input, operationId, tools),
      { operationId }
    );
    publishUpdatedTransactions(input.userId, [linked]);
  } catch (error) {
    const recovered = await tryRecoverLinkedRecurring(input);
    if (recovered) {
      publishUpdatedTransactions(input.userId, [recovered]);
      return;
    }
    throw error;
  }
}
