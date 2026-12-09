import { collection, doc } from 'firebase/firestore';
import { db } from '../../../lib/firebaseDb';
import { TRANSFER_CATEGORY } from '../../../config/constants';
import type { Account, Transaction } from '../../../types/finance';
import { stripUndefined } from '../../../utils/firestoreHelpers';
import { normalizeLedgerAmount } from '../../../utils/ledgerMutation';
import {
  executeAuthenticatedLedgerMutation,
  planCreditAuthorityChanges,
  validateLedgerMutationOperationId,
  type LedgerMutationPreparation,
  type LedgerMutationPreparationTools,
} from '../ledgerMutationOrchestration';
import {
  assertOnlineWrite,
  loadCommittedOperation,
  publishUpdatedTransactions,
  stageCreditAuthorityUpdates,
  validateTransactionSchema,
  type CommittedOperationLookup,
} from './transactionWriteHelpers';

const buildPersistedInput = (
  transaction: Omit<Transaction, 'id' | 'createdAt'>,
  createdAt: Date
) => stripUndefined(
  transaction.type === 'transfer'
    ? {
        ...transaction,
        category: TRANSFER_CATEGORY,
        description: transaction.description || 'Transferencia entre cuentas',
        date: transaction.date || createdAt,
        paid: true,
      }
    : transaction
);

const validateTransferAccounts = (
  normalizedTransaction: Transaction,
  accounts: readonly Account[]
): void => {
  if (normalizedTransaction.type !== 'transfer') return;
  if (!normalizedTransaction.toAccountId) {
    throw new Error('Se requieren cuenta origen y destino para transferencias');
  }
  if (normalizedTransaction.accountId === normalizedTransaction.toAccountId) {
    throw new Error('No puedes transferir a la misma cuenta');
  }
  const sourceAccount = accounts.find(
    account => account.id === normalizedTransaction.accountId
  );
  if (sourceAccount?.type === 'credit') {
    throw new Error('No se puede transferir desde una tarjeta de crédito');
  }
};

const buildNoopCreatePreparation = async (
  committed: Transaction,
  mutationKind: 'create' | 'transfer',
  tools: LedgerMutationPreparationTools
): Promise<LedgerMutationPreparation<Transaction>> => ({
  intent: {
    kind: mutationKind,
    before: [],
    after: [],
    metadata: {
      operationId: tools.operationId,
      mutationSource: committed.mutationSource ?? ('manual' as const),
    },
  },
  context: await tools.loadContext([]),
  writeCount: 0,
  stage: () => undefined,
  result: committed,
});

const tryRecoverCommittedCreate = async (
  lookup: CommittedOperationLookup | null
): Promise<Transaction | null> => {
  if (!lookup) return null;
  try {
    return await loadCommittedOperation(lookup);
  } catch {
    // Conservar el error del commit. Un reintento volverá a validar el ID.
    return null;
  }
};

interface PrepareCreateInput {
  userId: string;
  transaction: Omit<Transaction, 'id' | 'createdAt'>;
  persistedInput: Record<string, unknown>;
  amount: number;
  createdAt: Date;
  mutationKind: 'create' | 'transfer';
  transactionRef: ReturnType<typeof doc>;
  lookup: CommittedOperationLookup | null;
}

const prepareCreateMutation = async (
  input: PrepareCreateInput,
  tools: LedgerMutationPreparationTools
): Promise<LedgerMutationPreparation<Transaction>> => {
  // Una prelectura anterior al lease puede llegar después de otro commit.
  if (input.lookup) {
    const committed = await loadCommittedOperation(input.lookup);
    if (committed) {
      return buildNoopCreatePreparation(committed, input.mutationKind, tools);
    }
  }

  const draft = {
    ...input.persistedInput,
    amount: input.amount,
    id: input.transactionRef.id,
    createdAt: input.createdAt,
    operationId: tools.operationId,
    mutationKind: input.mutationKind,
    mutationSource: input.transaction.mutationSource ?? ('manual' as const),
  } as Transaction;

  const context = await tools.loadContext([
    draft.accountId,
    ...(draft.toAccountId ? [draft.toAccountId] : []),
  ]);
  const normalizedTransaction: Transaction = {
    ...draft,
    accountId: context.canonicalAccountId(draft.accountId),
    toAccountId: draft.toAccountId
      ? context.canonicalAccountId(draft.toAccountId)
      : undefined,
  };
  validateTransferAccounts(normalizedTransaction, context.accounts);

  const intent = {
    kind: normalizedTransaction.type === 'transfer'
      ? ('transfer' as const)
      : ('create' as const),
    before: [],
    after: [normalizedTransaction],
    metadata: {
      operationId: tools.operationId,
      mutationSource: normalizedTransaction.mutationSource ?? ('manual' as const),
    },
  };
  const creditChanges = planCreditAuthorityChanges(intent, context);

  return {
    intent,
    context,
    writeCount: 1 + creditChanges.length,
    stage: (batch) => {
      batch.set(
        input.transactionRef,
        stripUndefined({ ...normalizedTransaction, id: undefined })
      );
      stageCreditAuthorityUpdates(batch, input.userId, creditChanges);
    },
    result: normalizedTransaction,
  };
};

/**
 * Agregar transacción (gasto, ingreso o transferencia).
 */
export async function executeAddTransaction(
  userId: string,
  transaction: Omit<Transaction, 'id' | 'createdAt'>
): Promise<void> {
  assertOnlineWrite();
  validateTransactionSchema(transaction);
  if (transaction.type !== 'transfer' && transaction.toAccountId) {
    throw new Error(
      'Una cuenta destino en un ingreso o gasto requiere el writer de pago atómico.'
    );
  }

  const createdAt = new Date();
  const amount = normalizeLedgerAmount(transaction.amount);
  const persistedInput = buildPersistedInput(transaction, createdAt);
  const mutationKind = transaction.type === 'transfer'
    ? ('transfer' as const)
    : ('create' as const);
  const callerOperationId = transaction.operationId
    ? validateLedgerMutationOperationId(transaction.operationId)
    : undefined;
  const transactionRef = callerOperationId
    ? doc(db, `users/${userId}/transactions`, callerOperationId)
    : doc(collection(db, `users/${userId}/transactions`));
  const requestedTransaction = { ...persistedInput, amount } as Partial<Transaction>;
  const lookup: CommittedOperationLookup | null = callerOperationId
    ? {
        userId,
        transactionId: transactionRef.id,
        operationId: callerOperationId,
        mutationKind,
        requested: requestedTransaction,
      }
    : null;

  if (lookup) {
    const committed = await loadCommittedOperation(lookup);
    if (committed) {
      publishUpdatedTransactions(userId, [committed]);
      return;
    }
  }

  try {
    const createdTransaction = await executeAuthenticatedLedgerMutation(
      userId,
      (tools) => prepareCreateMutation({
        userId,
        transaction,
        persistedInput,
        amount,
        createdAt,
        mutationKind,
        transactionRef,
        lookup,
      }, tools),
      { operationId: callerOperationId }
    );
    publishUpdatedTransactions(userId, [createdTransaction]);
  } catch (error) {
    const recovered = await tryRecoverCommittedCreate(lookup);
    if (recovered) {
      publishUpdatedTransactions(userId, [recovered]);
      return;
    }
    throw error;
  }
}
