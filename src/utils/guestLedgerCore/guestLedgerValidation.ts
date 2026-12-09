import { ACCOUNT_VALIDATION, TRANSACTION_VALIDATION } from '../../config/constants';
import type { Account, Debt, RecurringPayment, Transaction } from '../../types/finance';
import { findAccountForTransaction, getAccountReferenceIds } from '../accountTransactions';
import { BalanceCalculator } from '../balanceCalculator';
import { getCreditAuthorityState } from '../creditAuthority';
import { getCreditDelta } from '../creditDeltas';
import { validateLinkedCreditPaymentPair } from '../creditPaymentPairs';
import { roundMoney } from '../formatters';
import { normalizeLedgerAmount, planLedgerMutation } from '../ledgerMutation';
import {
  GUEST_LEDGER_LEGACY_KEYS,
  stableStringify,
  type GuestLedgerData,
} from './guestLedgerTypes';

export const requireRecord = (value: unknown, label: string): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} no tiene un formato válido.`);
  }
  return value as Record<string, unknown>;
};

const requireId = (value: unknown, label: string): string => {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`${label} no tiene un identificador válido.`);
  }
  return value;
};

const requireFinite = (value: unknown, label: string, minimum = 0): number => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < minimum) {
    throw new Error(`${label} no tiene un valor monetario válido.`);
  }
  return value;
};

const requireBoundedMoney = (
  value: unknown,
  label: string,
  minimum: number,
  maximum: number,
): number => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < minimum || value > maximum) {
    throw new Error(`${label} no tiene un valor monetario válido.`);
  }
  const rounded = roundMoney(value);
  const floatTolerance = Number.EPSILON * Math.max(1, Math.abs(value)) * 8;
  if (Math.abs(value - rounded) > floatTolerance) {
    throw new Error(`${label} debe expresarse con máximo dos decimales.`);
  }
  return rounded;
};

const requireLedgerAmount = (value: unknown, label: string): number => {
  try {
    return normalizeLedgerAmount(value as number);
  } catch {
    throw new Error(`${label} no tiene un valor monetario válido.`);
  }
};

const requireValidDate = (value: unknown, label: string): void => {
  const date = value instanceof Date
    ? value
    : typeof value === 'string' || typeof value === 'number'
      ? new Date(value)
      : null;
  if (!date || !Number.isFinite(date.getTime())) {
    throw new Error(`${label} no tiene una fecha válida.`);
  }
};

const requireUniqueIds = (values: readonly { id?: string }[], label: string): Set<string> => {
  const ids = new Set<string>();
  values.forEach((value, index) => {
    const id = requireId(value.id, `${label}[${index}]`);
    if (ids.has(id)) throw new Error(`${label} contiene el identificador duplicado ${id}.`);
    ids.add(id);
  });
  return ids;
};

const requireAccountReference = (
  accountIds: Set<string>,
  value: unknown,
  label: string,
  optional = false,
): void => {
  if (optional && (value === undefined || value === null || value === '')) return;
  const accountId = requireId(value, label);
  if (!accountIds.has(accountId)) {
    throw new Error(`${label} referencia una cuenta inexistente.`);
  }
};

function validateGuestAccount(account: Account, index: number): void {
  const value = requireRecord(account, `accounts[${index}]`);
  if (typeof value.name !== 'string' || value.name.trim().length === 0) {
    throw new Error(`accounts[${index}] no tiene nombre válido.`);
  }
  if (!['savings', 'credit', 'cash'].includes(String(value.type))) {
    throw new Error(`accounts[${index}] no tiene tipo válido.`);
  }
  requireBoundedMoney(
    value.initialBalance,
    `accounts[${index}].initialBalance`,
    ACCOUNT_VALIDATION.initialBalance.min,
    ACCOUNT_VALIDATION.initialBalance.max,
  );
  if (typeof value.isDefault !== 'boolean') {
    throw new Error(`accounts[${index}].isDefault no es booleano.`);
  }
  for (const field of ['creditLimit', 'usedCredit'] as const) {
    if (value[field] !== undefined) {
      requireBoundedMoney(
        value[field],
        `accounts[${index}].${field}`,
        0,
        TRANSACTION_VALIDATION.amount.max,
      );
    }
  }
  if (value.interestRate !== undefined) {
    requireFinite(value.interestRate, `accounts[${index}].interestRate`);
  }
}

function validateGuestDebt(debt: Debt, index: number, accountIds: Set<string>): void {
  const value = requireRecord(debt, `debts[${index}]`);
  if (typeof value.personName !== 'string' || value.personName.trim().length === 0) {
    throw new Error(`debts[${index}] no tiene persona válida.`);
  }
  if (!['lent', 'borrowed'].includes(String(value.type))) {
    throw new Error(`debts[${index}] no tiene tipo válido.`);
  }
  requireFinite(value.originalAmount, `debts[${index}].originalAmount`);
  requireFinite(value.remainingAmount, `debts[${index}].remainingAmount`);
  if (typeof value.isSettled !== 'boolean') {
    throw new Error(`debts[${index}].isSettled no es booleano.`);
  }
  requireAccountReference(accountIds, value.accountId, `debts[${index}].accountId`, true);
}

function validateLinkedTransaction(input: {
  transaction: Transaction;
  value: Record<string, unknown>;
  index: number;
  transactionIds: Set<string>;
  data: GuestLedgerData;
}): void {
  const { transaction, value, index, transactionIds, data } = input;
  if (value.linkedTransactionId === undefined) return;
  const linkedId = requireId(value.linkedTransactionId, `transactions[${index}].linkedTransactionId`);
  if (!transactionIds.has(linkedId)) {
    throw new Error(`transactions[${index}].linkedTransactionId referencia una transacción inexistente.`);
  }
  const linked = data.transactions.find(candidate => candidate.id === linkedId);
  if (linked?.linkedTransactionId !== value.id) {
    throw new Error(`transactions[${index}] no tiene un enlace recíproco válido.`);
  }
  const pair = validateLinkedCreditPaymentPair(transaction, linked, data.accounts);
  if (!pair.valid) {
    throw new Error(
      `transactions[${index}] tiene un vínculo de pago inválido (${pair.reason}); requiere reconciliación.`
    );
  }
}

function validateGuestTransaction(input: {
  transaction: Transaction;
  index: number;
  accountIds: Set<string>;
  transactionIds: Set<string>;
  debtIds: Set<string>;
  data: GuestLedgerData;
}): void {
  const { transaction, index, accountIds, transactionIds, debtIds, data } = input;
  const value = requireRecord(transaction, `transactions[${index}]`);
  if (!['income', 'expense', 'transfer'].includes(String(value.type))) {
    throw new Error(`transactions[${index}] no tiene tipo válido.`);
  }
  requireLedgerAmount(value.amount, `transactions[${index}].amount`);
  requireValidDate(value.date, `transactions[${index}].date`);
  if (typeof value.category !== 'string' || typeof value.description !== 'string') {
    throw new Error(`transactions[${index}] no tiene texto válido.`);
  }
  if (typeof value.paid !== 'boolean') {
    throw new Error(`transactions[${index}].paid no es booleano.`);
  }
  requireAccountReference(accountIds, value.accountId, `transactions[${index}].accountId`);
  if (value.type === 'transfer') {
    requireAccountReference(accountIds, value.toAccountId, `transactions[${index}].toAccountId`);
    if (value.toAccountId === value.accountId) {
      throw new Error(`transactions[${index}] referencia la misma cuenta de origen y destino.`);
    }
  }
  if (value.debtId !== undefined && !debtIds.has(requireId(value.debtId, `transactions[${index}].debtId`))) {
    throw new Error(`transactions[${index}].debtId referencia una deuda inexistente.`);
  }
  validateLinkedTransaction({ transaction, value, index, transactionIds, data });
}

function validateGuestRecurringPayment(
  payment: RecurringPayment,
  index: number,
  accountIds: Set<string>
): void {
  const value = requireRecord(payment, `recurringPayments[${index}]`);
  if (
    typeof value.name !== 'string'
    || value.name.trim().length === 0
    || typeof value.category !== 'string'
  ) {
    throw new Error(`recurringPayments[${index}] no tiene texto válido.`);
  }
  requireLedgerAmount(value.amount, `recurringPayments[${index}].amount`);
  if (
    typeof value.dueDay !== 'number'
    || !Number.isInteger(value.dueDay)
    || value.dueDay < 1
    || value.dueDay > 31
  ) {
    throw new Error(`recurringPayments[${index}].dueDay no es válido.`);
  }
  if (!['monthly', 'yearly'].includes(String(value.frequency))) {
    throw new Error(`recurringPayments[${index}] no tiene frecuencia válida.`);
  }
  if (typeof value.isActive !== 'boolean') {
    throw new Error(`recurringPayments[${index}].isActive no es booleano.`);
  }
  requireAccountReference(accountIds, value.accountId, `recurringPayments[${index}].accountId`, true);
}

export function validateGuestLedgerData(data: GuestLedgerData): void {
  if (!data || typeof data !== 'object') throw new Error('El guest ledger no es válido.');
  for (const key of GUEST_LEDGER_LEGACY_KEYS) {
    if (!Array.isArray(data[key])) throw new Error(`La colección ${key} no es válida.`);
  }

  const accountIds = requireUniqueIds(data.accounts, 'accounts');
  const transactionIds = requireUniqueIds(data.transactions, 'transactions');
  const debtIds = requireUniqueIds(data.debts, 'debts');
  requireUniqueIds(data.recurringPayments, 'recurringPayments');

  data.accounts.forEach(validateGuestAccount);
  data.debts.forEach((debt, index) => validateGuestDebt(debt, index, accountIds));
  data.transactions.forEach((transaction, index) => validateGuestTransaction({
    transaction, index, accountIds, transactionIds, debtIds, data,
  }));
  data.recurringPayments.forEach((payment, index) =>
    validateGuestRecurringPayment(payment, index, accountIds)
  );
}

const canonicalLedgerEffect = (
  transaction: Transaction,
  accounts: readonly Account[],
): Transaction => ({
  ...transaction,
  accountId: findAccountForTransaction(accounts, transaction.accountId)?.id ?? transaction.accountId,
  toAccountId: transaction.toAccountId
    ? findAccountForTransaction(accounts, transaction.toAccountId)?.id ?? transaction.toAccountId
    : undefined,
});

/** Revalida el delta contra la revisión que realmente ganará el commit. */
export function validateGuestAssetMutation(
  before: GuestLedgerData,
  after: GuestLedgerData,
): void {
  const beforeById = new Map(before.transactions.map(tx => [tx.id!, tx]));
  const afterById = new Map(after.transactions.map(tx => [tx.id!, tx]));
  const changedIds = new Set([...beforeById.keys(), ...afterById.keys()]);
  const changedBefore: Transaction[] = [];
  const changedAfter: Transaction[] = [];

  changedIds.forEach(id => {
    const previous = beforeById.get(id);
    const next = afterById.get(id);
    if (stableStringify(previous) === stableStringify(next)) return;
    if (previous) changedBefore.push(canonicalLedgerEffect(previous, before.accounts));
    if (next) changedAfter.push(canonicalLedgerEffect(next, after.accounts));
  });
  if (changedBefore.length === 0 && changedAfter.length === 0) return;

  const assets = after.accounts
    .filter(account => account.type === 'savings' || account.type === 'cash')
    .map(account => {
      const previousAccount = before.accounts.find(candidate => candidate.id === account.id);
      return {
        account,
        currentBalance: BalanceCalculator.calculateAccountBalance(
          previousAccount ?? account,
          before.transactions,
        ),
      };
    });

  planLedgerMutation({
    kind: 'edit',
    before: changedBefore,
    after: changedAfter,
    metadata: { mutationSource: 'manual' },
  }, assets);
}

const creditEffectForReferences = (
  referenceIds: readonly string[],
  transactions: readonly Transaction[],
): number => {
  const references = new Set(referenceIds);
  let effect = 0;
  transactions.forEach(transaction => {
    if (references.has(transaction.accountId)) {
      effect += getCreditDelta(transaction, transaction.accountId);
    }
    if (transaction.toAccountId && references.has(transaction.toAccountId)) {
      effect += getCreditDelta(transaction, transaction.toAccountId);
    }
  });
  return roundMoney(effect);
};

/**
 * Conserva `usedCredit` como autoridad persistida y aplica únicamente el delta
 * de las filas que la mutación agregó, quitó o cambió.
 */
export function applyGuestCreditAuthorityDelta(
  before: GuestLedgerData,
  after: GuestLedgerData,
): void {
  after.accounts = after.accounts.map(account => {
    if (account.type !== 'credit' || !account.id) return account;

    const afterReferences = getAccountReferenceIds(account);
    const beforeCards = before.accounts.filter(candidate => (
      candidate.type === 'credit'
      && getAccountReferenceIds(candidate).some(reference => afterReferences.includes(reference))
    ));
    const beforeReferences = Array.from(new Set(beforeCards.flatMap(getAccountReferenceIds)));
    const beforeEffect = creditEffectForReferences(beforeReferences, before.transactions);
    const afterEffect = creditEffectForReferences(afterReferences, after.transactions);
    const ledgerDelta = roundMoney(afterEffect - beforeEffect);
    if (ledgerDelta === 0) return account;

    const authorityAccounts = beforeCards.length > 0 ? beforeCards : [account];
    const authorities = authorityAccounts.map(getCreditAuthorityState);
    if (authorities.some(authority => !authority.ready || authority.usedCredit === null)) {
      throw new Error(
        `La tarjeta ${account.name} requiere reconciliación antes de cambiar su deuda.`
      );
    }
    const persistedAuthority = authorities.reduce<number>(
      (sum, authority) => sum + authority.usedCredit!,
      0,
    );
    const nextAuthority = roundMoney(persistedAuthority + ledgerDelta);
    if (nextAuthority < 0) {
      throw new Error('No puedes pagar más de lo que debes en la tarjeta.');
    }
    return { ...account, usedCredit: nextAuthority };
  });
}
