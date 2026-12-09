import { collection, doc, getDocFromServer } from 'firebase/firestore';
import { db } from '../../lib/firebaseDb';
import { LOAN_CATEGORY } from '../../config/constants';
import type { Debt, Transaction } from '../../types/finance';
import {
  debtFromPrincipalTransaction,
  initializeMonthlyDebtInterest,
} from '../../utils/debtInterest';
import {
  checkNetworkConnection,
  safeFirestoreOperation,
  stripUndefined,
} from '../../utils/firestoreHelpers';
import { generateId } from '../../utils/formatters';
import { normalizeLedgerAmount } from '../../utils/ledgerMutation';
import { createAccountOperationId } from '../firestore/accountOrchestration';
import {
  executeAuthenticatedLedgerMutation,
  loadServerLedgerTransaction,
  planCreditAuthorityChanges,
} from '../firestore/ledgerMutationOrchestration';
import { publishTransactionCacheMutation } from '../firestore/transactionPaginationCache';
import {
  assertGuestDebtLedgerMutation,
  loadCommittedDebtTransaction,
  stageDebtCreditChanges,
  validateDebtAmounts,
  type MutateGuestLedgerFn,
} from './debtReceipts';

const buildCardInterestFields = (
  debt: Omit<Debt, 'id' | 'createdAt'>,
  originalAmount: number
) => (
  debt.interestMode === 'card' && debt.interestAccrual !== 'monthly'
    ? {
        hasInterest: (debt.totalInterestAmount ?? 0) > 0,
        totalInterestAmount: debt.totalInterestAmount ?? 0,
        interestRate: debt.interestRate ?? 0,
        installments: debt.installments ?? 1,
        monthlyInstallmentAmount: debt.monthlyInstallmentAmount ?? originalAmount,
      }
    : {}
);

const buildPrincipalTransactionDraft = (input: {
  debt: Omit<Debt, 'id' | 'createdAt'>;
  debtId: string;
  originalAmount: number;
  createdAt: Date;
  operationId: string;
}): Omit<Transaction, 'id' | 'createdAt'> | null => {
  const { debt, debtId, originalAmount, createdAt, operationId } = input;
  if (!debt.accountId) return null;
  const isLent = debt.type === 'lent';
  return {
    type: isLent ? 'expense' : 'income',
    amount: originalAmount,
    category: LOAN_CATEGORY,
    description: isLent ? `Préstamo a ${debt.personName}` : `Préstamo de ${debt.personName}`,
    date: createdAt,
    paid: true,
    accountId: debt.accountId,
    debtId,
    operationId,
    mutationKind: 'create',
    mutationSource: 'debt',
    ...buildCardInterestFields(debt, originalAmount),
  };
};

async function executeAddDebtFromTransaction(input: {
  userId: string | null;
  debt: Omit<Debt, 'id' | 'createdAt'>;
  existingTransactionId: string;
  mutateGuestLedger: MutateGuestLedgerFn;
}): Promise<void> {
  const { userId, debt, existingTransactionId, mutateGuestLedger } = input;
  const createdAt = new Date();
  if (!userId) {
    const debtId = generateId();
    await mutateGuestLedger(draft => {
      const transaction = draft.transactions.find(t => t.id === existingTransactionId);
      if (!transaction) {
        throw new Error('La transacción ya no existe. Actualiza e intenta de nuevo.');
      }
      const linkedDebt = debtFromPrincipalTransaction(debt, transaction);
      validateDebtAmounts(linkedDebt);
      draft.debts.unshift({ ...linkedDebt, id: debtId, createdAt });
      draft.transactions = draft.transactions.map(t => (
        t.id === existingTransactionId ? { ...t, debtId, category: LOAN_CATEGORY } : t
      ));
    }, { operationId: `guest-link-principal:${debtId}` });
    return;
  }

  if (!checkNetworkConnection()) throw new Error('Sin conexión a internet');
  const operationId = createAccountOperationId('ledger-mutation');
  const debtRef = doc(collection(db, `users/${userId}/debts`));
  const linkedTransaction = await safeFirestoreOperation(async () => {
    const committed = await getDocFromServer(debtRef);
    if (committed.exists()) {
      if (committed.data().creationOperationId !== operationId) {
        throw new Error('La identidad de creación no coincide.');
      }
      return loadServerLedgerTransaction(userId, existingTransactionId);
    }
    return executeAuthenticatedLedgerMutation(userId, async ({ loadContext }) => {
      const before = await loadServerLedgerTransaction(userId, existingTransactionId);
      if (!before) throw new Error('La transacción ya no existe. Actualiza e intenta de nuevo.');
      const linkedDebt = debtFromPrincipalTransaction(debt, before);
      validateDebtAmounts(linkedDebt);
      const context = await loadContext([before.accountId]);
      const after = { ...before, debtId: debtRef.id, category: LOAN_CATEGORY };
      return {
        intent: {
          kind: 'edit' as const,
          before: [before],
          after: [after],
          metadata: { operationId, mutationSource: 'debt' as const },
        },
        context,
        writeCount: 2,
        stage: batch => {
          batch.set(debtRef, stripUndefined({
            ...linkedDebt,
            createdAt,
            creationOperationId: operationId,
          }));
          batch.update(
            doc(db, `users/${userId}/transactions`, existingTransactionId),
            { debtId: debtRef.id, category: LOAN_CATEGORY }
          );
        },
        result: after,
      };
    }, { operationId });
  }, 'addDebtFromTransaction', { maxRetries: 2, retryRecoverableErrors: true });

  if (linkedTransaction) {
    publishTransactionCacheMutation({
      userId,
      type: 'update',
      transactions: [linkedTransaction],
    });
  }
}

async function executeAddDebtFirestore(
  userId: string,
  debt: Omit<Debt, 'id' | 'createdAt'>
): Promise<void> {
  if (!checkNetworkConnection()) throw new Error('Sin conexión a internet');

  const debtRef = doc(collection(db, `users/${userId}/debts`));
  const debtId = debtRef.id;
  const createdAt = new Date();
  const operationId = createAccountOperationId('ledger-mutation');
  const originalAmount = normalizeLedgerAmount(debt.originalAmount);
  const remainingAmount = normalizeLedgerAmount(debt.remainingAmount);
  const cleanDebt = stripUndefined({ ...debt, originalAmount, remainingAmount });
  const transactionData = buildPrincipalTransactionDraft({
    debt,
    debtId,
    originalAmount,
    createdAt,
    operationId,
  });
  const transactionRef = transactionData
    ? doc(db, `users/${userId}/transactions`, operationId)
    : null;

  const createdTransaction = await safeFirestoreOperation(async () => {
    const committedDebt = await getDocFromServer(debtRef);
    if (committedDebt.exists()) {
      const committedData = committedDebt.data() as Record<string, unknown>;
      if (committedData.creationOperationId !== operationId) {
        throw new Error('La identidad de creación de la deuda no coincide; requiere reconciliación.');
      }
      if (!transactionData || !transactionRef) return null;
      return loadCommittedDebtTransaction(userId, debtId, {
        operationId,
        amount: originalAmount,
        transactionId: transactionRef.id,
      });
    }

    return executeAuthenticatedLedgerMutation(userId, async ({ loadContext }) => {
      const context = await loadContext(transactionData ? [transactionData.accountId] : []);
      const transactionWithMetadata = transactionData && transactionRef
        ? ({ id: transactionRef.id, ...transactionData, createdAt } as Transaction)
        : null;
      const intent = {
        kind: 'create' as const,
        before: [],
        after: transactionWithMetadata ? [transactionWithMetadata] : [],
        metadata: { operationId, mutationSource: 'debt' as const },
      };
      const creditChanges = planCreditAuthorityChanges(intent, context);

      return {
        intent,
        context,
        writeCount: 1 + (transactionRef ? 1 : 0) + creditChanges.length,
        stage: (batch) => {
          batch.set(debtRef, { ...cleanDebt, createdAt, creationOperationId: operationId });
          if (transactionWithMetadata && transactionRef) {
            const persistedTransaction = { ...transactionWithMetadata };
            delete persistedTransaction.id;
            batch.set(transactionRef, persistedTransaction);
          }
          stageDebtCreditChanges(batch, userId, creditChanges);
        },
        result: transactionWithMetadata,
      };
    }, { operationId });
  }, 'addDebt', { maxRetries: 2, retryRecoverableErrors: true });

  if (createdTransaction) {
    publishTransactionCacheMutation({
      userId,
      type: 'update',
      transactions: [createdTransaction],
    });
  }
}

async function executeAddDebtGuest(
  debt: Omit<Debt, 'id' | 'createdAt'>,
  mutateGuestLedger: MutateGuestLedgerFn
): Promise<void> {
  const debtId = generateId();
  const createdAt = new Date();
  const originalAmount = normalizeLedgerAmount(debt.originalAmount);
  const remainingAmount = normalizeLedgerAmount(debt.remainingAmount);
  const newDebt: Debt = { ...debt, originalAmount, remainingAmount, id: debtId, createdAt };
  const transactionId = debt.accountId ? generateId() : null;
  const operationId = `guest-add-debt:${debtId}`;

  await mutateGuestLedger(draft => {
    draft.debts.unshift(newDebt);
    const txDraft = buildPrincipalTransactionDraft({
      debt,
      debtId,
      originalAmount,
      createdAt,
      operationId,
    });
    if (!txDraft || !transactionId) return;
    const transaction = assertGuestDebtLedgerMutation(txDraft, draft.accounts, draft.transactions);
    draft.transactions.unshift({ ...transaction, id: transactionId, createdAt });
  }, { operationId });
}

export async function executeAddDebt(input: {
  userId: string | null;
  debt: Omit<Debt, 'id' | 'createdAt'>;
  existingTransactionId?: string;
  mutateGuestLedger: MutateGuestLedgerFn;
}): Promise<void> {
  const { userId, existingTransactionId, mutateGuestLedger } = input;
  const debt = existingTransactionId ? input.debt : initializeMonthlyDebtInterest(input.debt);
  if (existingTransactionId) {
    return executeAddDebtFromTransaction({
      userId,
      debt,
      existingTransactionId,
      mutateGuestLedger,
    });
  }

  validateDebtAmounts(debt);
  if (userId) return executeAddDebtFirestore(userId, debt);
  return executeAddDebtGuest(debt, mutateGuestLedger);
}
