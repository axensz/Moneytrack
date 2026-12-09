import { doc, getDocFromServer } from 'firebase/firestore';
import { db } from '../../lib/firebaseDb';
import type { Debt, Transaction } from '../../types/finance';
import { debtTransactionSatisfiesCycle } from '../../utils/debtRecurringCycle';
import {
  checkNetworkConnection,
  safeFirestoreOperation,
} from '../../utils/firestoreHelpers';
import { generateId, roundMoney } from '../../utils/formatters';
import { normalizeLedgerAmount } from '../../utils/ledgerMutation';
import {
  executeAuthenticatedLedgerMutation,
  loadServerLedgerTransactionsByDebt,
  planCreditAuthorityChanges,
  validateLedgerMutationOperationId,
  type LedgerMutationPreparation,
  type LedgerMutationPreparationTools,
} from '../firestore/ledgerMutationOrchestration';
import { publishTransactionCacheMutation } from '../firestore/transactionPaginationCache';
import { buildDebtPaymentDraft } from './debtPaymentOps';
import {
  appendDebtPaymentReceipt,
  assertGuestDebtLedgerMutation,
  buildDebtNoopPreparation,
  readDebtPaymentReceipts,
  stageDebtCreditChanges,
  type MutateGuestLedgerFn,
} from './debtReceipts';

const computePayableCycleSlice = (debt: Debt) => {
  if (debt.isSettled || debt.remainingAmount <= 0) {
    throw new Error('El préstamo ya está saldado.');
  }
  const configuredAmount = debt.recurringPaymentAmount;
  if (
    typeof configuredAmount !== 'number'
    || !Number.isFinite(configuredAmount)
    || configuredAmount <= 0
  ) {
    throw new Error('El préstamo no tiene una cuota periódica configurada.');
  }
  const recurringPaymentAmount = normalizeLedgerAmount(configuredAmount);
  const remainingAmount = normalizeLedgerAmount(debt.remainingAmount);
  const effectiveAmount = Math.min(recurringPaymentAmount, remainingAmount);
  const newRemaining = Math.max(0, roundMoney(remainingAmount - effectiveAmount));
  return { effectiveAmount, newRemaining, isSettled: newRemaining === 0 };
};

interface PreparePayDebtCycleInput {
  userId: string;
  debtId: string;
  recurringCycle: string;
  paymentAccountId?: string;
  operationId: string;
  createdAt: Date;
}

const preparePayDebtCycleMutation = async (
  input: PreparePayDebtCycleInput,
  tools: LedgerMutationPreparationTools
): Promise<LedgerMutationPreparation<Transaction | null>> => {
  const { userId, debtId, recurringCycle, paymentAccountId, operationId, createdAt } = input;
  const debtRef = doc(db, `users/${userId}/debts`, debtId);
  const [debtSnapshot, debtTransactions] = await Promise.all([
    getDocFromServer(debtRef),
    loadServerLedgerTransactionsByDebt(userId, debtId),
  ]);
  if (!debtSnapshot.exists()) {
    throw new Error('El préstamo cambió o ya no existe. Actualiza e intenta de nuevo.');
  }

  const persistedDebt = { ...(debtSnapshot.data() as Omit<Debt, 'id'>), id: debtId } as Debt;
  const alreadyPaid = debtTransactions.find(transaction =>
    debtTransactionSatisfiesCycle(persistedDebt, transaction, recurringCycle)
  );
  if (alreadyPaid) {
    return buildDebtNoopPreparation('create', operationId, alreadyPaid, tools);
  }

  const { effectiveAmount, newRemaining, isSettled } = computePayableCycleSlice(persistedDebt);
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
        recurringCycle,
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
  const paymentReceipts = readDebtPaymentReceipts(persistedDebt.recentPaymentOperations);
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

async function executeGuestPayDebtCycle(input: {
  debtId: string;
  recurringCycle: string;
  paymentAccountId?: string;
  mutateGuestLedger: MutateGuestLedgerFn;
}): Promise<void> {
  const { debtId, recurringCycle, paymentAccountId, mutateGuestLedger } = input;
  const operationId = `guest-debt-cycle:${debtId}:${recurringCycle}`;
  const transactionId = generateId();
  const paidAt = new Date();

  await mutateGuestLedger(draft => {
    const debt = draft.debts.find(candidate => candidate.id === debtId);
    if (!debt) throw new Error('Préstamo no encontrado');
    if (draft.transactions.some(tx => debtTransactionSatisfiesCycle(debt, tx, recurringCycle))) {
      return;
    }

    const { effectiveAmount, newRemaining, isSettled } = computePayableCycleSlice(debt);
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
          recurringCycle,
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

export async function executePayDebtCycle(input: {
  userId: string | null;
  debtId: string;
  recurringCycle: string;
  paymentAccountId?: string;
  mutateGuestLedger: MutateGuestLedgerFn;
}): Promise<void> {
  const { userId, debtId, recurringCycle, paymentAccountId, mutateGuestLedger } = input;
  if (userId) {
    if (!checkNetworkConnection()) throw new Error('Sin conexión a internet');
    const operationId = validateLedgerMutationOperationId(
      `ledger-mutation:debt:${debtId}:${recurringCycle}`
    );
    const createdAt = new Date();

    const createdTransaction = await safeFirestoreOperation(
      () => executeAuthenticatedLedgerMutation(
        userId,
        (tools) => preparePayDebtCycleMutation({
          userId,
          debtId,
          recurringCycle,
          paymentAccountId,
          operationId,
          createdAt,
        }, tools),
        { operationId }
      ),
      'payDebtCycle',
      { maxRetries: 2, retryRecoverableErrors: true }
    );

    if (createdTransaction) {
      publishTransactionCacheMutation({
        userId,
        type: 'update',
        transactions: [createdTransaction],
      });
    }
    return;
  }

  await executeGuestPayDebtCycle({ debtId, recurringCycle, paymentAccountId, mutateGuestLedger });
}
