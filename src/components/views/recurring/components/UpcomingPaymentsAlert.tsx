'use client';

import React from 'react';
import { AlertTriangle } from 'lucide-react';
import type { RecurringPayment } from '../../../../types/finance';

type AlertTone = 'warning' | 'destructive';

interface PaymentsAlertProps {
  payments: RecurringPayment[];
  title: string;
  getLabel: (payment: RecurringPayment) => string;
  formatCurrency: (amount: number) => string;
  tone?: AlertTone;
}

const TONE_STYLES: Record<AlertTone, { container: string; icon: string; title: string }> = {
  warning: {
    container: 'bg-warning-muted border-warning',
    icon: 'text-warning',
    title: 'text-warning',
  },
  destructive: {
    container: 'bg-destructive-muted border-destructive',
    icon: 'text-destructive',
    title: 'text-destructive',
  },
};

/**
 * Alerta de pagos próximos a vencer (warning) o vencidos (destructive).
 */
export const UpcomingPaymentsAlert: React.FC<PaymentsAlertProps> = ({
  payments,
  title,
  getLabel,
  formatCurrency,
  tone = 'warning',
}) => {
  if (payments.length === 0) return null;

  const styles = TONE_STYLES[tone];

  return (
    <div className={`border rounded-xl p-3.5 sm:p-4 ${styles.container}`}>
      <div className="flex items-center gap-2 mb-2.5 sm:mb-3">
        <AlertTriangle size={18} className={`${styles.icon} shrink-0`} aria-hidden="true" />
        <h3 className={`text-sm sm:text-base font-semibold ${styles.title}`}>
          {title} ({payments.length})
        </h3>
      </div>
      <div className="space-y-2">
        {payments.map((payment) => (
          <div
            key={payment.id}
            className="flex items-center justify-between gap-3 bg-card rounded-lg p-3"
          >
            <div className="min-w-0">
              <span className="break-words font-medium text-foreground">
                {payment.name}
              </span>
              <span className="text-sm text-muted-foreground">
                {' '}
                {getLabel(payment)}
              </span>
            </div>
            <span className="shrink-0 font-semibold font-mono tabular-nums text-foreground">
              {formatCurrency(payment.amount)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};
