import { deleteField, doc, getDocFromServer } from 'firebase/firestore';
import { db } from '../../../lib/firebaseDb';
import { LOAN_PAYMENT_CATEGORY } from '../../../config/constants';
import type { Debt, Transaction } from '../../../types/finance';
import { roundMoney } from '../../../utils/formatters';
import { LedgerMutationValidationError } from '../../../utils/ledgerMutation';
import { reopenedDebtInterest } from '../../../utils/reopenedDebtInterest';
import {
  collectLedgerMutationAccountIds,
  executeAuthenticatedLedgerMutation,
  loadServerLedgerTransaction,
  planCreditAuthorityChanges,
  type LedgerMutationPreparation,
  type LedgerMutationPreparationTools,
} from '../ledgerMutationOrchestration';
import { publishTransactionCacheMutation } from '../transactionPaginationCache';
import {
  assertOnlineWrite,
  assertValidLinkedPaymentPair,
  stageCreditAuthorityUpdates,
} from './transactionWriteHelpers';

interface DeleteResult {
  transaction: Transaction | null;
  transactionIds: string[];
}

interface DeleteDebtReversal {
  debtRef: ReturnType<typeof doc>;
  debtUpdate: Record<string, unknown>;
}

const buildEmptyDeletePreparation = async (
  tools: LedgerMutationPreparationTools
): Promise<LedgerMutationPreparation<DeleteResult>> => ({
  intent: {
    kind: 'delete' as const,
    before: [],
    after: [],
    metadata: {
      operationId: tools.operationId,
      mutationSource: 'manual' as const,
    },
  },
  context: await tools.loadContext([]),
  writeCount: 0,
  stage: () => undefined,
  result: {
    transaction: null,
    transactionIds: [],
  },
});

const loadDeleteDebtReversal = async (
  userId: string,
  primary: Transaction
): Promise<DeleteDebtReversal | null> => {
  if (primary.category !== LOAN_PAYMENT_CATEGORY || !primary.debtId) return null;
  const debtRef = doc(db, `users/${userId}/debts`, primary.debtId);
  const debtSnapshot = await getDocFromServer(debtRef);
  if (!debtSnapshot.exists()) {
    throw new Error('La deuda del pago ya no existe. Actualiza e intenta de nuevo.');
  }
  const persistedDebt = debtSnapshot.data() as Debt;
  const remainingAmount = persistedDebt.remainingAmount;
  if (
    typeof remainingAmount !== 'number'
    || !Number.isFinite(remainingAmount)
    || remainingAmount < 0
  ) {
    throw new LedgerMutationValidationError(
      'INVALID_ACCOUNT_AUTHORITY',
      'No se pudo validar el saldo persistido de la deuda'
    );
  }
  return {
    debtRef,
    debtUpdate: {
      remainingAmount: roundMoney(remainingAmount + primary.amount),
      isSettled: false,
      settledAt: deleteField(),
      ...reopenedDebtInterest(persistedDebt),
    },
  };
};

export async function executeDeleteTransaction(
  userId: string,
  id: string
): Promise<Transaction | null> {
  assertOnlineWrite();
  const deleted = await executeAuthenticatedLedgerMutation(
    userId,
    async (tools) => {
      const primary = await loadServerLedgerTransaction(userId, id);
      if (!primary) return buildEmptyDeletePreparation(tools);

      const counterpart = primary.linkedTransactionId
        ? await loadServerLedgerTransaction(userId, primary.linkedTransactionId)
        : null;
      const before = [primary, ...(counterpart ? [counterpart] : [])];
      const intent = {
        kind: 'delete' as const,
        before,
        after: [],
        metadata: {
          operationId: tools.operationId,
          mutationSource: primary.mutationSource ?? ('manual' as const),
        },
      };
      const context = await tools.loadContext(collectLedgerMutationAccountIds(intent));
      if (primary.linkedTransactionId) {
        assertValidLinkedPaymentPair(primary, counterpart, context.accounts);
      }

      const debtReversal = await loadDeleteDebtReversal(userId, primary);
      const creditChanges = planCreditAuthorityChanges(intent, context);
      const transactionIds = before
        .map(transaction => transaction.id)
        .filter((transactionId): transactionId is string => Boolean(transactionId));

      return {
        intent,
        context,
        writeCount: transactionIds.length + creditChanges.length + (debtReversal ? 1 : 0),
        stage: (batch) => {
          transactionIds.forEach(transactionId => {
            batch.delete(doc(db, `users/${userId}/transactions`, transactionId));
          });
          if (debtReversal) {
            batch.update(debtReversal.debtRef, debtReversal.debtUpdate);
          }
          stageCreditAuthorityUpdates(batch, userId, creditChanges);
        },
        result: {
          transaction: primary,
          transactionIds,
        },
      };
    }
  );

  if (deleted.transactionIds.length > 0) {
    publishTransactionCacheMutation({
      userId,
      type: 'delete',
      transactionIds: deleted.transactionIds,
    });
  }
  return deleted.transaction;
}
