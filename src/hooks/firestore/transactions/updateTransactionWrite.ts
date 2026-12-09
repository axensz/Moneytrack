import { deleteField, doc, getDocFromServer } from 'firebase/firestore';
import { db } from '../../../lib/firebaseDb';
import type { Account, Debt, Transaction } from '../../../types/finance';
import { planDebtTransactionEdit } from '../../../utils/debtTransactionEdit';
import { stripUndefined } from '../../../utils/firestoreHelpers';
import {
  LedgerMutationValidationError,
  normalizeLedgerAmount,
} from '../../../utils/ledgerMutation';
import { logger } from '../../../utils/logger';
import { validateTransactionUpdate } from '../../../utils/transactionValidation';
import {
  collectLedgerMutationAccountIds,
  executeAuthenticatedLedgerMutation,
  loadServerLedgerTransaction,
  planCreditAuthorityChanges,
  validateLedgerMutationOperationId,
  type LedgerMutationPreparation,
  type LedgerMutationPreparationTools,
  type LedgerServerContext,
} from '../ledgerMutationOrchestration';
import {
  assertOnlineWrite,
  assertValidLinkedPaymentPair,
  linkedPaymentUpdates,
  publishUpdatedTransactions,
  safePaymentUpdates,
  stageCreditAuthorityUpdates,
  transactionMatchesRequest,
  validateTransactionSchema,
} from './transactionWriteHelpers';

interface AppliedEditLookup {
  userId: string;
  id: string;
  callerOperationId?: string;
  cleanUpdates: Record<string, unknown>;
}

const loadAppliedEdit = async ({
  userId,
  id,
  callerOperationId,
  cleanUpdates,
}: AppliedEditLookup): Promise<Transaction | null> => {
  if (!callerOperationId) return null;
  const existing = await loadServerLedgerTransaction(userId, id);
  if (!existing || existing.operationId !== callerOperationId) return null;
  const requested = existing.linkedTransactionId
    ? safePaymentUpdates(cleanUpdates as Partial<Transaction>)
    : ({ ...cleanUpdates } as Partial<Transaction>);
  if (
    existing.mutationKind !== 'edit'
    || !transactionMatchesRequest(existing, requested)
  ) {
    throw new Error(
      'El identificador de operación ya pertenece a una edición financiera diferente.'
    );
  }
  return existing;
};

const sanitizeRequestedUpdates = (
  oldData: Transaction,
  cleanUpdates: Record<string, unknown>
): Partial<Transaction> => {
  const requestedUpdates = oldData.linkedTransactionId
    ? safePaymentUpdates(cleanUpdates as Partial<Transaction>)
    : ({ ...cleanUpdates } as Partial<Transaction>);
  delete requestedUpdates.id;
  delete requestedUpdates.createdAt;
  delete requestedUpdates.linkedTransactionId;
  delete requestedUpdates.operationId;
  delete requestedUpdates.mutationKind;
  delete requestedUpdates.mutationSource;
  if (requestedUpdates.amount !== undefined) {
    requestedUpdates.amount = normalizeLedgerAmount(requestedUpdates.amount);
  }
  return requestedUpdates;
};

const canonicalizeTransactionAccounts = (
  candidate: Transaction,
  context: LedgerServerContext
): Transaction => ({
  ...candidate,
  accountId: context.canonicalAccountId(candidate.accountId),
  toAccountId: candidate.toAccountId
    ? context.canonicalAccountId(candidate.toAccountId)
    : undefined,
});

const validateEditCandidates = (input: {
  oldData: Transaction;
  oldLinked: Transaction | null;
  normalizedPrimary: Transaction;
  normalizedLinked: Transaction | null;
  accounts: readonly Account[];
}): void => {
  const { oldData, oldLinked, normalizedPrimary, normalizedLinked, accounts } = input;
  validateTransactionSchema(normalizedPrimary);
  if (normalizedLinked) validateTransactionSchema(normalizedLinked);
  if (normalizedPrimary.type === 'transfer') {
    const sourceAccount = accounts.find(
      account => account.id === normalizedPrimary.accountId
    );
    if (sourceAccount?.type === 'credit') {
      throw new Error('No se puede transferir desde una tarjeta de crédito');
    }
  }
  if (oldData.linkedTransactionId) {
    assertValidLinkedPaymentPair(oldData, oldLinked, accounts);
    assertValidLinkedPaymentPair(normalizedPrimary, normalizedLinked, accounts);
  }
};

const loadEditDebtPatch = async (
  userId: string,
  oldData: Transaction,
  candidatePrimary: Transaction
) => {
  const debtRef = oldData.debtId
    ? doc(db, `users/${userId}/debts`, oldData.debtId)
    : null;
  const debtSnapshot = debtRef ? await getDocFromServer(debtRef) : null;
  const debt = debtSnapshot?.exists()
    ? ({ ...debtSnapshot.data(), id: oldData.debtId } as Debt)
    : undefined;
  const debtUpdate = planDebtTransactionEdit(oldData, candidatePrimary, debt);
  return { debtRef, debtUpdate };
};

interface PrepareUpdateInput {
  userId: string;
  id: string;
  cleanUpdates: Record<string, unknown>;
  requestedMutationSource: Transaction['mutationSource'];
}

const buildPrimaryWritePayload = (
  requestedUpdates: Partial<Transaction>,
  normalizedPrimary: Transaction,
  auditUpdates: {
    operationId: string;
    mutationKind: 'edit';
    mutationSource: NonNullable<Transaction['mutationSource']>;
  }
) => stripUndefined({
  ...requestedUpdates,
  ...(requestedUpdates.accountId !== undefined
    ? { accountId: normalizedPrimary.accountId }
    : {}),
  ...(requestedUpdates.toAccountId !== undefined
    ? { toAccountId: normalizedPrimary.toAccountId }
    : {}),
  ...auditUpdates,
});

interface PreparedEditCandidates {
  oldData: Transaction;
  oldLinked: Transaction | null;
  requestedUpdates: Partial<Transaction>;
  counterpartUpdates: Partial<Transaction>;
  auditUpdates: {
    operationId: string;
    mutationKind: 'edit';
    mutationSource: NonNullable<Transaction['mutationSource']>;
  };
  candidatePrimary: Transaction;
  candidateLinked: Transaction | null;
  candidateIntent: {
    kind: 'edit';
    before: Transaction[];
    after: Transaction[];
    metadata: {
      operationId: string;
      mutationSource: NonNullable<Transaction['mutationSource']>;
    };
  };
}

const buildEditCandidates = async (
  input: PrepareUpdateInput,
  operationId: string
): Promise<PreparedEditCandidates> => {
  const oldData = await loadServerLedgerTransaction(input.userId, input.id);
  if (!oldData) {
    throw new Error('La transacción ya no existe. Actualiza e intenta de nuevo.');
  }

  const oldLinked = oldData.linkedTransactionId
    ? await loadServerLedgerTransaction(input.userId, oldData.linkedTransactionId)
    : null;
  const requestedUpdates = sanitizeRequestedUpdates(oldData, input.cleanUpdates);
  const counterpartUpdates = linkedPaymentUpdates(requestedUpdates);
  const mutationSource = input.requestedMutationSource ?? oldData.mutationSource ?? 'manual';
  const auditUpdates = { operationId, mutationKind: 'edit' as const, mutationSource };
  const candidatePrimary = { ...oldData, ...requestedUpdates, ...auditUpdates } as Transaction;
  const candidateLinked = oldLinked
    ? ({ ...oldLinked, ...counterpartUpdates, ...auditUpdates } as Transaction)
    : null;

  return {
    oldData,
    oldLinked,
    requestedUpdates,
    counterpartUpdates,
    auditUpdates,
    candidatePrimary,
    candidateLinked,
    candidateIntent: {
      kind: 'edit' as const,
      before: [oldData, ...(oldLinked ? [oldLinked] : [])],
      after: [candidatePrimary, ...(candidateLinked ? [candidateLinked] : [])],
      metadata: { operationId, mutationSource },
    },
  };
};

const prepareUpdateMutation = async (
  input: PrepareUpdateInput,
  tools: LedgerMutationPreparationTools
): Promise<LedgerMutationPreparation<Transaction[]>> => {
  const { userId, id } = input;
  const prepared = await buildEditCandidates(input, tools.operationId);
  const context = await tools.loadContext(
    collectLedgerMutationAccountIds(prepared.candidateIntent)
  );
  const normalizedPrimary = canonicalizeTransactionAccounts(prepared.candidatePrimary, context);
  const normalizedLinked = prepared.candidateLinked
    ? canonicalizeTransactionAccounts(prepared.candidateLinked, context)
    : null;

  validateEditCandidates({
    oldData: prepared.oldData,
    oldLinked: prepared.oldLinked,
    normalizedPrimary,
    normalizedLinked,
    accounts: context.accounts,
  });

  const { debtRef, debtUpdate } = await loadEditDebtPatch(
    userId,
    prepared.oldData,
    prepared.candidatePrimary
  );
  const after = [normalizedPrimary, ...(normalizedLinked ? [normalizedLinked] : [])];
  const intent = { ...prepared.candidateIntent, after };
  const creditChanges = planCreditAuthorityChanges(intent, context);
  const primaryWrite = buildPrimaryWritePayload(
    prepared.requestedUpdates,
    normalizedPrimary,
    prepared.auditUpdates
  );
  const linkedWrite = stripUndefined({
    ...prepared.counterpartUpdates,
    ...prepared.auditUpdates,
  });

  return {
    intent,
    context,
    writeCount: after.length + creditChanges.length + (debtUpdate ? 1 : 0),
    stage: (batch) => {
      batch.update(doc(db, `users/${userId}/transactions`, id), primaryWrite);
      if (debtRef && debtUpdate) {
        batch.update(debtRef, {
          ...debtUpdate,
          settledAt: debtUpdate.settledAt ?? deleteField(),
        });
      }
      if (normalizedLinked) {
        batch.update(
          doc(db, `users/${userId}/transactions`, normalizedLinked.id!),
          linkedWrite
        );
      }
      stageCreditAuthorityUpdates(batch, userId, creditChanges);
    },
    result: after,
  };
};

const tryRecoverAppliedEdit = async (
  lookup: AppliedEditLookup
): Promise<Transaction | null> => {
  if (!lookup.callerOperationId) return null;
  try {
    return await loadAppliedEdit(lookup);
  } catch {
    // Conservar el error original; el siguiente intento vuelve a validar.
    return null;
  }
};

export async function executeUpdateTransaction(
  userId: string,
  id: string,
  updates: Partial<Transaction>
): Promise<void> {
  assertOnlineWrite();
  const validation = validateTransactionUpdate(updates);
  if (!validation.isValid) {
    const errorMessage = validation.errors.map(e => e.message).join(', ');
    throw new Error(`Validación fallida: ${errorMessage}`);
  }

  const cleanUpdates = stripUndefined(updates);
  const callerOperationId = cleanUpdates.operationId
    ? validateLedgerMutationOperationId(cleanUpdates.operationId)
    : undefined;
  const requestedMutationSource = cleanUpdates.mutationSource;
  const lookup: AppliedEditLookup = {
    userId,
    id,
    callerOperationId,
    cleanUpdates: cleanUpdates as Record<string, unknown>,
  };

  try {
    const alreadyApplied = await loadAppliedEdit(lookup);
    if (alreadyApplied) {
      publishUpdatedTransactions(userId, [alreadyApplied]);
      return;
    }

    const updatedTransactions = await executeAuthenticatedLedgerMutation(
      userId,
      (tools) => prepareUpdateMutation({
        userId,
        id,
        cleanUpdates: cleanUpdates as Record<string, unknown>,
        requestedMutationSource,
      }, tools),
      { operationId: callerOperationId }
    );
    publishUpdatedTransactions(userId, updatedTransactions);
  } catch (error) {
    const recovered = await tryRecoverAppliedEdit(lookup);
    if (recovered) {
      publishUpdatedTransactions(userId, [recovered]);
      return;
    }
    logger.error('Firestore error updating transaction:', error);
    if (error instanceof LedgerMutationValidationError) throw error;
    throw new Error('Error al actualizar la transacción. Por favor intenta de nuevo.');
  }
}
