import { doc, getDocFromServer } from 'firebase/firestore';
import { db } from '../../lib/firebaseDb';
import { LOAN_PAYMENT_CATEGORY } from '../../config/constants';
import type { Debt, Transaction } from '../../types/finance';
import { getAccountReferenceIds } from '../../utils/accountTransactions';
import {
  checkNetworkConnection,
  safeFirestoreOperation,
} from '../../utils/firestoreHelpers';
import { generateId, roundMoney } from '../../utils/formatters';
import { normalizeLedgerAmount } from '../../utils/ledgerMutation';
import { transactionMatchesRestoreSnapshot } from '../../utils/transactionRestorePolicy';
import { createAccountOperationId } from '../firestore/accountOrchestration';
import {
  executeAuthenticatedLedgerMutation,
  planCreditAuthorityChanges,
  type LedgerMutationPreparation,
  type LedgerMutationPreparationTools,
} from '../firestore/ledgerMutationOrchestration';
import { publishTransactionCacheMutation } from '../firestore/transactionPaginationCache';
import {
  appendDebtPaymentReceipt,
  assertGuestDebtLedgerMutation,
  buildDebtNoopPreparation,
  findCommittedDebtReceiptTransaction,
  loadCommittedDebtTransaction,
  readDebtPaymentReceipts,
  stageDebtCreditChanges,
  type MutateGuestLedgerFn,
} from './debtReceipts';

const buildDebtPaymentDraft = (input: {
  debt: Debt;
  debtId: string;
  amount: number;
  accountId: string;
  date: Date;
  operationId: string;
  recurringCycle?: string;
}): Omit<Transaction, 'id' | 'createdAt'> => {
  const isLent = input.debt.type === 'lent';
  return {
    type: isLent ? 'income' : 'expense',
    amount: input.amount,
    category: LOAN_PAYMENT_CATEGORY,
    description: isLent ? `Cobro de ${input.debt.personName}` : `Pago a ${input.debt.personName}`,
    date: input.date,
    paid: true,
    accountId: input.accountId,
    debtId: input.debtId,
    ...(input.recurringCycle ? { recurringCycle: input.recurringCycle } : {}),
    operationId: input.operationId,
    mutationKind: 'create',
    mutationSource: 'debt',
  };
};

interface PrepareRegisterPaymentInput {
  userId: string;
  debtId: string;
  requestedAmount: number;
  paymentAccountId?: string;
  operationId: string;
  createdAt: Date;
}

const prepareRegisterDebtPaymentMutation = async (
  input: PrepareRegisterPaymentInput,
  tools: LedgerMutationPreparationTools
): Promise<LedgerMutationPreparation<Transaction | null>> => {
  const { userId, debtId, requestedAmount, paymentAccountId, operationId, createdAt } = input;
  const debtRef = doc(db, `users/${userId}/debts`, debtId);
  const debtSnapshot = await getDocFromServer(debtRef);
  if (!debtSnapshot.exists()) {
    throw new Error('El préstamo cambió o ya no existe. Actualiza e intenta de nuevo.');
  }

  const persistedDebt = { ...(debtSnapshot.data() as Omit<Debt, 'id'>), id: debtId } as Debt;
  const paymentReceipts = readDebtPaymentReceipts(persistedDebt.recentPaymentOperations);
  const committedReceipt = paymentReceipts.find(receipt => receipt.operationId === operationId);
  if (committedReceipt) {
    const committedTx = await loadCommittedDebtTransaction(userId, debtId, committedReceipt);
    return buildDebtNoopPreparation('create', operationId, committedTx, tools);
  }
  if (persistedDebt.isSettled || persistedDebt.remainingAmount <= 0) {
    return buildDebtNoopPreparation('create', operationId, null, tools);
  }

  const persistedRemaining = normalizeLedgerAmount(persistedDebt.remainingAmount);
  const effectiveAmount = Math.min(requestedAmount, persistedRemaining);
  const newRemaining = Math.max(0, persistedRemaining - effectiveAmount);
  const isSettled = newRemaining === 0;
  const accountId = paymentAccountId ?? persistedDebt.accountId;
  const transactionRef = doc(db, `users/${userId}/transactions`, operationId);
  const transactionData = accountId
    ? buildDebtPaymentDraft({
        debt: persistedDebt,
        debtId,
        amount: effectiveAmount,
        accountId,
        date: createdAt,
        operationId,
      })
    : null;

  const context = await tools.loadContext(transactionData ? [transactionData.accountId] : []);
  const transactionWithMetadata = transactionData
    ? ({ id: transactionRef.id, ...transactionData, createdAt } as Transaction)
    : null;
  const intent = {
    kind: 'create' as const,
    before: [],
    after: transactionWithMetadata ? [transactionWithMetadata] : [],
    metadata: { operationId, mutationSource: 'debt' as const },
  };
  const creditChanges = planCreditAuthorityChanges(intent, context);
  const nextPaymentReceipts = appendDebtPaymentReceipt(paymentReceipts, {
    operationId,
    amount: effectiveAmount,
    ...(transactionWithMetadata ? { transactionId: transactionRef.id } : {}),
  });

  return {
    intent,
    context,
    writeCount: 1 + (transactionWithMetadata ? 1 : 0) + creditChanges.length,
    stage: (batch) => {
      batch.update(debtRef, {
        remainingAmount: newRemaining,
        isSettled,
        ...(isSettled ? { settledAt: createdAt } : {}),
        recentPaymentOperations: nextPaymentReceipts,
      });
      if (transactionWithMetadata) {
        const persistedTransaction = { ...transactionWithMetadata };
        delete persistedTransaction.id;
        batch.set(transactionRef, persistedTransaction);
      }
      stageDebtCreditChanges(batch, userId, creditChanges);
    },
    result: transactionWithMetadata,
  };
};

async function executeGuestRegisterDebtPayment(input: {
  debtId: string;
  amount: number;
  paymentAccountId?: string;
  mutateGuestLedger: MutateGuestLedgerFn;
}): Promise<void> {
  const { debtId, amount, paymentAccountId, mutateGuestLedger } = input;
  const requestedAmount = normalizeLedgerAmount(amount);
  const transactionId = generateId();
  const operationId = `guest-debt-payment:${debtId}:${transactionId}`;
  const paidAt = new Date();

  await mutateGuestLedger(draft => {
    const debt = draft.debts.find(candidate => candidate.id === debtId);
    if (!debt || debt.isSettled || debt.remainingAmount <= 0) return;
    const remainingAmount = normalizeLedgerAmount(debt.remainingAmount);
    const effectiveAmount = Math.min(requestedAmount, remainingAmount);
    const newRemaining = Math.max(0, remainingAmount - effectiveAmount);
    const isSettled = newRemaining === 0;
    const accountId = paymentAccountId ?? debt.accountId;

    if (accountId && effectiveAmount > 0) {
      const transaction = assertGuestDebtLedgerMutation(
        buildDebtPaymentDraft({
          debt,
          debtId,
          amount: effectiveAmount,
          accountId,
          date: paidAt,
          operationId,
        }),
        draft.accounts,
        draft.transactions
      );
      draft.transactions.unshift({ ...transaction, id: transactionId, createdAt: paidAt });
    }

    draft.debts = draft.debts.map(candidate => (
      candidate.id === debtId
        ? {
            ...candidate,
            remainingAmount: newRemaining,
            isSettled,
            settledAt: isSettled ? paidAt : candidate.settledAt,
          }
        : candidate
    ));
  }, { operationId });
}

export async function executeRegisterDebtPayment(input: {
  userId: string | null;
  debtId: string;
  amount: number;
  paymentAccountId?: string;
  mutateGuestLedger: MutateGuestLedgerFn;
}): Promise<void> {
  const { userId, debtId, amount, paymentAccountId, mutateGuestLedger } = input;
  if (userId) {
    if (!checkNetworkConnection()) throw new Error('Sin conexión a internet');
    const requestedAmount = normalizeLedgerAmount(amount);
    const operationId = createAccountOperationId('ledger-mutation');
    const createdAt = new Date();

    const createdTransaction = await safeFirestoreOperation(async () => {
      const committed = await findCommittedDebtReceiptTransaction(userId, debtId, operationId);
      if (committed !== undefined) return committed;

      return executeAuthenticatedLedgerMutation(
        userId,
        (tools) => prepareRegisterDebtPaymentMutation({
          userId,
          debtId,
          requestedAmount,
          paymentAccountId,
          operationId,
          createdAt,
        }, tools),
        { operationId }
      );
    }, 'registerDebtPayment', { maxRetries: 2, retryRecoverableErrors: true });

    if (createdTransaction) {
      publishTransactionCacheMutation({
        userId,
        type: 'update',
        transactions: [createdTransaction],
      });
    }
    return;
  }

  await executeGuestRegisterDebtPayment({ debtId, amount, paymentAccountId, mutateGuestLedger });
}

export async function executeRestoreDebtPayment(input: {
  userId: string | null;
  transaction: Transaction;
  restoreTransaction?: (tx: Transaction) => Promise<void>;
  mutateGuestLedger: MutateGuestLedgerFn;
}): Promise<void> {
  const { userId, transaction, restoreTransaction, mutateGuestLedger } = input;
  if (
    !transaction.id
    || !transaction.debtId
    || transaction.category !== LOAN_PAYMENT_CATEGORY
  ) {
    throw new Error('La transacción no es un pago de deuda restaurable.');
  }
  if (userId) {
    if (!restoreTransaction) {
      throw new Error('No se puede restaurar el movimiento del pago.');
    }
    await restoreTransaction(transaction);
    return;
  }

  await mutateGuestLedger(draft => {
    const existing = draft.transactions.find(candidate => candidate.id === transaction.id);
    if (existing) {
      if (
        existing.mutationKind === 'restore'
        && existing.mutationSource === 'undo'
        && transactionMatchesRestoreSnapshot(existing, transaction)
      ) return;
      throw new Error('La identidad original ya pertenece a otra transacción.');
    }

    const debt = draft.debts.find(candidate => candidate.id === transaction.debtId);
    const amount = normalizeLedgerAmount(transaction.amount);
    const remainingAmount = debt ? normalizeLedgerAmount(debt.remainingAmount) : 0;
    const expectedType = debt?.type === 'lent'
      ? 'income'
      : debt?.type === 'borrowed'
        ? 'expense'
        : null;
    if (
      !debt
      || expectedType !== transaction.type
      || !draft.accounts.some(account => getAccountReferenceIds(account).includes(transaction.accountId))
      || remainingAmount < amount
    ) {
      throw new Error('No se puede restaurar el pago con el saldo pendiente actual.');
    }

    const ledgerTransaction = { ...transaction };
    delete ledgerTransaction.id;
    delete ledgerTransaction.createdAt;
    delete ledgerTransaction.operationId;
    delete ledgerTransaction.mutationKind;
    delete ledgerTransaction.mutationSource;
    assertGuestDebtLedgerMutation(ledgerTransaction, draft.accounts, draft.transactions);

    draft.transactions.unshift({
      ...transaction,
      mutationKind: 'restore',
      mutationSource: 'undo',
    });
    const nextRemaining = roundMoney(remainingAmount - amount);
    const isSettled = nextRemaining === 0;
    draft.debts = draft.debts.map(candidate => (
      candidate.id === debt.id
        ? {
            ...candidate,
            remainingAmount: nextRemaining,
            isSettled,
            settledAt: isSettled ? transaction.date : undefined,
          }
        : candidate
    ));
  }, { operationId: `guest-undo:${transaction.id}:restore-debt-payment:${generateId()}` });
}

export { buildDebtPaymentDraft };
