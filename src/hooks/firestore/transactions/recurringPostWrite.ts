import { doc, getDocFromServer } from 'firebase/firestore';
import { db } from '../../../lib/firebaseDb';
import type { RecurringPayment, Transaction } from '../../../types/finance';
import { ensureDate } from '../../../utils/dateUtils';
import { stripUndefined } from '../../../utils/firestoreHelpers';
import {
  LedgerMutationValidationError,
  normalizeLedgerAmount,
} from '../../../utils/ledgerMutation';
import {
  isRecurringCycleKeyForPayment,
  recurringTransactionSatisfiesCycleKey,
} from '../../../utils/recurringPayments';
import {
  executeAuthenticatedLedgerMutation,
  loadServerLedgerTransaction,
  loadServerLedgerTransactionsByRecurringPayment,
  planCreditAuthorityChanges,
  validateLedgerMutationOperationId,
  type LedgerMutationPreparation,
  type LedgerMutationPreparationTools,
} from '../ledgerMutationOrchestration';
import {
  assertOnlineWrite,
  publishUpdatedTransactions,
  stageCreditAuthorityUpdates,
  validateTransactionSchema,
} from './transactionWriteHelpers';

export const recurringCycleOperationId = (
  recurringPaymentId: string,
  recurringCycle: string
): string => validateLedgerMutationOperationId(
  `ledger-mutation:recurring:${recurringPaymentId}:${recurringCycle}`
);

const hasValidRecurringIdentityAndAmount = (data: Record<string, unknown>): boolean => (
  typeof data.name === 'string'
  && typeof data.category === 'string'
  && typeof data.amount === 'number'
  && Number.isFinite(data.amount)
  && data.amount > 0
);

const hasValidRecurringSchedule = (data: Record<string, unknown>): boolean => (
  typeof data.dueDay === 'number'
  && Number.isInteger(data.dueDay)
  && data.dueDay >= 1
  && data.dueDay <= 31
  && (data.frequency === 'monthly' || data.frequency === 'yearly')
  && typeof data.isActive === 'boolean'
);

export const loadServerRecurringPayment = async (
  userId: string,
  recurringPaymentId: string
): Promise<RecurringPayment> => {
  const snapshot = await getDocFromServer(
    doc(db, `users/${userId}/recurringPayments`, recurringPaymentId)
  );
  if (!snapshot.exists()) {
    throw new Error('El pago periódico ya no existe. Actualiza e intenta de nuevo.');
  }
  const data = snapshot.data();
  if (!hasValidRecurringIdentityAndAmount(data) || !hasValidRecurringSchedule(data)) {
    throw new LedgerMutationValidationError(
      'INVALID_ACCOUNT_AUTHORITY',
      'El pago periódico no tiene una estructura válida'
    );
  }
  const createdAt = data.createdAt === undefined ? undefined : ensureDate(data.createdAt);
  if (createdAt && !Number.isFinite(createdAt.getTime())) {
    throw new LedgerMutationValidationError(
      'INVALID_ACCOUNT_AUTHORITY',
      'El pago periódico no tiene una fecha de creación válida'
    );
  }
  return {
    ...data,
    id: recurringPaymentId,
    name: data.name,
    category: data.category,
    amount: data.amount,
    dueDay: data.dueDay,
    frequency: data.frequency,
    isActive: data.isActive,
    createdAt,
  } as RecurringPayment;
};

export const recurringMetadata = (transaction: Transaction) => ({
  amount: transaction.amount,
  lastPaidAmount: transaction.amount,
  lastPaidDate: transaction.date,
});

export const buildRecurringNoopPreparation = async (
  operationId: string,
  result: Transaction,
  tools: LedgerMutationPreparationTools
): Promise<LedgerMutationPreparation<Transaction>> => ({
  intent: {
    kind: 'recurring-post' as const,
    before: [],
    after: [],
    metadata: { operationId, mutationSource: 'recurring' as const },
  },
  context: await tools.loadContext([]),
  writeCount: 0,
  stage: () => undefined,
  result,
});

const assertRecurringPaidDraft = (
  transaction: Omit<Transaction, 'id' | 'createdAt'>
): { recurringPaymentId: string; recurringCycle: string } => {
  validateTransactionSchema(transaction);
  if (transaction.type !== 'expense' || transaction.paid !== true) {
    throw new Error('Solo un gasto pagado puede completar un ciclo periódico.');
  }
  if (!transaction.recurringPaymentId || !transaction.recurringCycle) {
    throw new Error('El pago periódico requiere una identidad de ciclo.');
  }
  return {
    recurringPaymentId: transaction.recurringPaymentId,
    recurringCycle: transaction.recurringCycle,
  };
};

const loadCommittedRecurringPost = async (input: {
  userId: string;
  operationId: string;
  recurringPaymentId: string;
  recurringCycle: string;
}): Promise<Transaction | null> => {
  const committed = await loadServerLedgerTransaction(input.userId, input.operationId);
  if (!committed) return null;
  if (
    committed.operationId !== input.operationId
    || committed.mutationKind !== 'recurring-post'
    || committed.recurringPaymentId !== input.recurringPaymentId
    || committed.recurringCycle !== input.recurringCycle
    || committed.paid !== true
  ) {
    throw new Error('La identidad del ciclo pertenece a otra mutación financiera.');
  }
  return committed;
};

const buildRecurringMetadataSyncPreparation = async (
  input: {
    userId: string;
    recurringPaymentId: string;
    operationId: string;
    duplicate: Transaction;
  },
  tools: LedgerMutationPreparationTools
): Promise<LedgerMutationPreparation<Transaction>> => ({
  intent: {
    kind: 'recurring-post' as const,
    before: [],
    after: [],
    metadata: { operationId: input.operationId, mutationSource: 'recurring' as const },
  },
  context: await tools.loadContext([]),
  writeCount: 1,
  stage: (batch) => {
    batch.update(
      doc(db, `users/${input.userId}/recurringPayments`, input.recurringPaymentId),
      recurringMetadata(input.duplicate)
    );
  },
  result: input.duplicate,
});

interface PrepareRecurringPostInput {
  userId: string;
  transaction: Omit<Transaction, 'id' | 'createdAt'>;
  recurringPaymentId: string;
  recurringCycle: string;
  timeZone: string;
  operationId: string;
}

const prepareRecurringPostMutation = async (
  input: PrepareRecurringPostInput,
  tools: LedgerMutationPreparationTools
): Promise<LedgerMutationPreparation<Transaction>> => {
  const { userId, transaction, recurringPaymentId, recurringCycle, timeZone, operationId } = input;
  const [payment, linkedTransactions] = await Promise.all([
    loadServerRecurringPayment(userId, recurringPaymentId),
    loadServerLedgerTransactionsByRecurringPayment(userId, recurringPaymentId),
  ]);
  if (!isRecurringCycleKeyForPayment(payment, recurringCycle, timeZone)) {
    throw new Error('La identidad del ciclo no corresponde al pago periódico.');
  }
  const duplicate = linkedTransactions.find(candidate => (
    recurringTransactionSatisfiesCycleKey(payment, candidate, recurringCycle, timeZone)
  ));
  if (duplicate) {
    return buildRecurringMetadataSyncPreparation(
      { userId, recurringPaymentId, operationId, duplicate },
      tools
    );
  }

  const draft = {
    ...stripUndefined(transaction),
    id: operationId,
    amount: normalizeLedgerAmount(transaction.amount),
    createdAt: new Date(),
    operationId,
    mutationKind: 'recurring-post' as const,
    mutationSource: 'recurring' as const,
  } as Transaction;
  const context = await tools.loadContext([draft.accountId]);
  const normalized: Transaction = {
    ...draft,
    accountId: context.canonicalAccountId(draft.accountId),
  };
  const intent = {
    kind: 'recurring-post' as const,
    before: [],
    after: [normalized],
    metadata: { operationId, mutationSource: 'recurring' as const },
  };
  const creditChanges = planCreditAuthorityChanges(intent, context);
  const transactionRef = doc(db, `users/${userId}/transactions`, operationId);

  return {
    intent,
    context,
    writeCount: 2 + creditChanges.length,
    stage: (batch) => {
      const persisted = { ...normalized };
      delete persisted.id;
      batch.set(transactionRef, persisted);
      batch.update(
        doc(db, `users/${userId}/recurringPayments`, recurringPaymentId),
        recurringMetadata(normalized)
      );
      stageCreditAuthorityUpdates(batch, userId, creditChanges);
    },
    result: normalized,
  };
};

export interface AddRecurringTransactionInput {
  userId: string;
  transaction: Omit<Transaction, 'id' | 'createdAt'>;
  timeZone: string;
}

export async function executeAddRecurringTransactionAtomic({
  userId,
  transaction,
  timeZone,
}: AddRecurringTransactionInput): Promise<void> {
  assertOnlineWrite();
  const { recurringPaymentId, recurringCycle } = assertRecurringPaidDraft(transaction);
  const operationId = recurringCycleOperationId(recurringPaymentId, recurringCycle);
  const lookup = { userId, operationId, recurringPaymentId, recurringCycle };

  const alreadyCommitted = await loadCommittedRecurringPost(lookup);
  if (alreadyCommitted) {
    publishUpdatedTransactions(userId, [alreadyCommitted]);
    return;
  }

  try {
    const committed = await executeAuthenticatedLedgerMutation(
      userId,
      (tools) => prepareRecurringPostMutation({
        userId,
        transaction,
        recurringPaymentId,
        recurringCycle,
        timeZone,
        operationId,
      }, tools),
      { operationId }
    );
    publishUpdatedTransactions(userId, [committed]);
  } catch (error) {
    try {
      const committed = await loadCommittedRecurringPost(lookup);
      if (committed) {
        publishUpdatedTransactions(userId, [committed]);
        return;
      }
    } catch {
      // Preserve the original commit error if recovery read fails
    }
    throw error;
  }
}
