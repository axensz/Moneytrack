'use client';

import React from 'react';
import { Edit2 } from 'lucide-react';
import type { ChatAction } from '../../../lib/gemini';
import type { Account, Categories } from '../../../types/finance';
import {
  formatCurrency,
  formatNumberForInput,
  parseCurrency,
  unformatNumber,
} from '../../../utils/formatters';

type TransactionAction = Extract<ChatAction, { type: 'add_transaction' }>;
type TransferAction = Extract<ChatAction, { type: 'add_transfer' }>;
type BudgetAction = Extract<ChatAction, { type: 'upsert_budget' }>;

const parsePositiveAmount = (raw: string, fallback: number): number => {
  const nextAmount = parseCurrency(unformatNumber(raw));
  return Number.isFinite(nextAmount) && nextAmount > 0 ? nextAmount : fallback;
};

interface EditableActionHeaderProps {
  icon: string;
  title: string;
  isEditing: boolean;
  canEdit: boolean;
  onToggleEdit: () => void;
}

const EditableActionHeader: React.FC<EditableActionHeaderProps> = ({
  icon,
  title,
  isEditing,
  canEdit,
  onToggleEdit,
}) => (
  <div className="flex items-center justify-between gap-2">
    <p className="font-semibold text-sm flex items-center gap-2">
      <span className="text-lg">{icon}</span>
      {title}
    </p>
    {canEdit && (
      <button
        type="button"
        onClick={onToggleEdit}
        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-primary hover:bg-surface-primary rounded-md transition-colors"
      >
        <Edit2 size={11} />
        {isEditing ? 'Listo' : 'Editar'}
      </button>
    )}
  </div>
);

interface TransactionActionBodyProps {
  action: TransactionAction;
  selectableAccounts: Account[];
  categories: Categories;
  isEditing: boolean;
  onToggleEdit: () => void;
  onActionChange?: (updated: ChatAction) => void;
}

export const TransactionActionBody: React.FC<TransactionActionBodyProps> = ({
  action,
  selectableAccounts,
  categories,
  isEditing,
  onToggleEdit,
  onActionChange,
}) => {
  const d = action.data;
  const catOptions = d.txType === 'income' ? categories.income : categories.expense;
  const allCategories = catOptions.includes(d.category) ? catOptions : [d.category, ...catOptions];

  return (
    <div className="space-y-1.5">
      <EditableActionHeader
        icon={d.txType === 'income' ? '📈' : '📉'}
        title={d.txType === 'income' ? 'Agregar ingreso' : 'Agregar gasto'}
        isEditing={isEditing}
        canEdit={Boolean(onActionChange)}
        onToggleEdit={onToggleEdit}
      />
      {isEditing && onActionChange ? (
        <div className="text-xs space-y-2 text-foreground bg-card rounded-lg p-2.5 border border-border">
          <div>
            <label className="block text-[10px] font-medium text-muted-foreground mb-0.5">Monto</label>
            <input
              type="text"
              inputMode="decimal"
              aria-label="Editar monto de la acción"
              value={formatNumberForInput(d.amount)}
              onChange={(e) => onActionChange({
                ...action,
                data: { ...d, amount: parsePositiveAmount(e.target.value, d.amount) },
              })}
              className="w-full px-2 py-1 rounded border border-border bg-input text-foreground text-xs"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] font-medium text-muted-foreground mb-0.5">Categoría</label>
              <select
                aria-label="Editar categoría de la acción"
                value={d.category}
                onChange={(e) => onActionChange({ ...action, data: { ...d, category: e.target.value } })}
                className="w-full px-2 py-1 rounded border border-border bg-input text-foreground text-xs"
              >
                {allCategories.map(cat => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-medium text-muted-foreground mb-0.5">Cuenta</label>
              <select
                aria-label="Editar cuenta de la acción"
                value={d.accountId}
                onChange={(e) => {
                  const acc = selectableAccounts.find(a => a.id === e.target.value);
                  if (!acc?.id) return;
                  onActionChange({
                    ...action,
                    data: { ...d, accountId: acc.id, accountName: acc.name },
                  });
                }}
                className="w-full px-2 py-1 rounded border border-border bg-input text-foreground text-xs"
              >
                {selectableAccounts.map(acc => (
                  <option key={acc.id} value={acc.id}>{acc.name}</option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-[10px] font-medium text-muted-foreground mb-0.5">Descripción</label>
            <input
              type="text"
              aria-label="Editar descripción de la acción"
              value={d.description}
              onChange={(e) => onActionChange({ ...action, data: { ...d, description: e.target.value } })}
              className="w-full px-2 py-1 rounded border border-border bg-input text-foreground text-xs"
            />
          </div>
        </div>
      ) : (
        <div className="text-xs space-y-1 text-foreground bg-card rounded-lg p-2 border border-border">
          <p className="flex justify-between"><span className="font-medium">Monto:</span> <span className="font-semibold text-primary">{formatCurrency(d.amount)}</span></p>
          <p className="flex justify-between"><span className="font-medium">Categoría:</span> <span className="font-medium">{d.category}</span></p>
          <p className="flex justify-between"><span className="font-medium">Descripción:</span> <span>{d.description}</span></p>
          <p className="flex justify-between"><span className="font-medium">Cuenta:</span> <span>{d.accountName}</span></p>
          <p className="flex justify-between"><span className="font-medium">Estado:</span> <span className={d.paid ? 'text-success' : 'text-warning'}>{d.paid ? '✓ Pagado' : '⏳ Pendiente'}</span></p>
        </div>
      )}
    </div>
  );
};

interface TransferActionBodyProps {
  action: TransferAction;
  selectableAccounts: Account[];
  isEditing: boolean;
  onToggleEdit: () => void;
  onActionChange?: (updated: ChatAction) => void;
}

export const TransferActionBody: React.FC<TransferActionBodyProps> = ({
  action,
  selectableAccounts,
  isEditing,
  onToggleEdit,
  onActionChange,
}) => {
  const d = action.data;
  return (
    <div className="space-y-1.5">
      <EditableActionHeader
        icon="🔄"
        title="Transferir entre cuentas"
        isEditing={isEditing}
        canEdit={Boolean(onActionChange)}
        onToggleEdit={onToggleEdit}
      />
      {isEditing && onActionChange ? (
        <div className="text-xs space-y-2 text-foreground bg-card rounded-lg p-2.5 border border-border">
          <div>
            <label className="block text-[10px] font-medium text-muted-foreground mb-0.5">Monto</label>
            <input
              type="text"
              inputMode="decimal"
              aria-label="Editar monto de transferencia"
              value={formatNumberForInput(d.amount)}
              onChange={(e) => onActionChange({
                ...action,
                data: { ...d, amount: parsePositiveAmount(e.target.value, d.amount) },
              })}
              className="w-full px-2 py-1 rounded border border-border bg-input text-foreground text-xs"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] font-medium text-muted-foreground mb-0.5">Origen</label>
              <select
                value={d.fromAccountId}
                onChange={(e) => {
                  const acc = selectableAccounts.find(a => a.id === e.target.value);
                  if (!acc?.id) return;
                  onActionChange({
                    ...action,
                    data: { ...d, fromAccountId: acc.id, fromAccountName: acc.name },
                  });
                }}
                className="w-full px-2 py-1 rounded border border-border bg-input text-foreground text-xs"
              >
                {selectableAccounts.filter(a => a.type !== 'credit').map(acc => (
                  <option key={acc.id} value={acc.id}>{acc.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-medium text-muted-foreground mb-0.5">Destino</label>
              <select
                value={d.toAccountId}
                onChange={(e) => {
                  const acc = selectableAccounts.find(a => a.id === e.target.value);
                  if (!acc?.id) return;
                  onActionChange({
                    ...action,
                    data: { ...d, toAccountId: acc.id, toAccountName: acc.name },
                  });
                }}
                className="w-full px-2 py-1 rounded border border-border bg-input text-foreground text-xs"
              >
                {selectableAccounts.filter(a => a.id !== d.fromAccountId).map(acc => (
                  <option key={acc.id} value={acc.id}>{acc.name}</option>
                ))}
              </select>
            </div>
          </div>
        </div>
      ) : (
        <div className="text-xs space-y-1 text-foreground bg-card rounded-lg p-2 border border-border">
          <p className="flex justify-between"><span className="font-medium">Monto:</span> <span className="font-semibold text-primary">{formatCurrency(d.amount)}</span></p>
          <p className="flex justify-between"><span className="font-medium">Desde:</span> <span>{d.fromAccountName}</span></p>
          <p className="flex justify-between"><span className="font-medium">Hacia:</span> <span>{d.toAccountName}</span></p>
          <p className="flex justify-between"><span className="font-medium">Descripción:</span> <span>{d.description}</span></p>
        </div>
      )}
    </div>
  );
};

interface BudgetActionBodyProps {
  action: BudgetAction;
  categories: Categories;
  isEditing: boolean;
  onToggleEdit: () => void;
  onActionChange?: (updated: ChatAction) => void;
}

export const BudgetActionBody: React.FC<BudgetActionBodyProps> = ({
  action,
  categories,
  isEditing,
  onToggleEdit,
  onActionChange,
}) => {
  const d = action.data;
  const allCategories = categories.expense.includes(d.category)
    ? categories.expense
    : [d.category, ...categories.expense];

  return (
    <div className="space-y-1.5">
      <EditableActionHeader
        icon="🎯"
        title="Configurar presupuesto mensual"
        isEditing={isEditing}
        canEdit={Boolean(onActionChange)}
        onToggleEdit={onToggleEdit}
      />
      {isEditing && onActionChange ? (
        <div className="text-xs space-y-2 text-foreground bg-card rounded-lg p-2.5 border border-border">
          <div>
            <label className="block text-[10px] font-medium text-muted-foreground mb-0.5">Categoría</label>
            <select
              value={d.category}
              onChange={(e) => onActionChange({ ...action, data: { ...d, category: e.target.value } })}
              className="w-full px-2 py-1 rounded border border-border bg-input text-foreground text-xs"
            >
              {allCategories.map(cat => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-medium text-muted-foreground mb-0.5">Tope mensual</label>
            <input
              type="text"
              inputMode="decimal"
              value={formatNumberForInput(d.amount)}
              onChange={(e) => onActionChange({
                ...action,
                data: { ...d, amount: parsePositiveAmount(e.target.value, d.amount) },
              })}
              className="w-full px-2 py-1 rounded border border-border bg-input text-foreground text-xs"
            />
          </div>
        </div>
      ) : (
        <div className="text-xs space-y-1 text-foreground bg-card rounded-lg p-2 border border-border">
          <p className="flex justify-between"><span className="font-medium">Categoría:</span> <span className="font-semibold">{d.category}</span></p>
          <p className="flex justify-between"><span className="font-medium">Límite mensual:</span> <span className="font-semibold text-primary">{formatCurrency(d.amount)}</span></p>
        </div>
      )}
    </div>
  );
};
