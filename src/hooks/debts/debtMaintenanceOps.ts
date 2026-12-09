import {
  collection,
  deleteField,
  doc,
  getDocFromServer,
  getDocsFromServer,
  increment,
  query,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../../lib/firebaseDb';
import type { Account, Debt, Transaction } from '../../types/finance';
import { getCreditAuthorityState } from '../../utils/creditAuthority';
import { creditDeltasByAccount } from '../../utils/creditDeltas';
import { buildDebtAccountReassignmentPlan } from '../../utils/debtAccountReassignment';
import {
  checkNetworkConnection,
  safeFirestoreOperation,
  stripUndefined,
} from '../../utils/firestoreHelpers';
import { generateId, roundMoney } from '../../utils/formatters';
import {
  acquireAccountOperationLock,
  assertAtomicBatchCapacity,
  createAccountOperationId,
  createAccountOperationRelease,
  releaseAccountOperationLock,
  renewAccountOperationLock,
} from '../firestore/accountOrchestration';
import { publishTransactionCacheMutation } from '../firestore/transactionPaginationCache';
import type { MutateGuestLedgerFn } from './debtReceipts';

const CLEARABLE_PAYMENT_FIELDS = [
  'expectedPaymentDay',
  'nextPaymentDate',
  'isRecurringPayment',
  'recurringPaymentAmount',
  'nextInterestDate',
] as const;

export async function executeUpdateDebt(input: {
  userId: string | null;
  id: string;
  updates: Partial<Debt>;
  mutateGuestLedger: MutateGuestLedgerFn;
}): Promise<void> {
  const { userId, id, updates, mutateGuestLedger } = input;
  if (Object.prototype.hasOwnProperty.call(updates, 'originalAmount')) {
    throw new Error('Usa la acción de ajustar el saldo para cambiar el principal del préstamo.');
  }
  if (Object.prototype.hasOwnProperty.call(updates, 'accountId')) {
    throw new Error('Usa la acción de reasignar cuenta para cambiar la cuenta del préstamo.');
  }

  if (userId) {
    if (!checkNetworkConnection()) throw new Error('Sin conexión a internet');
    const cleanUpdates = stripUndefined(updates);
    const deletedPaymentFields = Object.fromEntries(
      CLEARABLE_PAYMENT_FIELDS
        .filter(field => (
          Object.prototype.hasOwnProperty.call(updates, field) && updates[field] === undefined
        ))
        .map(field => [field, deleteField()])
    );
    await safeFirestoreOperation(
      () => updateDoc(doc(db, `users/${userId}/debts`, id), {
        ...cleanUpdates,
        ...deletedPaymentFields,
      }),
      'updateDebt',
      { maxRetries: 2, retryRecoverableErrors: true }
    );
    return;
  }

  await mutateGuestLedger(draft => {
    if (!draft.debts.some(debt => debt.id === id)) {
      throw new Error('Préstamo no encontrado');
    }
    draft.debts = draft.debts.map(debt => {
      if (debt.id !== id) return debt;
      const nextDebt = { ...debt, ...updates };
      for (const key of Object.keys(updates) as Array<keyof Debt>) {
        if (updates[key] === undefined) delete nextDebt[key];
      }
      return nextDebt;
    });
  }, { operationId: `guest-update-debt:${id}:${generateId()}` });
}

const computeValidatedDeleteCreditReversals = (
  linkedTransactions: Transaction[],
  serverAccounts: Account[]
): Array<[string, number]> => {
  const revertByAccount = new Map<string, number>();
  linkedTransactions.forEach(transaction => {
    for (const [accountId, delta] of creditDeltasByAccount(transaction, serverAccounts)) {
      revertByAccount.set(accountId, (revertByAccount.get(accountId) ?? 0) + delta);
    }
  });
  const accountUpdates = Array.from(revertByAccount.entries()).filter(([, delta]) => delta !== 0);

  accountUpdates.forEach(([accountId, delta]) => {
    const account = serverAccounts.find(candidate => candidate.id === accountId);
    const authority = getCreditAuthorityState(account);
    if (!account || !authority.ready || authority.usedCredit === null) {
      throw new Error(
        `La tarjeta ${account?.name ?? accountId} requiere reconciliación antes de eliminar esta deuda.`
      );
    }
    const resultingAuthority = getCreditAuthorityState({
      type: 'credit',
      usedCredit: roundMoney(authority.usedCredit - delta),
    });
    if (!resultingAuthority.ready) {
      throw new Error(
        `Eliminar esta deuda dejaría una autoridad inválida en ${account.name}; requiere reconciliación.`
      );
    }
  });
  return accountUpdates;
};

async function runLockedDeleteDebt(userId: string, id: string): Promise<void> {
  const operationId = createAccountOperationId('delete-debt');
  let committed = false;

  try {
    await acquireAccountOperationLock(userId, operationId, 'delete-debt');
    const txCollection = collection(db, `users/${userId}/transactions`);
    const debtRef = doc(db, `users/${userId}/debts`, id);
    const accountCollection = collection(db, `users/${userId}/accounts`);
    const [linkedSnapshot, debtSnapshot, accountSnapshot] = await Promise.all([
      getDocsFromServer(query(txCollection, where('debtId', '==', id))),
      getDocFromServer(debtRef),
      getDocsFromServer(accountCollection),
    ]);

    if (!debtSnapshot.exists()) {
      throw new Error('La deuda cambió o ya no existe. Actualiza e intenta de nuevo.');
    }

    const serverAccounts = accountSnapshot.docs.map(accountDoc => ({
      id: accountDoc.id,
      ...(accountDoc.data() as Omit<Account, 'id'>),
    } as Account));
    const linkedTransactions = linkedSnapshot.docs.map(transactionDoc => ({
      id: transactionDoc.id,
      ...(transactionDoc.data() as Omit<Transaction, 'id'>),
    } as Transaction));

    const accountUpdates = computeValidatedDeleteCreditReversals(
      linkedTransactions,
      serverAccounts
    );
    assertAtomicBatchCapacity(
      'eliminar esta deuda',
      linkedTransactions.length + accountUpdates.length + 2
    );
    await renewAccountOperationLock(userId, operationId, 'delete-debt');

    const batch = writeBatch(db);
    linkedTransactions.forEach(transaction => {
      batch.delete(doc(db, `users/${userId}/transactions`, transaction.id!));
    });
    accountUpdates.forEach(([accountId, delta]) => {
      batch.update(doc(db, `users/${userId}/accounts`, accountId), {
        usedCredit: increment(-delta),
      });
    });
    batch.delete(debtRef);
    batch.set(
      doc(db, 'users', userId),
      createAccountOperationRelease(operationId, 'delete-debt'),
      { mergeFields: ['accountOperationLock'] }
    );
    await batch.commit();
    committed = true;

    if (linkedTransactions.length > 0) {
      publishTransactionCacheMutation({
        userId,
        type: 'delete',
        transactionIds: linkedTransactions.map(transaction => transaction.id!),
      });
    }
  } finally {
    if (!committed) {
      await releaseAccountOperationLock(userId, operationId, 'delete-debt').catch(() => undefined);
    }
  }
}

export async function executeDeleteDebt(input: {
  userId: string | null;
  id: string;
  mutateGuestLedger: MutateGuestLedgerFn;
}): Promise<void> {
  const { userId, id, mutateGuestLedger } = input;
  if (userId) {
    if (!checkNetworkConnection()) throw new Error('Sin conexión a internet');
    await safeFirestoreOperation(() => runLockedDeleteDebt(userId, id), 'deleteDebt', {
      maxRetries: 2,
    });
    return;
  }

  await mutateGuestLedger(draft => {
    draft.transactions = draft.transactions.filter(transaction => transaction.debtId !== id);
    draft.debts = draft.debts.filter(debt => debt.id !== id);
  }, { operationId: `guest-delete-debt:${id}` });
}

async function commitReassignDebtBatch(input: {
  userId: string;
  debtRef: ReturnType<typeof doc>;
  nextAccountId?: string;
  operationId: string;
  plan: ReturnType<typeof buildDebtAccountReassignmentPlan>;
}): Promise<void> {
  const { userId, debtRef, nextAccountId, operationId, plan } = input;
  const batch = writeBatch(db);
  batch.update(debtRef, { accountId: nextAccountId ?? deleteField() });
  if (plan.principal) {
    const principalRef = doc(db, `users/${userId}/transactions`, plan.principal.before.id!);
    if (plan.principal.after) {
      batch.update(principalRef, { accountId: plan.principal.after.accountId });
    } else {
      batch.delete(principalRef);
    }
  }
  plan.creditAdjustments.forEach(adjustment => {
    batch.update(doc(db, `users/${userId}/accounts`, adjustment.accountId), {
      usedCredit: increment(adjustment.delta),
    });
  });
  batch.set(
    doc(db, 'users', userId),
    createAccountOperationRelease(operationId, 'reassign-debt-account'),
    { mergeFields: ['accountOperationLock'] }
  );
  await batch.commit();

  if (plan.principal?.after) {
    publishTransactionCacheMutation({
      userId,
      type: 'update',
      transactions: [plan.principal.after],
    });
  } else if (plan.principal) {
    publishTransactionCacheMutation({
      userId,
      type: 'delete',
      transactionIds: [plan.principal.before.id!],
    });
  }
}

async function runLockedReassignDebtAccount(
  userId: string,
  debtId: string,
  nextAccountId?: string
): Promise<void> {
  const operationId = createAccountOperationId('reassign-debt-account');
  let committed = false;

  try {
    await acquireAccountOperationLock(userId, operationId, 'reassign-debt-account');
    const debtRef = doc(db, `users/${userId}/debts`, debtId);
    const linkedQuery = query(
      collection(db, `users/${userId}/transactions`),
      where('debtId', '==', debtId)
    );
    const [debtSnapshot, linkedSnapshot, accountSnapshot] = await Promise.all([
      getDocFromServer(debtRef),
      getDocsFromServer(linkedQuery),
      getDocsFromServer(collection(db, `users/${userId}/accounts`)),
    ]);
    if (!debtSnapshot.exists()) {
      throw new Error('El préstamo cambió o ya no existe. Actualiza e intenta de nuevo.');
    }

    const persistedDebt = { ...(debtSnapshot.data() as Omit<Debt, 'id'>), id: debtId } as Debt;
    const linkedTransactions = linkedSnapshot.docs.map(transactionDoc => ({
      ...(transactionDoc.data() as Omit<Transaction, 'id'>),
      id: transactionDoc.id,
    } as Transaction));
    const serverAccounts = accountSnapshot.docs.map(accountDoc => ({
      ...(accountDoc.data() as Omit<Account, 'id'>),
      id: accountDoc.id,
    } as Account));

    const plan = buildDebtAccountReassignmentPlan(
      persistedDebt,
      linkedTransactions,
      serverAccounts,
      nextAccountId
    );
    assertAtomicBatchCapacity(
      'cambiar la cuenta de este préstamo',
      1 + (plan.principal ? 1 : 0) + plan.creditAdjustments.length + 1
    );
    await renewAccountOperationLock(userId, operationId, 'reassign-debt-account');
    await commitReassignDebtBatch({ userId, debtRef, nextAccountId, operationId, plan });
    committed = true;
  } finally {
    if (!committed) {
      await releaseAccountOperationLock(userId, operationId, 'reassign-debt-account')
        .catch(() => undefined);
    }
  }
}

export async function executeReassignDebtAccount(input: {
  userId: string | null;
  debtId: string;
  nextAccountId?: string;
  mutateGuestLedger: MutateGuestLedgerFn;
}): Promise<void> {
  const { userId, debtId, nextAccountId, mutateGuestLedger } = input;
  if (userId) {
    if (!checkNetworkConnection()) throw new Error('Sin conexión a internet');
    await safeFirestoreOperation(
      () => runLockedReassignDebtAccount(userId, debtId, nextAccountId),
      'reassignDebtAccount',
      { maxRetries: 2 }
    );
    return;
  }

  await mutateGuestLedger(draft => {
    const debt = draft.debts.find(candidate => candidate.id === debtId);
    if (!debt) throw new Error('Préstamo no encontrado');
    const linkedTransactions = draft.transactions.filter(
      transaction => transaction.debtId === debtId
    );
    const plan = buildDebtAccountReassignmentPlan(
      debt,
      linkedTransactions,
      draft.accounts,
      nextAccountId
    );
    draft.debts = draft.debts.map(candidate => (
      candidate.id === debtId ? { ...candidate, accountId: nextAccountId } : candidate
    ));
    const principal = plan.principal;
    if (principal?.after) {
      draft.transactions = draft.transactions.map(transaction => (
        transaction.id === principal.before.id ? principal.after! : transaction
      ));
    } else if (principal) {
      draft.transactions = draft.transactions.filter(
        transaction => transaction.id !== principal.before.id
      );
    }
  }, {
    operationId: `guest-reassign-debt:${debtId}:${nextAccountId ?? 'none'}:${generateId()}`,
  });
}
