import type React from 'react';
import { TRANSFER_CATEGORY, UI_LABELS } from '@/config/constants';
import type { Account, Categories, NewTransaction } from '@/types/finance';

export function TransactionAccountField({
  newTransaction,
  setNewTransaction,
  selectableAccounts,
}: {
  newTransaction: NewTransaction;
  setNewTransaction: React.Dispatch<React.SetStateAction<NewTransaction>>;
  selectableAccounts: Account[];
}) {
  return (
    <div className="order-4 md:col-span-2 lg:col-span-5">
      <label htmlFor="tx-form-account" className="label-base">Cuenta</label>
      <select
        id="tx-form-account"
        value={newTransaction.accountId}
        onChange={e => setNewTransaction({ ...newTransaction, accountId: e.target.value })}
        className="input-base"
      >
        {selectableAccounts.map(acc => (
          <option key={acc.id} value={acc.id}>
            {acc.name} {acc.isDefault ? UI_LABELS.forms.defaultAccount : ''}
          </option>
        ))}
      </select>
    </div>
  );
}

export function TransactionTypeSelector({
  newTransaction,
  setNewTransaction,
  isCreditCard,
}: {
  newTransaction: NewTransaction;
  setNewTransaction: React.Dispatch<React.SetStateAction<NewTransaction>>;
  isCreditCard: boolean;
}) {
  return (
    <div className="order-1 md:col-span-2 lg:col-span-12">
      <span className="label-base" id="tx-form-type-label">Tipo</span>
      <div className="flex gap-2" role="group" aria-labelledby="tx-form-type-label">
        <button
          type="button"
          aria-pressed={newTransaction.type === 'expense'}
          onClick={() => setNewTransaction({ ...newTransaction, type: 'expense', category: '', toAccountId: '' })}
          className={`btn-type ${newTransaction.type === 'expense'
            ? 'btn-type-active-destructive'
            : 'btn-type-inactive'}`}
        >
          {UI_LABELS.transactionTypes.expense}
        </button>
        <button
          type="button"
          aria-pressed={newTransaction.type === 'income'}
          onClick={() => setNewTransaction({ ...newTransaction, type: 'income', category: '', toAccountId: '' })}
          className={`btn-type ${newTransaction.type === 'income'
            ? 'btn-type-active-success'
            : 'btn-type-inactive'}`}
        >
          {isCreditCard ? 'Pagar' : UI_LABELS.transactionTypes.income}
        </button>
        {!isCreditCard && (
          <button
            type="button"
            aria-pressed={newTransaction.type === 'transfer'}
            onClick={() => setNewTransaction({
              ...newTransaction,
              type: 'transfer',
              category: TRANSFER_CATEGORY,
              toAccountId: '',
            })}
            className={`btn-type ${newTransaction.type === 'transfer'
              ? 'btn-type-active-info'
              : 'btn-type-inactive'}`}
          >
            {UI_LABELS.transactionTypes.transfer}
          </button>
        )}
      </div>
    </div>
  );
}

export function TransactionTargetField({
  newTransaction,
  setNewTransaction,
  isCreditCard,
  selectableAccounts,
  categories,
}: {
  newTransaction: NewTransaction;
  setNewTransaction: React.Dispatch<React.SetStateAction<NewTransaction>>;
  isCreditCard: boolean;
  selectableAccounts: Account[];
  categories: Categories;
}) {
  const isCardPayment = isCreditCard && newTransaction.type === 'income';
  const label = newTransaction.type === 'transfer'
    ? 'Cuenta Destino'
    : isCardPayment ? 'Desde qué cuenta' : 'Categoría';
  const otherAccounts = selectableAccounts.filter(acc => acc.id !== newTransaction.accountId);

  return (
    <div className="order-3 lg:col-span-4">
      <label htmlFor="tx-form-target" className="label-base">{label}</label>
      {newTransaction.type === 'transfer' ? (
        <select
          id="tx-form-target"
          value={newTransaction.toAccountId}
          onChange={e => setNewTransaction({ ...newTransaction, toAccountId: e.target.value })}
          className="input-base"
        >
          <option value="">{UI_LABELS.forms.selectDestination}</option>
          {otherAccounts.length === 0 ? (
            <option value="" disabled>No hay otras cuentas disponibles</option>
          ) : (
            otherAccounts.map(acc => (
              <option key={acc.id} value={acc.id}>{acc.name}</option>
            ))
          )}
        </select>
      ) : isCardPayment ? (
        <select
          id="tx-form-target"
          value={newTransaction.toAccountId}
          onChange={e => setNewTransaction({ ...newTransaction, toAccountId: e.target.value })}
          className="input-base"
        >
          <option value="">Pago externo (sin cuenta origen)</option>
          {otherAccounts
            .filter(acc => acc.type !== 'credit')
            .map(acc => (
              <option key={acc.id} value={acc.id}>{acc.name}</option>
            ))}
        </select>
      ) : (
        <select
          id="tx-form-target"
          value={newTransaction.category}
          onChange={e => setNewTransaction({ ...newTransaction, category: e.target.value })}
          className="input-base"
        >
          <option value="">{UI_LABELS.forms.selectCategory}</option>
          {categories[newTransaction.type].map(cat => (
            <option key={cat} value={cat}>{cat}</option>
          ))}
        </select>
      )}
    </div>
  );
}
