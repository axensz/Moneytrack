import { collection, doc } from 'firebase/firestore';
import { db } from '../../../lib/firebaseDb';
import type { Transaction } from '../../../types/finance';
import { validateCreditPaymentPair } from '../../../utils/creditPaymentPairs';
import { stripUndefined } from '../../../utils/firestoreHelpers';
import { normalizeLedgerAmount } from '../../../utils/ledgerMutation';
import {
  executeAuthenticatedLedgerMutation,
  planCreditAuthorityChanges,
  type LedgerServerContext,
} from '../ledgerMutationOrchestration';
import {
  assertOnlineWrite,
  publishUpdatedTransactions,
  stageCreditAuthorityUpdates,
  validateTransactionSchema,
} from './transactionWriteHelpers';

interface CreditPaymentDraftInput {
  creditTx: Omit<Transaction, 'id' | 'createdAt'>;
  sourceTx: Omit<Transaction, 'id' | 'createdAt'>;
  creditId: string;
  sourceId: string;
  createdAt: Date;
  operationId: string;
}

const buildCreditPaymentDrafts = ({
  creditTx,
  sourceTx,
  creditId,
  sourceId,
  createdAt,
  operationId,
}: CreditPaymentDraftInput): { creditDraft: Transaction; sourceDraft: Transaction } => {
  const creditDraft = {
    ...stripUndefined(creditTx),
    id: creditId,
    amount: normalizeLedgerAmount(creditTx.amount),
    linkedTransactionId: sourceId,
    createdAt,
    operationId,
    mutationKind: 'credit-payment' as const,
    mutationSource: creditTx.mutationSource ?? ('manual' as const),
  } as Transaction;

  const sourceDraft = {
    ...stripUndefined(sourceTx),
    id: sourceId,
    amount: normalizeLedgerAmount(sourceTx.amount),
    linkedTransactionId: creditId,
    createdAt,
    operationId,
    mutationKind: 'credit-payment' as const,
    mutationSource: sourceTx.mutationSource ?? creditDraft.mutationSource,
  } as Transaction;

  return { creditDraft, sourceDraft };
};

const resolveAndValidateCreditPayment = (
  creditDraft: Transaction,
  sourceDraft: Transaction,
  context: LedgerServerContext
): { credit: Transaction; source: Transaction } => {
  const credit = {
    ...creditDraft,
    accountId: context.canonicalAccountId(creditDraft.accountId),
  };
  const source = {
    ...sourceDraft,
    accountId: context.canonicalAccountId(sourceDraft.accountId),
  };

  const creditAccount = context.accounts.find(
    account => account.id === credit.accountId && account.type === 'credit'
  );
  if (!creditAccount) throw new Error('La cuenta de crédito no existe');

  const sourceAccount = context.accounts.find(account => account.id === source.accountId);
  if (!sourceAccount) throw new Error('La cuenta origen no existe');
  if (sourceAccount.type === 'credit') {
    throw new Error('La cuenta origen del pago debe ser de ahorro o efectivo');
  }

  const pair = validateCreditPaymentPair(credit, source, creditAccount);
  if (!pair.valid) {
    throw new Error(`El par de pago de tarjeta es inválido: ${pair.reason}`);
  }

  return { credit, source };
};

/**
 * AUDIT-FIX: Pago de crédito atómico — crea ambas transacciones en una sola operación
 * (ingreso al crédito + gasto de la cuenta origen).
 */
export async function executeAddCreditPaymentAtomic(
  userId: string,
  creditTx: Omit<Transaction, 'id' | 'createdAt'>,
  sourceTx: Omit<Transaction, 'id' | 'createdAt'>
): Promise<void> {
  assertOnlineWrite();
  validateTransactionSchema(creditTx);
  validateTransactionSchema(sourceTx);

  const createdAt = new Date();
  const creditTxRef = doc(collection(db, `users/${userId}/transactions`));
  const sourceTxRef = doc(collection(db, `users/${userId}/transactions`));

  const createdTransactions = await executeAuthenticatedLedgerMutation(
    userId,
    async ({ operationId, loadContext }) => {
      const { creditDraft, sourceDraft } = buildCreditPaymentDrafts({
        creditTx,
        sourceTx,
        creditId: creditTxRef.id,
        sourceId: sourceTxRef.id,
        createdAt,
        operationId,
      });
      const context = await loadContext([creditDraft.accountId, sourceDraft.accountId]);
      const { credit, source } = resolveAndValidateCreditPayment(
        creditDraft,
        sourceDraft,
        context
      );

      const intent = {
        kind: 'credit-payment' as const,
        before: [],
        after: [credit, source],
        metadata: {
          operationId,
          mutationSource: credit.mutationSource ?? ('manual' as const),
        },
      };
      const creditChanges = planCreditAuthorityChanges(intent, context);

      return {
        intent,
        context,
        writeCount: 2 + creditChanges.length,
        stage: (batch) => {
          batch.set(creditTxRef, stripUndefined({ ...credit, id: undefined }));
          batch.set(sourceTxRef, stripUndefined({ ...source, id: undefined }));
          stageCreditAuthorityUpdates(batch, userId, creditChanges);
        },
        result: [credit, source],
      };
    }
  );

  publishUpdatedTransactions(userId, createdTransactions);
}
