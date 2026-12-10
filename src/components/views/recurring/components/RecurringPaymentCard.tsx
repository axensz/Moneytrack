'use client';

import React, { useState, memo } from 'react';
import {
  Edit2,
  Trash2,
  CheckCircle2,
  Check,
  Clock,
  AlertTriangle,
  CalendarDays,
  History,
  ChevronDown,
  ChevronUp,
  Zap,
  Wifi,
  Home,
  ShoppingCart,
  Smartphone,
  Car,
  Heart,
  GraduationCap,
  Coffee,
  Film,
} from 'lucide-react';
import type { RecurringPayment, Account, Transaction } from '../../../../types/finance';
import { useUIPreferences } from '@/contexts/UIPreferencesContext';
import { isLastDayOfMonth } from '../../../../utils/recurringDates';

// Mapeo de categorías a iconos mejorados
const CATEGORY_ICONS: Record<string, React.ElementType> = {
  'Servicios': Zap,
  'Internet': Wifi,
  'Arriendo': Home,
  'Supermercado': ShoppingCart,
  'Telefonía': Smartphone,
  'Transporte': Car,
  'Salud': Heart,
  'Educación': GraduationCap,
  'Entretenimiento': Film,
  'Suscripciones': Coffee,
};

interface RecurringPaymentCardProps {
  payment: RecurringPayment;
  isPaid: boolean;
  daysUntilDue: number;
  daysOverdue: number;
  nextDueDate: Date;
  account?: Account;
  history: Transaction[];
  formatCurrency: (amount: number) => string;
  onEdit: () => void;
  onDelete: () => void;
  onMarkPaid: () => void;
  onDeletePayment: (transaction: Transaction) => void;
}

/**
 * Card individual de pago periódico
 * Muestra estado, próximo vencimiento e historial expandible
 */
export const RecurringPaymentCard: React.FC<RecurringPaymentCardProps> = memo(({
  payment,
  isPaid,
  daysUntilDue,
  daysOverdue,
  nextDueDate,
  account,
  history,
  formatCurrency,
  onEdit,
  onDelete,
  onMarkPaid,
  onDeletePayment,
}) => {
  const { hideBalances } = useUIPreferences();
  const [isExpanded, setIsExpanded] = useState(false);

  const displayAmount = (amount: number) => hideBalances ? '••••••' : formatCurrency(amount);
  const isPaymentOverdue = !isPaid && daysOverdue > 0;

  // Obtener icono según categoría
  const CategoryIcon = CATEGORY_ICONS[payment.category] || CalendarDays;

  const getCardClasses = () => {
    const base = 'border rounded-xl overflow-hidden transition-colors';

    if (isPaid) {
      return `${base} border-success/40 bg-success-muted/60`;
    }

    if (isPaymentOverdue) {
      return `${base} border-destructive/50 bg-destructive-muted/60`;
    }

    if (daysUntilDue <= 3) {
      return `${base} border-warning/50 bg-warning-muted/60`;
    }

    return `${base} border-border bg-card`;
  };

  const getStatusIcon = () => {
    if (isPaid) {
      return (
        <CheckCircle2
          size={18}
          className="text-success flex-shrink-0"
          aria-hidden="true"
        />
      );
    }

    if (isPaymentOverdue) {
      return (
        <AlertTriangle
          size={18}
          className="text-destructive flex-shrink-0"
          aria-hidden="true"
        />
      );
    }

    if (daysUntilDue <= 3) {
      return (
        <AlertTriangle
          size={18}
          className="text-warning flex-shrink-0"
          aria-hidden="true"
        />
      );
    }

    return <Clock size={18} className="text-muted-foreground flex-shrink-0" aria-hidden="true" />;
  };

  const getDueText = () => {
    if (daysUntilDue === 0) return '(Hoy)';
    if (daysUntilDue === 1) return '(Mañana)';
    return `(en ${daysUntilDue} días)`;
  };

  // Distintivo textual para "próximo a vencer": no depender solo del color ámbar.
  const isSoon = !isPaid && !isPaymentOverdue && daysUntilDue <= 3;
  const soonChipText =
    daysUntilDue <= 0 ? 'Vence hoy' : daysUntilDue === 1 ? 'Vence mañana' : `Vence en ${daysUntilDue} días`;

  // Día de vencimiento legible (centinela "último día" → texto explícito).
  const dueDayLabel = isLastDayOfMonth(payment.dueDay) ? 'Último día' : `Día ${payment.dueDay}`;

  return (
    <div className={getCardClasses()}>
      <div className="p-4">
        {/* Header */}
        <div className="flex items-start justify-between gap-4">
          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2 mb-1">
              {getStatusIcon()}
              <h4 className="font-semibold text-foreground truncate">
                {payment.name}
              </h4>
              <span className="flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
                <CategoryIcon size={12} aria-hidden="true" />
                {payment.category}
              </span>
              {isSoon && (
                <span className="flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full bg-warning-muted text-warning">
                  <Clock size={12} aria-hidden="true" />
                  {soonChipText}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
              <span className="flex items-center gap-1">
                <CalendarDays size={14} />
                {dueDayLabel} •{' '}
                {payment.frequency === 'monthly' ? 'Mensual' : 'Anual'}
              </span>
              {account && <span>{account.name}</span>}
            </div>

            {!isPaid && (
              <p className="text-sm mt-2">
                {isPaymentOverdue ? (
                  <span className="text-destructive font-semibold">
                    Venció hace {daysOverdue} {daysOverdue === 1 ? 'día' : 'días'} · {dueDayLabel.toLowerCase()}
                  </span>
                ) : (
                  <span
                    className={
                      daysUntilDue <= 3
                        ? 'text-warning font-medium'
                        : 'text-muted-foreground'
                    }
                  >
                    Próximo:{' '}
                    {nextDueDate.toLocaleDateString('es-CO', {
                      day: 'numeric',
                      month: 'short',
                    })}{' '}
                    {getDueText()}
                  </span>
                )}
              </p>
            )}
          </div>

          {/* Amount */}
          <div className="text-right flex-shrink-0">
            <p className="text-xl font-bold font-mono tabular-nums text-foreground">
              {displayAmount(payment.amount)}
            </p>
            {isPaid && (
              <span className="inline-flex items-center gap-1 text-xs text-success font-medium">
                <Check size={12} className="flex-shrink-0" aria-hidden="true" />
                Pagado este mes
              </span>
            )}
          </div>
        </div>

        {/* Actions */}
        <div className="flex items-center justify-between gap-1.5 mt-4 pt-3 border-t border-border/70">
          <button
            type="button"
            onClick={() => setIsExpanded(!isExpanded)}
            className="text-sm text-muted-foreground hover:text-primary-on-surface flex items-center gap-1 px-2 py-2 rounded-lg hover:bg-primary/10 transition-colors min-h-[44px] whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <History size={15} aria-hidden="true" />
            Historial
            {isExpanded ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
          </button>

          <div className="flex items-center gap-1">
            {!isPaid && (
              <button
                type="button"
                onClick={onMarkPaid}
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 min-h-[44px] text-xs sm:text-sm font-semibold text-success bg-success-muted hover:opacity-90 rounded-lg transition-opacity whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                title="Marcar como pagado"
              >
                <Check size={15} aria-hidden="true" />
                Ya pagó
              </button>
            )}
            <button
              type="button"
              onClick={onEdit}
              aria-label={`Editar ${payment.name}`}
              className="inline-flex items-center justify-center p-2 min-h-[44px] min-w-[44px] text-muted-foreground hover:text-primary-on-surface hover:bg-primary/10 rounded-lg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              title="Editar"
            >
              <Edit2 size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onDelete}
              aria-label={`Eliminar ${payment.name}`}
              className="inline-flex items-center justify-center p-2 min-h-[44px] min-w-[44px] text-muted-foreground hover:text-destructive hover:bg-destructive-muted rounded-lg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-destructive"
              title="Eliminar"
            >
              <Trash2 size={16} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {/* Expanded history */}
      {isExpanded && (
        <PaymentHistory history={history} formatCurrency={formatCurrency} onDeletePayment={onDeletePayment} />
      )}
    </div>
  );
});

RecurringPaymentCard.displayName = 'RecurringPaymentCard';

// Sub-componente para historial
interface PaymentHistoryProps {
  history: Transaction[];
  formatCurrency: (amount: number) => string;
  onDeletePayment: (transaction: Transaction) => void;
}

const PaymentHistory: React.FC<PaymentHistoryProps> = memo(({
  history,
  formatCurrency,
  onDeletePayment,
}) => {
  const { hideBalances } = useUIPreferences();
  const displayAmount = (amount: number) => hideBalances ? '••••••' : formatCurrency(amount);

  return (
    <div className="px-4 pb-4 border-t border-gray-100 dark:border-gray-700 bg-gray-50 dark:bg-gray-900/50">
      <h5 className="text-sm font-medium text-gray-700 dark:text-gray-300 my-3">
        Últimos pagos
      </h5>
      {history.length === 0 ? (
        <p className="text-sm text-muted-foreground">Sin historial de pagos</p>
      ) : (
        <div className="space-y-2">
          {history.map((t) => (
            <div
              key={t.id}
              className="flex items-center justify-between gap-2 text-sm bg-white dark:bg-gray-800 rounded-lg p-2"
            >
              <span className="text-muted-foreground">
                {new Date(t.date).toLocaleDateString('es-CO', {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                })}
              </span>
              <div className="flex items-center gap-2">
                <span className="font-medium text-gray-900 dark:text-gray-100">
                  {displayAmount(t.amount)}
                </span>
                <button
                  onClick={() => onDeletePayment(t)}
                  className="flex items-center justify-center p-1.5 text-muted-foreground hover:text-destructive hover:bg-destructive-muted rounded-lg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-destructive"
                  title="Eliminar este pago"
                  aria-label="Eliminar este pago"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
});

PaymentHistory.displayName = 'PaymentHistory';
