'use client';

import React, { useMemo, useState } from 'react';
import { Check, Loader2, XCircle } from 'lucide-react';
import type { ChatAction } from '../../../lib/gemini';
import type { Account, Categories } from '../../../types/finance';
import { formatCurrency } from '../../../utils/formatters';
import {
  BudgetActionBody,
  TransactionActionBody,
  TransferActionBody,
} from './ChatActionEditors';

type RecurringAction = Extract<ChatAction, { type: 'add_recurring_payment' }>;
type UpdateCategoryAction = Extract<ChatAction, { type: 'update_category' }>;
type BulkCategoryAction = Extract<ChatAction, { type: 'bulk_update_category' }>;
type AddCategoryAction = Extract<ChatAction, { type: 'add_category' }>;

const RecurringActionBody: React.FC<{ action: RecurringAction }> = ({ action }) => {
  const d = action.data;
  return (
    <div className="space-y-1.5">
      <p className="font-semibold text-sm flex items-center gap-2">
        <span className="text-lg">🔁</span>
        Crear pago periódico
      </p>
      <div className="text-xs space-y-1 text-foreground bg-card rounded-lg p-2 border border-border">
        <p className="flex justify-between"><span className="font-medium">Nombre:</span> <span className="font-semibold">{d.name}</span></p>
        <p className="flex justify-between"><span className="font-medium">Monto:</span> <span className="font-semibold text-primary-on-surface">{formatCurrency(d.amount)}</span></p>
        <p className="flex justify-between"><span className="font-medium">Categoría:</span> <span>{d.category}</span></p>
        <p className="flex justify-between"><span className="font-medium">Día de pago:</span> <span>Día {d.dueDay} ({d.frequency === 'yearly' ? 'Anual' : 'Mensual'})</span></p>
        {d.accountName && (
          <p className="flex justify-between"><span className="font-medium">Cuenta:</span> <span>{d.accountName}</span></p>
        )}
      </div>
    </div>
  );
};

const UpdateCategoryActionBody: React.FC<{ action: UpdateCategoryAction }> = ({ action }) => {
  const d = action.data;
  return (
    <div className="space-y-1.5">
      <p className="font-semibold text-sm flex items-center gap-2">
        <span className="text-lg">🏷️</span>
        Recategorizar transacción
      </p>
      <div className="text-xs space-y-1 text-foreground bg-card rounded-lg p-2 border border-border">
        <p><span className="font-medium">Transacción:</span> {d.description}</p>
        <p className="flex items-center gap-2">
          <span className="px-2 py-0.5 bg-muted rounded">{d.oldCategory}</span>
          <span>→</span>
          <span className="px-2 py-0.5 bg-surface-primary text-primary-text rounded font-medium">{d.newCategory}</span>
        </p>
      </div>
    </div>
  );
};

const BulkCategoryActionBody: React.FC<{ action: BulkCategoryAction }> = ({ action }) => {
  const updates = action.data.updates;
  return (
    <div className="space-y-1.5">
      <p className="font-semibold text-sm flex items-center gap-2">
        <span className="text-lg">🏷️</span>
        Recategorizar {updates.length} transacciones
      </p>
      <div className="text-xs space-y-1 text-foreground bg-card rounded-lg p-2 border border-border max-h-32 overflow-y-auto scrollbar-thin">
        {updates.map((u) => (
          <p key={u.transactionId} className="flex items-center gap-1.5 py-0.5">
            <span className="text-primary-on-surface">•</span>
            <span className="flex-1 truncate">{u.description}</span>
            <span className="text-[10px] text-muted-foreground">→</span>
            <span className="text-primary-on-surface font-medium">{u.newCategory}</span>
          </p>
        ))}
      </div>
    </div>
  );
};

const AddCategoryActionBody: React.FC<{ action: AddCategoryAction }> = ({ action }) => {
  const d = action.data;
  return (
    <div className="space-y-1.5">
      <p className="font-semibold text-sm flex items-center gap-2">
        <span className="text-lg">➕</span>
        Crear categoría
      </p>
      <div className="text-xs text-foreground bg-card rounded-lg p-2 border border-border">
        <p className="flex justify-between"><span className="font-medium">Nombre:</span> <span className="font-semibold">{d.name}</span></p>
        <p className="flex justify-between"><span className="font-medium">Tipo:</span> <span>{d.categoryType === 'expense' ? '📉 Gasto' : '📈 Ingreso'}</span></p>
      </div>
    </div>
  );
};

export interface ChatActionCardProps {
  action: ChatAction;
  accounts: Account[];
  categories: Categories;
  isExecuting: boolean;
  onActionChange?: (updated: ChatAction) => void;
  onConfirm: () => void;
  onReject: () => void;
}

/**
 * Tarjeta de confirmación de acciones sugeridas por el asistente,
 * con edición en línea previa a la confirmación.
 */
export const ChatActionCard: React.FC<ChatActionCardProps> = ({
  action,
  accounts,
  categories,
  isExecuting,
  onActionChange,
  onConfirm,
  onReject,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const selectableAccounts = useMemo(() => accounts.filter(a => !a.archived), [accounts]);
  const toggleEditing = () => setIsEditing(prev => !prev);

  const renderSummary = () => {
    switch (action.type) {
      case 'add_transaction':
        return (
          <TransactionActionBody
            action={action}
            selectableAccounts={selectableAccounts}
            categories={categories}
            isEditing={isEditing}
            onToggleEdit={toggleEditing}
            onActionChange={onActionChange}
          />
        );
      case 'add_transfer':
        return (
          <TransferActionBody
            action={action}
            selectableAccounts={selectableAccounts}
            isEditing={isEditing}
            onToggleEdit={toggleEditing}
            onActionChange={onActionChange}
          />
        );
      case 'upsert_budget':
        return (
          <BudgetActionBody
            action={action}
            categories={categories}
            isEditing={isEditing}
            onToggleEdit={toggleEditing}
            onActionChange={onActionChange}
          />
        );
      case 'add_recurring_payment':
        return <RecurringActionBody action={action} />;
      case 'update_category':
        return <UpdateCategoryActionBody action={action} />;
      case 'bulk_update_category':
        return <BulkCategoryActionBody action={action} />;
      case 'add_category':
        return <AddCategoryActionBody action={action} />;
    }
  };

  return (
    <div className="bg-muted border border-border rounded-xl p-3 space-y-2.5 shadow-sm animate-in fade-in duration-200">
      {renderSummary()}
      <div className="flex gap-2 pt-1">
        <button
          type="button"
          onClick={onConfirm}
          disabled={isExecuting}
          className="min-h-11 flex-1 flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-primary-solid text-primary-foreground hover:opacity-90 disabled:opacity-50 transition-opacity"
        >
          {isExecuting ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
          {isExecuting ? 'Ejecutando...' : 'Confirmar'}
        </button>
        <button
          type="button"
          onClick={onReject}
          disabled={isExecuting}
          className="min-h-11 flex-1 flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-card text-foreground border border-border hover:bg-muted disabled:opacity-50 transition-colors"
        >
          <XCircle size={14} />
          Cancelar
        </button>
      </div>
    </div>
  );
};
