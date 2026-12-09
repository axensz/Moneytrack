import {
  collection,
  deleteField,
  doc,
  getDocFromServer,
  getDocsFromServer,
  query,
  where,
  writeBatch,
  type CollectionReference,
} from 'firebase/firestore';
import { db } from '../../../lib/firebaseDb';
import type { Account, Transaction } from '../../../types/finance';
import { getAccountReferenceIds } from '../../../utils/accountTransactions';
import { getCreditAuthorityState } from '../../../utils/creditAuthority';
import { creditDeltasByAccount, reconcileUsedCredit } from '../../../utils/creditDeltas';
import { validateLinkedCreditPaymentPair } from '../../../utils/creditPaymentPairs';
import { checkNetworkConnection, safeFirestoreOperation } from '../../../utils/firestoreHelpers';
import { publishTransactionCacheMutation } from '../transactionPaginationCache';
import {
  assertAtomicBatchCapacity,
  createAccountOperationRelease,
  loadServerAccounts,
  queryDocIdsByAccountReferences,
  renewAccountOperationLock,
  runWithAccountOperationLock,
} from './accountOperationLocks';

async function loadTransactionsToDelete(
  userId: string,
  targetReferenceIds: readonly string[],
  currentAccounts: readonly Account[]
): Promise<Map<string, Transaction>> {
  const txCollection = collection(db, `users/${userId}/transactions`);
  const txDeletes = new Map<string, Transaction>();
  const transactionSnapshots = await Promise.all(
    targetReferenceIds.flatMap(referenceId => [
      getDocsFromServer(query(txCollection, where('accountId', '==', referenceId))),
      getDocsFromServer(query(txCollection, where('toAccountId', '==', referenceId))),
    ])
  );
  transactionSnapshots.forEach(snapshot => {
    snapshot.docs.forEach(document => {
      txDeletes.set(document.id, { id: document.id, ...(document.data() as Transaction) });
    });
  });

  const linkedIds = Array.from(new Set(
    Array.from(txDeletes.values())
      .map(transaction => transaction.linkedTransactionId)
      .filter((value): value is string => value !== undefined && !txDeletes.has(value))
  ));
  const linkedSnaps = await Promise.all(
    linkedIds.map(linkedId =>
      getDocFromServer(doc(db, `users/${userId}/transactions`, linkedId))
    )
  );
  const fetchedLinked = new Map<string, Transaction>();
  linkedSnaps.forEach((snap, index) => {
    if (!snap.exists()) return;
    const linkedId = linkedIds[index];
    fetchedLinked.set(linkedId, { id: linkedId, ...(snap.data() as Transaction) });
  });

  for (const transaction of Array.from(txDeletes.values())) {
    if (!transaction.linkedTransactionId) continue;
    const linked = txDeletes.get(transaction.linkedTransactionId)
      ?? fetchedLinked.get(transaction.linkedTransactionId);
    const pair = validateLinkedCreditPaymentPair(transaction, linked, currentAccounts);
    if (!pair.valid) {
      throw new Error(
        `El vínculo de pago ${transaction.id} requiere reconciliación (${pair.reason}).`
      );
    }
  }
  fetchedLinked.forEach((transaction, linkedId) => {
    txDeletes.set(linkedId, transaction);
  });

  return txDeletes;
}

async function reconcileCardAfterDelete(input: {
  userId: string;
  cardId: string;
  txCollection: CollectionReference;
  txDeletes: ReadonlyMap<string, Transaction>;
}): Promise<number | null> {
  const { userId, cardId, txCollection, txDeletes } = input;
  const cardSnap = await getDocFromServer(doc(db, `users/${userId}/accounts`, cardId));
  if (!cardSnap.exists()) return null;

  const cardAccount = { id: cardId, ...(cardSnap.data() as Omit<Account, 'id'>) } as Account;
  if (!getCreditAuthorityState(cardAccount).ready) {
    throw new Error(
      `La tarjeta ${cardAccount.name} requiere reconciliación antes de eliminar esta cuenta.`
    );
  }
  const referenceIds = getAccountReferenceIds(cardAccount);
  const snapshots = await Promise.all(
    referenceIds.flatMap(refId => [
      getDocsFromServer(query(txCollection, where('accountId', '==', refId))),
      getDocsFromServer(query(txCollection, where('toAccountId', '==', refId))),
    ])
  );
  const survivors = new Map<string, Transaction>();
  snapshots.forEach(snapshot => {
    snapshot.docs.forEach(snap => {
      if (!txDeletes.has(snap.id)) {
        survivors.set(snap.id, { id: snap.id, ...(snap.data() as Transaction) });
      }
    });
  });

  return reconcileUsedCredit(referenceIds, Array.from(survivors.values()));
}

async function buildAccountUpdatesForDelete(input: {
  userId: string;
  deletedAccountId: string;
  txDeletes: ReadonlyMap<string, Transaction>;
  currentAccounts: Account[];
}): Promise<Map<string, Record<string, unknown>>> {
  const { userId, deletedAccountId, txDeletes, currentAccounts } = input;
  const affectedCardIds = new Set<string>();
  for (const tx of txDeletes.values()) {
    for (const accId of creditDeltasByAccount(tx, currentAccounts).keys()) {
      if (accId !== deletedAccountId) affectedCardIds.add(accId);
    }
  }

  // #23: las TC asociadas no se borran; se limpia su bankAccountId para
  // que no queden huérfanas al eliminar la cuenta bancaria.
  const accountUpdates = new Map<string, Record<string, unknown>>();
  currentAccounts
    .filter(account => (
      account.type === 'credit'
      && account.bankAccountId === deletedAccountId
      && account.id
      && account.id !== deletedAccountId
    ))
    .forEach(account => {
      accountUpdates.set(account.id!, { bankAccountId: deleteField() });
    });

  const txCollection = collection(db, `users/${userId}/transactions`);
  for (const cardId of affectedCardIds) {
    const usedCredit = await reconcileCardAfterDelete({
      userId, cardId, txCollection, txDeletes,
    });
    if (usedCredit !== null) {
      accountUpdates.set(cardId, { ...accountUpdates.get(cardId), usedCredit });
    }
  }
  return accountUpdates;
}

/**
 * Cascade delete de una cuenta (autenticado): borra la cuenta + sus
 * transacciones/recurrentes/deudas vinculadas en un único writeBatch atómico y
 * RECONCILIA el usedCredit de las TC afectadas recomputándolo desde los
 * sobrevivientes (SET idempotente).
 */
export async function deleteAccountCascade(
  userId: string,
  id: string,
  options: { preserveTransactions?: boolean; allowDefaultDelete?: boolean } = {}
): Promise<void> {
  if (!checkNetworkConnection()) {
    throw new Error('Sin conexión a internet');
  }

  await safeFirestoreOperation(
    () => runWithAccountOperationLock(userId, 'delete-account', async (operationId, markCommitted) => {
      const currentAccounts = await loadServerAccounts(userId);
      const currentTarget = currentAccounts.find(account => account.id === id);
      if (currentTarget?.isDefault && !options.allowDefaultDelete) {
        throw new Error('No puedes eliminar la cuenta por defecto');
      }

      const targetReferenceIds = currentTarget ? getAccountReferenceIds(currentTarget) : [id];
      const [recurringIds, debtIds, instrumentIds] = await Promise.all([
        queryDocIdsByAccountReferences(collection(db, `users/${userId}/recurringPayments`), targetReferenceIds),
        queryDocIdsByAccountReferences(collection(db, `users/${userId}/debts`), targetReferenceIds),
        queryDocIdsByAccountReferences(collection(db, `users/${userId}/paymentInstruments`), targetReferenceIds),
      ]);

      const txDeletes = options.preserveTransactions
        ? new Map<string, Transaction>()
        : await loadTransactionsToDelete(userId, targetReferenceIds, currentAccounts);

      const accountUpdates = await buildAccountUpdatesForDelete({
        userId,
        deletedAccountId: id,
        txDeletes,
        currentAccounts,
      });

      const allDeletes = [
        ...Array.from(txDeletes.keys()).map(txId => doc(db, `users/${userId}/transactions`, txId)),
        ...recurringIds.map(rId => doc(db, `users/${userId}/recurringPayments`, rId)),
        ...debtIds.map(dId => doc(db, `users/${userId}/debts`, dId)),
        ...instrumentIds.map(instId => doc(db, `users/${userId}/paymentInstruments`, instId)),
      ];

      assertAtomicBatchCapacity('eliminar esta cuenta', allDeletes.length + accountUpdates.size + 2);
      await renewAccountOperationLock(userId, operationId, 'delete-account');

      const batch = writeBatch(db);
      allDeletes.forEach(ref => batch.delete(ref));
      accountUpdates.forEach((data, cardId) => {
        batch.update(doc(db, `users/${userId}/accounts`, cardId), data);
      });
      batch.delete(doc(db, `users/${userId}/accounts`, id));
      batch.set(
        doc(db, 'users', userId),
        createAccountOperationRelease(operationId, 'delete-account'),
        { mergeFields: ['accountOperationLock'] }
      );
      await batch.commit();
      markCommitted();

      const deletedTransactionIds = Array.from(txDeletes.keys());
      if (deletedTransactionIds.length > 0) {
        publishTransactionCacheMutation({
          userId,
          type: 'delete',
          transactionIds: deletedTransactionIds,
        });
      }
    }),
    'deleteAccount',
    { maxRetries: 2 }
  );
}
