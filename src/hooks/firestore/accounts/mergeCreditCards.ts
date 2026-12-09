import {
  collection,
  doc,
  getDocsFromServer,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../../../lib/firebaseDb';
import { RULE_SAFE_COMPLEX_WRITE_LIMIT } from '../../../config/firestoreLimits';
import type { Account, Transaction } from '../../../types/finance';
import { getAccountReferenceIds } from '../../../utils/accountTransactions';
import { buildBalanceTargetAdjustment } from '../../../utils/balanceTargetAdjustment';
import { reconcileUsedCredit } from '../../../utils/creditDeltas';
import {
  checkNetworkConnection,
  safeFirestoreOperation,
  stripUndefined,
} from '../../../utils/firestoreHelpers';
import { publishTransactionCacheMutation } from '../transactionPaginationCache';
import {
  assertAtomicBatchCapacity,
  createAccountOperationRelease,
  loadServerAccounts,
  queryDocIdsByAccountReferences,
  renewAccountOperationLock,
  runWithAccountOperationLock,
  type BatchOperation,
} from './accountOperationLocks';
import {
  validateMergeParticipants,
  type MergeCreditCardsPlan,
} from './mergeCreditCardsValidation';

export type { MergeCreditCardsPlan };

async function loadAndRewriteMergeTransactions(input: {
  userId: string;
  destinationId: string;
  sourceReferenceIds: ReadonlySet<string>;
  allReferenceIds: readonly string[];
}) {
  const { userId, destinationId, sourceReferenceIds, allReferenceIds } = input;
  const txCollection = collection(db, `users/${userId}/transactions`);
  const snapshots = await Promise.all(
    allReferenceIds.flatMap(refId => [
      getDocsFromServer(query(txCollection, where('accountId', '==', refId))),
      getDocsFromServer(query(txCollection, where('toAccountId', '==', refId))),
    ])
  );
  const relevantTransactions = new Map<string, Transaction>();
  snapshots.forEach(snapshot => {
    snapshot.docs.forEach(snap => {
      relevantTransactions.set(snap.id, { id: snap.id, ...(snap.data() as Transaction) });
    });
  });

  const txUpdates = new Map<string, Record<string, unknown>>();
  const rewrittenTransactions: Transaction[] = [];
  const updatedTransactionsForCache: Transaction[] = [];
  relevantTransactions.forEach(transaction => {
    const updates: Record<string, unknown> = {};
    if (sourceReferenceIds.has(transaction.accountId)) updates.accountId = destinationId;
    if (transaction.toAccountId && sourceReferenceIds.has(transaction.toAccountId)) {
      updates.toAccountId = destinationId;
    }
    const rewritten = { ...transaction, ...updates } as Transaction;
    if (Object.keys(updates).length > 0) {
      txUpdates.set(transaction.id!, updates);
      updatedTransactionsForCache.push(rewritten);
    }
    rewrittenTransactions.push(rewritten);
  });

  return { txUpdates, rewrittenTransactions, updatedTransactionsForCache };
}

function buildDesiredDebtAdjustment(input: {
  userId: string;
  destinationId: string;
  effectiveDestinationAccount: Account;
  destinationReferenceIds: string[];
  rewrittenTransactions: Transaction[];
  desiredDebt?: number;
  operationId: string;
}) {
  const {
    userId, destinationId, effectiveDestinationAccount,
    destinationReferenceIds, rewrittenTransactions, desiredDebt, operationId,
  } = input;
  const reconciledUsedCredit = reconcileUsedCredit(destinationReferenceIds, rewrittenTransactions);
  const txCollection = collection(db, `users/${userId}/transactions`);
  const adjustmentRef = desiredDebt === undefined ? null : doc(txCollection);
  const desiredDebtAdjustment = desiredDebt === undefined || !adjustmentRef
    ? null
    : buildBalanceTargetAdjustment({
        account: { ...effectiveDestinationAccount, id: destinationId, usedCredit: reconciledUsedCredit },
        currentValue: reconciledUsedCredit,
        targetBalance: desiredDebt,
        operationId,
        transactionId: adjustmentRef.id,
      });
  const finalUsedCredit = desiredDebtAdjustment?.targetBalance ?? reconciledUsedCredit;

  if (desiredDebtAdjustment) {
    const verifiedTarget = reconcileUsedCredit(
      destinationReferenceIds,
      [...rewrittenTransactions, desiredDebtAdjustment]
    );
    if (verifiedTarget !== finalUsedCredit) {
      throw new Error('El ajuste de la fusión no coincide con la deuda objetivo');
    }
  }
  return { adjustmentRef, desiredDebtAdjustment, finalUsedCredit };
}

function appendMergeEntityOperations(input: {
  userId: string;
  destinationId: string;
  operations: BatchOperation[];
  txUpdates: ReadonlyMap<string, Record<string, unknown>>;
  recurringIds: readonly string[];
  debtIds: readonly string[];
  instrumentIds: readonly string[];
  uniqueSourceIds: readonly string[];
}): void {
  const {
    userId, destinationId, operations, txUpdates,
    recurringIds, debtIds, instrumentIds, uniqueSourceIds,
  } = input;
  txUpdates.forEach((updates, transactionId) => {
    operations.push({
      type: 'update',
      ref: doc(db, `users/${userId}/transactions`, transactionId),
      data: updates,
    });
  });
  recurringIds.forEach(paymentId => {
    operations.push({
      type: 'update',
      ref: doc(db, `users/${userId}/recurringPayments`, paymentId),
      data: { accountId: destinationId },
    });
  });
  debtIds.forEach(debtId => {
    operations.push({
      type: 'update',
      ref: doc(db, `users/${userId}/debts`, debtId),
      data: { accountId: destinationId },
    });
  });
  instrumentIds.forEach(instrumentId => {
    operations.push({
      type: 'update',
      ref: doc(db, `users/${userId}/paymentInstruments`, instrumentId),
      data: { accountId: destinationId, updatedAt: serverTimestamp() },
    });
  });
  uniqueSourceIds.forEach(sourceId => {
    operations.push({
      type: 'delete',
      ref: doc(db, `users/${userId}/accounts`, sourceId),
    });
  });
}

async function commitMergeOperations(
  userId: string,
  operationId: string,
  operations: readonly BatchOperation[]
): Promise<void> {
  assertAtomicBatchCapacity(
    'unificar estas tarjetas',
    operations.length + 1,
    RULE_SAFE_COMPLEX_WRITE_LIMIT
  );
  await renewAccountOperationLock(userId, operationId, 'merge-credit-cards');

  const batch = writeBatch(db);
  operations.forEach(operation => {
    if (operation.type === 'delete') batch.delete(operation.ref);
    else if (operation.type === 'set') batch.set(operation.ref, operation.data ?? {});
    else batch.update(operation.ref, operation.data ?? {});
  });
  batch.set(
    doc(db, 'users', userId),
    createAccountOperationRelease(operationId, 'merge-credit-cards'),
    { mergeFields: ['accountOperationLock'] }
  );
  await batch.commit();
}

async function executeLockedCreditCardMerge(
  userId: string,
  plan: MergeCreditCardsPlan,
  operationId: string,
  markCommitted: () => void
): Promise<void> {
  const { destinationId, destinationAccount, uniqueSourceIds, desiredDebt } = plan;
  const currentAccounts = await loadServerAccounts(userId);
  const { resolvedSourceAccounts, currentExistingDestination, effectiveDestinationAccount } =
    validateMergeParticipants(currentAccounts, plan);

  const sourceIdSet = new Set(uniqueSourceIds);
  const makeDestinationDefault = Boolean(currentExistingDestination?.isDefault)
    || resolvedSourceAccounts.some(account => account.isDefault)
    || (!currentExistingDestination && Boolean(destinationAccount.isDefault));
  const operations: BatchOperation[] = makeDestinationDefault
    ? currentAccounts
        .filter(a => a.id && a.id !== destinationId && !sourceIdSet.has(a.id) && a.isDefault)
        .map(a => ({
          type: 'update' as const,
          ref: doc(db, `users/${userId}/accounts`, a.id!),
          data: { isDefault: false },
        }))
    : [];

  const sourceReferenceIds = new Set([
    ...resolvedSourceAccounts.flatMap(getAccountReferenceIds),
    ...uniqueSourceIds,
  ]);
  const destinationReferenceIds = Array.from(new Set([
    ...getAccountReferenceIds(effectiveDestinationAccount),
    ...(currentExistingDestination ? getAccountReferenceIds(currentExistingDestination) : []),
  ]));
  const allReferenceIds = Array.from(new Set([...destinationReferenceIds, ...sourceReferenceIds]));
  const sourceRefList = Array.from(sourceReferenceIds);

  const [txResult, recurringIds, debtIds, instrumentIds] = await Promise.all([
    loadAndRewriteMergeTransactions({ userId, destinationId, sourceReferenceIds, allReferenceIds }),
    queryDocIdsByAccountReferences(collection(db, `users/${userId}/recurringPayments`), sourceRefList),
    queryDocIdsByAccountReferences(collection(db, `users/${userId}/debts`), sourceRefList),
    queryDocIdsByAccountReferences(collection(db, `users/${userId}/paymentInstruments`), sourceRefList),
  ]);

  const { adjustmentRef, desiredDebtAdjustment, finalUsedCredit } = buildDesiredDebtAdjustment({
    userId, destinationId, effectiveDestinationAccount, destinationReferenceIds,
    rewrittenTransactions: txResult.rewrittenTransactions, desiredDebt, operationId,
  });

  operations.unshift({
    type: currentExistingDestination ? 'update' : 'set',
    ref: doc(db, `users/${userId}/accounts`, destinationId),
    data: stripUndefined({
      ...effectiveDestinationAccount,
      id: undefined,
      isDefault: makeDestinationDefault,
      mergedAccountIds: allReferenceIds.filter(refId => refId !== destinationId),
      usedCredit: finalUsedCredit,
    } as Record<string, unknown>),
  });

  appendMergeEntityOperations({
    userId, destinationId, operations, txUpdates: txResult.txUpdates,
    recurringIds, debtIds, instrumentIds, uniqueSourceIds,
  });
  if (adjustmentRef && desiredDebtAdjustment) {
    const persistedAdjustment = { ...desiredDebtAdjustment };
    delete persistedAdjustment.id;
    operations.push({ type: 'set', ref: adjustmentRef, data: persistedAdjustment });
    txResult.updatedTransactionsForCache.push(desiredDebtAdjustment);
  }

  await commitMergeOperations(userId, operationId, operations);
  markCommitted();

  if (txResult.updatedTransactionsForCache.length > 0) {
    publishTransactionCacheMutation({
      userId,
      type: 'update',
      transactions: txResult.updatedTransactionsForCache,
    });
  }
}

/**
 * Fusión de TC (autenticado): upsert del destino con el usedCredit consolidado,
 * reapunta tx/recurring/debts/instrumentos de los orígenes al destino y borra
 * los orígenes en un único writeBatch atómico.
 */
export async function mergeCreditCardsOrchestrated(
  userId: string,
  plan: MergeCreditCardsPlan
): Promise<void> {
  if (!checkNetworkConnection()) throw new Error('Sin conexión a internet');

  await safeFirestoreOperation(
    () => runWithAccountOperationLock(
      userId,
      'merge-credit-cards',
      (operationId, markCommitted) =>
        executeLockedCreditCardMerge(userId, plan, operationId, markCommitted)
    ),
    'mergeCreditCards',
    { maxRetries: 2 }
  );
}
