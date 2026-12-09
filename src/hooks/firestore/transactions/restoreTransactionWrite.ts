import { deleteField, doc, getDocFromServer } from 'firebase/firestore';
import { db } from '../../../lib/firebaseDb';
import { LOAN_PAYMENT_CATEGORY, SPECIAL_CATEGORIES } from '../../../config/constants';
import type { Transaction } from '../../../types/finance';
import { stripUndefined } from '../../../utils/firestoreHelpers';
import { roundMoney } from '../../../utils/formatters';
import { normalizeLedgerAmount } from '../../../utils/ledgerMutation';
import {
  executeAuthenticatedLedgerMutation,
  loadServerLedgerTransaction,
  planCreditAuthorityChanges,
  validateLedgerMutationOperationId,
  type LedgerMutationPreparation,
  type LedgerMutationPreparationTools,
} from '../ledgerMutationOrchestration';
import {
  assertOnlineWrite,
  publishUpdatedTransactions,
  stageCreditAuthorityUpdates,
  transactionMatchesRequest,
  validateTransactionSchema,
} from './transactionWriteHelpers';

const restoreOperationId = (transactionId: string): string => (
  validateLedgerMutationOperationId(`ledger-mutation:undo:${transactionId}:restore`)
);

const assertRestorableAggregate = (transaction: Transaction): void => {
  if (transaction.mutationKind === 'migration' || transaction.mutationSource === 'migration') {
    throw new Error('No se puede restaurar una fila de migración sin reconciliarla.');
  }
  if (transaction.linkedTransactionId) {
    throw new Error('No se puede restaurar un pago vinculado sin su agregado completo.');
  }
  if (transaction.recurringPaymentId) {
    throw new Error('No se puede restaurar un pago periódico sin su agregado completo.');
  }
  if (transaction.mutationKind === 'credit-payment') {
    throw new Error('No se puede restaurar una mitad de pago sin su agregado completo.');
  }
  if (transaction.mutationKind === 'recurring-post' || transaction.mutationSource === 'recurring') {
    throw new Error('No se puede restaurar una fila periódica incompleta.');
  }
  if (transaction.mutationSource === 'debt' && !transaction.debtId) {
    throw new Error('No se puede restaurar una fila de deuda incompleta.');
  }
};

const assertRestorableKindAndDebt = (transaction: Transaction): void => {
  if (transaction.type === 'transfer') {
    throw new Error('No se puede restaurar una transferencia desde el deshacer genérico.');
  }
  if (
    transaction.mutationKind === 'balance-adjustment'
    || transaction.mutationSource === 'account'
    || SPECIAL_CATEGORIES.groupedAdjustmentCategories.includes(transaction.category)
  ) {
    throw new Error('No se puede restaurar un ajuste de saldo desde el deshacer genérico.');
  }
  if (transaction.debtId && transaction.category !== LOAN_PAYMENT_CATEGORY) {
    throw new Error('No se puede restaurar el movimiento principal de una deuda sin recrearla.');
  }
};

const assertRestorableSnapshot = (transaction: Transaction): void => {
  if (!transaction.id) {
    throw new Error('No se puede restaurar una fila sin identidad original.');
  }
  validateTransactionSchema(transaction);
  assertRestorableAggregate(transaction);
  assertRestorableKindAndDebt(transaction);
};

interface RestoredLookup {
  userId: string;
  transactionId: string;
  operationId: string;
  requested: Partial<Transaction>;
}

const loadRestoredTransaction = async ({
  userId,
  transactionId,
  operationId,
  requested,
}: RestoredLookup): Promise<Transaction | null> => {
  const existing = await loadServerLedgerTransaction(userId, transactionId);
  if (!existing) return null;
  if (
    existing.operationId !== operationId
    || existing.mutationKind !== 'restore'
    || existing.mutationSource !== 'undo'
    || !transactionMatchesRequest(existing, requested)
  ) {
    throw new Error('La identidad original ya pertenece a otra transacción.');
  }
  return existing;
};

interface RestoredDebtPatch {
  debtRef: ReturnType<typeof doc>;
  debtUpdate: Record<string, unknown>;
}

const loadRestoredDebtPatch = async (
  userId: string,
  draft: Transaction,
  normalizedAmount: number
): Promise<RestoredDebtPatch | null> => {
  if (!draft.debtId) return null;
  const debtRef = doc(db, `users/${userId}/debts`, draft.debtId);
  const debtSnapshot = await getDocFromServer(debtRef);
  if (!debtSnapshot.exists()) {
    throw new Error('No se puede restaurar el pago porque la deuda ya no existe.');
  }
  const debt = debtSnapshot.data();
  const expectedType = debt.type === 'lent'
    ? 'income'
    : debt.type === 'borrowed'
      ? 'expense'
      : null;
  if (
    expectedType === null
    || draft.type !== expectedType
    || typeof debt.remainingAmount !== 'number'
    || !Number.isFinite(debt.remainingAmount)
    || debt.remainingAmount < normalizedAmount
  ) {
    throw new Error('No se puede restaurar el pago con el saldo pendiente actual.');
  }
  const remainingAmount = roundMoney(debt.remainingAmount - normalizedAmount);
  const isSettled = remainingAmount === 0;
  return {
    debtRef,
    debtUpdate: {
      remainingAmount,
      isSettled,
      settledAt: isSettled ? draft.date : deleteField(),
    },
  };
};

const tryRecoverRestoredTransaction = async (
  lookup: RestoredLookup
): Promise<Transaction | null> => {
  try {
    return await loadRestoredTransaction(lookup);
  } catch {
    // Conservar el error original; el reintento volverá a comprobar el ID.
    return null;
  }
};

const prepareRestoreMutation = async (
  input: {
    userId: string;
    transaction: Transaction;
    transactionId: string;
    operationId: string;
  },
  tools: LedgerMutationPreparationTools
): Promise<LedgerMutationPreparation<Transaction>> => {
  const { userId, transaction, transactionId, operationId } = input;
  const collision = await loadServerLedgerTransaction(userId, transactionId);
  if (collision) {
    throw new Error('La identidad original ya pertenece a otra transacción.');
  }

  const normalizedAmount = normalizeLedgerAmount(transaction.amount);
  const draft = {
    ...stripUndefined(transaction as unknown as Record<string, unknown>),
    id: transactionId,
    amount: normalizedAmount,
    createdAt: transaction.createdAt ?? new Date(),
    operationId,
    mutationKind: 'restore' as const,
    mutationSource: 'undo' as const,
  } as Transaction;

  const debtPatch = await loadRestoredDebtPatch(userId, draft, normalizedAmount);
  const context = await tools.loadContext([draft.accountId]);
  const normalized: Transaction = {
    ...draft,
    accountId: context.canonicalAccountId(draft.accountId),
  };
  const sourceAccount = context.accounts.find(
    account => account.id === normalized.accountId
  );
  if (!draft.debtId && sourceAccount?.type === 'credit') {
    throw new Error('No se puede restaurar una transacción de tarjeta sin reconciliarla.');
  }

  const intent = {
    kind: 'restore' as const,
    before: [],
    after: [normalized],
    metadata: { operationId, mutationSource: 'undo' as const },
  };
  const creditChanges = planCreditAuthorityChanges(intent, context);

  return {
    intent,
    context,
    writeCount: 1 + (debtPatch ? 1 : 0) + creditChanges.length,
    stage: (batch) => {
      const persisted = { ...normalized };
      delete persisted.id;
      batch.set(doc(db, `users/${userId}/transactions`, transactionId), persisted);
      if (debtPatch) batch.update(debtPatch.debtRef, debtPatch.debtUpdate);
      stageCreditAuthorityUpdates(batch, userId, creditChanges);
    },
    result: normalized,
  };
};

export async function executeRestoreTransaction(
  userId: string,
  transaction: Transaction
): Promise<void> {
  assertOnlineWrite();
  assertRestorableSnapshot(transaction);

  const transactionId = transaction.id!;
  const operationId = restoreOperationId(transactionId);
  const requested = { ...transaction } as Partial<Transaction>;
  delete requested.id;
  delete requested.operationId;
  delete requested.mutationKind;
  delete requested.mutationSource;
  const lookup: RestoredLookup = { userId, transactionId, operationId, requested };

  const alreadyRestored = await loadRestoredTransaction(lookup);
  if (alreadyRestored) {
    publishUpdatedTransactions(userId, [alreadyRestored]);
    return;
  }

  try {
    const restored = await executeAuthenticatedLedgerMutation(
      userId,
      (tools) => prepareRestoreMutation({
        userId,
        transaction,
        transactionId,
        operationId,
      }, tools),
      { operationId }
    );
    publishUpdatedTransactions(userId, [restored]);
  } catch (error) {
    const recovered = await tryRecoverRestoredTransaction(lookup);
    if (recovered) {
      publishUpdatedTransactions(userId, [recovered]);
      return;
    }
    throw error;
  }
}
