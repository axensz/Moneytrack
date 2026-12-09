import { doc, getDocFromServer, increment, type WriteBatch } from 'firebase/firestore';
import { db } from '../../lib/firebaseDb';
import type {
  Account,
  Debt,
  DebtPaymentOperationReceipt,
  Transaction,
} from '../../types/finance';
import { getAccountReferenceIds } from '../../utils/accountTransactions';
import { BalanceCalculator } from '../../utils/balanceCalculator';
import { getDebtTotalAmount, validateDebtInterest } from '../../utils/debtInterest';
import { roundMoney } from '../../utils/formatters';
import type { GuestLedgerEnvelope, GuestLedgerMutator } from '../../utils/guestLedger';
import {
  LedgerMutationValidationError,
  normalizeLedgerAmount,
  planLedgerMutation,
} from '../../utils/ledgerMutation';
import { requireDecodedTransaction } from '../../utils/transactionDecoder';
import type { GuestLedgerCommitOptions } from '../useGuestLedger';
import type {
  CreditAuthorityChange,
  LedgerMutationPreparation,
  LedgerMutationPreparationTools,
} from '../firestore/ledgerMutationOrchestration';

export interface DebtTransactionOps {
  addTransaction?: (tx: Omit<Transaction, 'id' | 'createdAt'>) => Promise<void>;
  restoreTransaction?: (tx: Transaction) => Promise<void>;
  deleteTransaction?: (id: string) => Promise<unknown>;
  updateTransaction?: (id: string, updates: Partial<Transaction>) => Promise<void>;
  accounts?: Account[];
}

export type MutateGuestLedgerFn = (
  mutator: GuestLedgerMutator,
  options?: GuestLedgerCommitOptions
) => Promise<GuestLedgerEnvelope>;

const DEBT_PAYMENT_RECEIPT_LIMIT = 50;

const isValidDebtPaymentReceipt = (item: unknown): item is DebtPaymentOperationReceipt => {
  if (!item || typeof item !== 'object') return false;
  const candidate = item as DebtPaymentOperationReceipt;
  return (
    typeof candidate.operationId === 'string'
    && typeof candidate.amount === 'number'
    && Number.isFinite(candidate.amount)
    && (candidate.transactionId === undefined || typeof candidate.transactionId === 'string')
  );
};

export const readDebtPaymentReceipts = (value: unknown): DebtPaymentOperationReceipt[] => (
  Array.isArray(value) ? value.filter(isValidDebtPaymentReceipt) : []
);

export const appendDebtPaymentReceipt = (
  receipts: readonly DebtPaymentOperationReceipt[],
  receipt: DebtPaymentOperationReceipt,
): DebtPaymentOperationReceipt[] => [
  ...receipts.filter(item => item.operationId !== receipt.operationId),
  receipt,
].slice(-DEBT_PAYMENT_RECEIPT_LIMIT);

export const loadCommittedDebtTransaction = async (
  userId: string,
  debtId: string,
  receipt: DebtPaymentOperationReceipt,
): Promise<Transaction | null> => {
  if (!receipt.transactionId) return null;
  const snapshot = await getDocFromServer(
    doc(db, `users/${userId}/transactions`, receipt.transactionId)
  );
  if (!snapshot.exists()) {
    throw new Error('El recibo del pago existe pero su transacción no; requiere reconciliación.');
  }
  const transaction = requireDecodedTransaction({
    id: receipt.transactionId,
    data: () => snapshot.data() as Record<string, unknown>,
  });
  if (
    transaction.operationId !== receipt.operationId
    || transaction.debtId !== debtId
    || roundMoney(transaction.amount) !== roundMoney(receipt.amount)
  ) {
    throw new Error('La identidad del pago confirmado no coincide; requiere reconciliación.');
  }
  return transaction;
};

export const findCommittedDebtReceiptTransaction = async (
  userId: string,
  debtId: string,
  operationId: string
): Promise<Transaction | null | undefined> => {
  const observedDebt = await getDocFromServer(doc(db, `users/${userId}/debts`, debtId));
  if (!observedDebt.exists()) return undefined;
  const observedReceipts = readDebtPaymentReceipts(
    (observedDebt.data() as Record<string, unknown>).recentPaymentOperations
  );
  const committedReceipt = observedReceipts.find(
    receipt => receipt.operationId === operationId
  );
  if (!committedReceipt) return undefined;
  return loadCommittedDebtTransaction(userId, debtId, committedReceipt);
};

export const assertGuestDebtLedgerMutation = (
  transaction: Omit<Transaction, 'id' | 'createdAt'>,
  accounts: Account[],
  ledgerTransactions: Transaction[],
): Omit<Transaction, 'id' | 'createdAt'> => {
  const account = accounts.find(candidate =>
    getAccountReferenceIds(candidate).includes(transaction.accountId)
  );
  if (!account?.id) {
    throw new LedgerMutationValidationError(
      'INVALID_ACCOUNT_AUTHORITY',
      'No se pudo validar la cuenta asociada',
      transaction.accountId
    );
  }

  const normalizedTransaction = { ...transaction, accountId: account.id };
  planLedgerMutation(
    {
      kind: 'create',
      before: [],
      after: [normalizedTransaction],
      metadata: { mutationSource: 'debt' },
    },
    [{
      account: { id: account.id, type: account.type },
      currentBalance: BalanceCalculator.calculateAccountBalance(account, ledgerTransactions),
    }]
  );

  return normalizedTransaction;
};

export const validateDebtAmounts = (value: Omit<Debt, 'id' | 'createdAt'>): void => {
  validateDebtInterest(value);
  normalizeLedgerAmount(value.originalAmount);
  const total = getDebtTotalAmount(value);
  if (
    total > 1_000_000_000
    || !Number.isFinite(value.remainingAmount)
    || value.remainingAmount < 0
    || value.remainingAmount > total
  ) {
    throw new Error(
      'El saldo pendiente debe estar entre 0 y el capital más intereses (máximo 1.000.000.000)'
    );
  }
};

export const stageDebtCreditChanges = (
  batch: WriteBatch,
  userId: string,
  creditChanges: readonly CreditAuthorityChange[]
): void => {
  creditChanges.forEach(({ accountId, delta }) => {
    batch.update(
      doc(db, `users/${userId}/accounts`, accountId),
      { usedCredit: increment(delta) }
    );
  });
};

export const buildDebtNoopPreparation = async <TResult>(
  kind: 'create' | 'edit',
  operationId: string,
  result: TResult,
  tools: LedgerMutationPreparationTools
): Promise<LedgerMutationPreparation<TResult>> => ({
  intent: {
    kind,
    before: [],
    after: [],
    metadata: { operationId, mutationSource: 'debt' as const },
  },
  context: await tools.loadContext([]),
  writeCount: 0,
  stage: () => undefined,
  result,
});

const assertUnlinkedPaidTransaction = (transaction: Transaction): void => {
  if (transaction.debtId) {
    throw new Error('La transacción ya pertenece a otro préstamo.');
  }
  if (transaction.recurringPaymentId) {
    throw new Error('La transacción ya pertenece a un pago periódico.');
  }
  if (transaction.linkedTransactionId) {
    throw new Error('La transacción ya forma parte de un pago vinculado.');
  }
  if (transaction.paid !== true) {
    throw new Error('Solo una transacción pagada puede enlazarse como pago del préstamo.');
  }
};

export const validateLinkableDebtPayment = (
  debt: Debt,
  transaction: Transaction
): { effectiveAmount: number; newRemaining: number; isSettled: boolean } => {
  assertUnlinkedPaidTransaction(transaction);
  if (!debt.accountId) {
    throw new Error('El préstamo no tiene una cuenta asociada para enlazar un movimiento.');
  }
  if (transaction.accountId !== debt.accountId) {
    throw new Error('La transacción debe pertenecer a la cuenta del préstamo.');
  }
  // El type ya debe coincidir con la dirección del préstamo; las reglas exigen type inmutable.
  const expectedType = debt.type === 'lent' ? 'income' : 'expense';
  if (transaction.type !== expectedType) {
    throw new Error('El tipo de la transacción no corresponde a la dirección del préstamo.');
  }
  if (debt.isSettled || debt.remainingAmount <= 0) {
    throw new Error('El préstamo ya está saldado.');
  }

  const persistedRemaining = normalizeLedgerAmount(debt.remainingAmount);
  const effectiveAmount = normalizeLedgerAmount(transaction.amount);
  if (effectiveAmount <= 0) {
    throw new Error('El monto de la transacción no es válido.');
  }
  if (effectiveAmount > persistedRemaining) {
    throw new Error('El monto de la transacción supera el saldo pendiente del préstamo.');
  }

  const newRemaining = Math.max(0, roundMoney(persistedRemaining - effectiveAmount));
  return { effectiveAmount, newRemaining, isSettled: newRemaining === 0 };
};
