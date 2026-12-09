import {
  doc,
  increment,
  type WriteBatch,
} from 'firebase/firestore';
import { db } from '../../../lib/firebaseDb';
import type { Account, Transaction } from '../../../types/finance';
import { getAccountReferenceIds } from '../../../utils/accountTransactions';
import { validateCreditPaymentPair } from '../../../utils/creditPaymentPairs';
import { isOffline } from '../../../utils/firestoreHelpers';
import { LedgerMutationValidationError } from '../../../utils/ledgerMutation';
import {
  loadServerLedgerTransaction,
  type CreditAuthorityChange,
} from '../ledgerMutationOrchestration';
import { publishTransactionCacheMutation } from '../transactionPaginationCache';

// Las escrituras de transacciones requieren conexión: usan autoridad confirmada
// del servidor y queremos evitar estados optimistas inconsistentes que descuadren
// balances. Offline → error claro (sin toast aquí; lo muestra el caller).
// La lectura offline sigue disponible vía persistentLocalCache.
export const OFFLINE_WRITE_ERROR =
  'Sin conexión a internet. Conéctate para guardar los cambios.';

export const assertOnlineWrite = (): void => {
  if (isOffline()) throw new Error(OFFLINE_WRITE_ERROR);
};

export const linkedPaymentUpdates = (
  updates: Partial<Transaction>
): Partial<Transaction> => {
  const linked: Partial<Transaction> = {};
  for (const field of ['amount', 'date', 'beneficiary', 'paid'] as const) {
    if (field in updates) Object.assign(linked, { [field]: updates[field] });
  }
  return linked;
};

export const safePaymentUpdates = (
  updates: Partial<Transaction>
): Partial<Transaction> => {
  const safe = { ...updates };
  delete safe.type;
  delete safe.accountId;
  delete safe.toAccountId;
  delete safe.linkedTransactionId;
  delete safe.category;
  return safe;
};

const reconciliationError = (reason: string): LedgerMutationValidationError =>
  new LedgerMutationValidationError(
    'INVALID_ACCOUNT_AUTHORITY',
    `El enlace financiero requiere reconciliación: ${reason}`
  );

export const assertValidLinkedPaymentPair = (
  first: Transaction,
  second: Transaction | null,
  accounts: readonly Account[]
): void => {
  if (!second) throw reconciliationError('falta la transacción contraparte');
  const rows = [first, second];
  const creditTransaction = rows.find(row =>
    row.type === 'income' && accounts.some(account =>
      account.type === 'credit' && getAccountReferenceIds(account).includes(row.accountId)
    )
  );
  if (!creditTransaction) {
    throw reconciliationError('no se pudo identificar la mitad de tarjeta');
  }
  const sourceTransaction = rows.find(row => row.id !== creditTransaction.id);
  const creditAccount = accounts.find(account =>
    account.type === 'credit'
    && getAccountReferenceIds(account).includes(creditTransaction.accountId)
  );
  if (!creditAccount) throw reconciliationError('la tarjeta vinculada no existe');
  const validation = validateCreditPaymentPair(
    creditTransaction,
    sourceTransaction,
    creditAccount
  );
  if (!validation.valid) throw reconciliationError(validation.reason);
};

/**
 * Valida el esquema básico de una transacción antes de guardar.
 * Última línea de defensa — la validación principal ocurre en useAddTransaction.
 */
export function validateTransactionSchema(
  transaction: Omit<Transaction, 'id' | 'createdAt'>
): void {
  if (!transaction.type || !['income', 'expense', 'transfer'].includes(transaction.type)) {
    throw new Error('Tipo de transacción inválido');
  }

  if (
    typeof transaction.amount !== 'number'
    || isNaN(transaction.amount)
    || transaction.amount <= 0
  ) {
    throw new Error('Monto de transacción inválido');
  }

  if (!transaction.accountId || typeof transaction.accountId !== 'string') {
    throw new Error('ID de cuenta inválido');
  }

  if (transaction.type === 'transfer' && !transaction.toAccountId) {
    throw new Error('Transferencia requiere cuenta destino');
  }
}

const IDEMPOTENCY_IGNORED_FIELDS = new Set([
  'id',
  'createdAt',
  'operationId',
  'mutationKind',
  'mutationSource',
]);

export const sameTransactionValue = (left: unknown, right: unknown): boolean => {
  if (left instanceof Date || right instanceof Date) {
    return left instanceof Date && right instanceof Date
      && left.getTime() === right.getTime();
  }
  if (left && right && typeof left === 'object' && typeof right === 'object') {
    return JSON.stringify(left) === JSON.stringify(right);
  }
  return Object.is(left, right);
};

export const transactionMatchesRequest = (
  existing: Transaction,
  requested: Partial<Transaction>
): boolean => Object.entries(requested).every(([field, value]) => (
  IDEMPOTENCY_IGNORED_FIELDS.has(field)
  || value === undefined
  || sameTransactionValue(existing[field as keyof Transaction], value)
));

export interface CommittedOperationLookup {
  userId: string;
  transactionId: string;
  operationId: string;
  mutationKind: 'create' | 'transfer' | 'edit';
  requested: Partial<Transaction>;
}

export const loadCommittedOperation = async ({
  userId,
  transactionId,
  operationId,
  mutationKind,
  requested,
}: CommittedOperationLookup): Promise<Transaction | null> => {
  const existing = await loadServerLedgerTransaction(userId, transactionId);
  if (!existing) return null;
  if (
    existing.operationId !== operationId
    || existing.mutationKind !== mutationKind
    || !transactionMatchesRequest(existing, requested)
  ) {
    throw new Error(
      'El identificador de operación ya pertenece a una mutación financiera diferente.'
    );
  }
  return existing;
};

export const stageCreditAuthorityUpdates = (
  batch: WriteBatch,
  userId: string,
  creditChanges: readonly CreditAuthorityChange[]
): void => {
  creditChanges.forEach(({ accountId, delta }) => {
    batch.update(doc(db, `users/${userId}/accounts`, accountId), {
      usedCredit: increment(delta),
    });
  });
};

export const publishUpdatedTransactions = (
  userId: string,
  transactions: Transaction[]
): void => {
  if (transactions.length === 0) return;
  publishTransactionCacheMutation({
    userId,
    type: 'update',
    transactions,
  });
};
