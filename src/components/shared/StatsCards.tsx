import React, { memo } from 'react';
import { TrendingUp, TrendingDown, Eye, EyeOff, Calendar, Info } from 'lucide-react';
import { useUIPreferences } from '@/contexts/UIPreferencesContext';
import { BalanceSettling } from './BalanceSettling';

interface StatsCardsProps {
  totalBalance: number;
  totalIncome: number;
  totalExpenses: number;
  pendingExpenses: number;
  formatCurrency: (amount: number) => string;
  /** Cuando no hay cuentas creadas, muestra un mensaje orientativo bajo las tarjetas */
  hasAccounts?: boolean;
  /**
   * true mientras el historial completo del saldo todavía se carga: muestra
   * "Calculando…" en vez de un
   * número transitorio incorrecto.
   */
  balanceSettling?: boolean;
}

export const StatsCards: React.FC<StatsCardsProps> = memo(({
  totalBalance,
  totalIncome,
  totalExpenses,
  pendingExpenses,
  formatCurrency,
  hasAccounts = true,
  balanceSettling = false,
}) => {
  const { hideBalances, setHideBalances } = useUIPreferences();
  const privacyLabel = hideBalances ? 'Mostrar valores' : 'Ocultar valores';

  const displayValue = (value: number) => hideBalances ? '••••••' : formatCurrency(value);

  return (
    <section data-testid="ledger-overview" className="mb-4 sm:mb-5 md:mb-6" aria-labelledby="ledger-overview-title">
      <div className="mb-2 flex min-w-0 items-center justify-between gap-2 sm:mb-3">
        <h2 id="ledger-overview-title" className="min-w-0 text-base font-bold text-foreground">Resumen general</h2>
        <button
          type="button"
          onClick={() => setHideBalances(!hideBalances)}
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          aria-label={privacyLabel}
          title={privacyLabel}
          aria-pressed={hideBalances}
        >
          {hideBalances
            ? <Eye size={20} aria-hidden="true" />
            : <EyeOff size={20} aria-hidden="true" />}
        </button>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3 md:gap-4">
        {/* Balance Card - Morado Premium (reusa .card-balance, no duplica el degradado) */}
        <div className="card-balance min-w-0 col-span-2 lg:col-span-1 flex flex-col justify-between hover:shadow-lg">
          <div className="mb-1.5 sm:mb-2">
            <span
              className="text-xs sm:text-sm font-medium text-balance-foreground"
              title="Saldo de la cuenta seleccionada o suma de tus cuentas de activo (ahorro y efectivo). Las tarjetas de crédito no cuentan como saldo; al filtrar una TC se muestra su cupo disponible."
            >Saldo actual</span>
          </div>
          <div className="text-lg sm:text-xl lg:text-2xl font-bold font-mono tabular-nums text-balance-value break-words">
            {balanceSettling ? (
              <BalanceSettling className="text-balance-accent-foreground" />
            ) : (
              displayValue(totalBalance)
            )}
          </div>
        </div>

        {/* Ingresos Card */}
        <div className="card-stat min-w-0 flex flex-col justify-between">
          <div className="flex items-start justify-between gap-2 mb-1.5 sm:mb-2">
            <span className="text-xs sm:text-sm font-medium text-muted-foreground leading-snug">Ingresos · mes actual</span>
            <div className="p-1.5 sm:p-2 rounded-lg shrink-0 bg-success-muted text-success">
              <TrendingUp size={16} className="sm:w-[18px] sm:h-[18px]" aria-hidden="true" />
            </div>
          </div>
          <div className="text-lg sm:text-xl lg:text-2xl font-bold font-mono tabular-nums text-foreground break-words">
            {displayValue(totalIncome)}
          </div>
        </div>

        {/* Gastos Card */}
        <div className="card-stat min-w-0 flex flex-col justify-between">
          <div className="flex items-start justify-between gap-2 mb-1.5 sm:mb-2">
            <span className="text-xs sm:text-sm font-medium text-muted-foreground leading-snug">Gastos · mes actual</span>
            <div className="p-1.5 sm:p-2 rounded-lg shrink-0 bg-destructive-muted text-destructive">
              <TrendingDown size={16} className="sm:w-[18px] sm:h-[18px]" aria-hidden="true" />
            </div>
          </div>
          <div className="text-lg sm:text-xl lg:text-2xl font-bold font-mono tabular-nums text-foreground break-words">
            {displayValue(totalExpenses)}
          </div>
        </div>

        {/* Pendientes Card */}
        <div className="card-stat min-w-0 col-span-2 lg:col-span-1 flex flex-col justify-between">
          <div className="flex items-start justify-between gap-2 mb-1.5 sm:mb-2">
            <span
              className="text-xs sm:text-sm font-medium text-muted-foreground inline-flex items-center gap-1 cursor-help leading-snug"
              title="Crédito usado actual. Con una cuenta filtrada muestra solo esa cuenta; sin filtro suma todas tus tarjetas. Las compras de tarjeta aún no pagadas se muestran aquí, no en Gastos."
            >
              Pendiente
              <Info size={12} className="text-muted-foreground" aria-hidden="true" />
            </span>
            <div className="p-1.5 sm:p-2 rounded-lg shrink-0 bg-warning-muted text-warning">
              <Calendar size={16} className="sm:w-[18px] sm:h-[18px]" aria-hidden="true" />
            </div>
          </div>
          <div className="text-lg sm:text-xl lg:text-2xl font-bold font-mono tabular-nums text-foreground break-words">
            {displayValue(pendingExpenses)}
          </div>
        </div>
      </div>

      {!hasAccounts && (
        <p className="mt-3 text-center text-sm text-muted-foreground">
          Crea tu primera cuenta en{' '}
          <span className="font-medium text-primary-on-surface">Cuentas</span>
          {' '}para ver tu balance real
        </p>
      )}
    </section>
  );
});

StatsCards.displayName = 'StatsCards';
