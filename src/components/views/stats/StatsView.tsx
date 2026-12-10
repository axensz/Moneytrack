'use client';

import React from 'react';
import { useTransactionDomain, useAccountDomain, useDebtsDomain, useFormatCurrency } from '../../../hooks/useFinanceSelectors';
import { useUIPreferences } from '../../../contexts/UIPreferencesContext';
import { CashFlowChart } from './components/CashFlowChart';
import { MonthlyComparisonChart } from './components/MonthlyComparisonChart';
import { CategoryPieChart } from './components/CategoryPieChart';
import { BeneficiarySpendTable } from './components/BeneficiarySpendTable';
import { YearlyTrendChart } from './components/YearlyTrendChart';
import { CreditCardInterestsCard } from './components/CreditCardInterestsCard';
import { PeriodSummaryCard } from './components/PeriodSummaryCard';
import { useCreditCardInterests } from './hooks/useCreditCardInterests';
import { useStatsData } from './hooks/useStatsData';
import { sectionTitle } from '../../../config/ui';
import { APP_CONFIG } from '../../../config/constants';

// Intereses: siempre 2 decimales para que las cifras de la tarjeta se alineen y se lean igual.
const preciseCurrency = new Intl.NumberFormat(APP_CONFIG.locale, {
  style: 'currency',
  currency: APP_CONFIG.currency,
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

interface StatsViewProps {
  onGoToTransactions: () => void;
}

/**
 * Vista Principal de Estadísticas
 * 
 * Componente orquestador que:
 * - Procesa datos a través de custom hooks
 * - Compone los diferentes gráficos de estadísticas
 * - Mantiene un diseño responsive con grid
 * 
 * @author Refactored following Clean Code principles
 */
export const StatsView: React.FC<StatsViewProps> = ({ onGoToTransactions }) => {
  const { balanceTransactions } = useTransactionDomain();
  const { accounts } = useAccountDomain();
  const { debts } = useDebtsDomain();
  const formatCurrency = useFormatCurrency();
  const { hideBalances } = useUIPreferences();
  // El provider ya mantiene el historial completo para saldos. Reutilizarlo evita
  // una segunda lectura y una segunda copia completa exclusiva de estadísticas.
  const allTransactions = balanceTransactions;
  // Custom hooks para procesamiento de datos
  const { monthlyData, yearlyData, categoryData } = useStatsData(allTransactions);
  const { creditCardInterests, totals } = useCreditCardInterests(accounts, allTransactions, debts);
  const hasTransactions = allTransactions.length > 0;

  // Wrapper para formatCurrency que respeta hideBalances
  const displayAmount = (amount: number) => hideBalances ? '••••••' : formatCurrency(amount);
  const displayPreciseAmount = (amount: number) => hideBalances ? '••••••' : preciseCurrency.format(amount);

  return (
    <div className="space-y-6 pb-16 lg:pb-0 animate-in fade-in slide-in-from-bottom-2 duration-500">
      <h2 id="view-heading-stats" tabIndex={-1} className="sr-only">{sectionTitle('stats')}</h2>
      {!hasTransactions ? (
        <section className="card py-12 text-center" aria-labelledby="stats-empty-title">
          <h3 id="stats-empty-title" className="text-lg font-semibold text-foreground">
            Tus estadísticas empiezan con un movimiento
          </h3>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
            Los gráficos aparecerán al registrar movimientos.
          </p>
          <button type="button" className="btn-primary mt-6" onClick={onGoToTransactions}>
            Ir a Transacciones
          </button>
        </section>
      ) : (
      <>
      {/* Fila 1: Flujo de caja a ancho completo */}
      <CashFlowChart
        data={monthlyData}
        formatCurrency={displayAmount}
      />

      {/* Fila 2: Comparación mensual y distribución por categoría */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <MonthlyComparisonChart
          data={monthlyData}
          formatCurrency={displayAmount}
        />
        <CategoryPieChart
          data={categoryData}
          formatCurrency={displayAmount}
        />
      </div>

      {/* Fila 3: Tendencia anual y gasto por persona */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <YearlyTrendChart
          data={yearlyData}
          formatCurrency={displayAmount}
        />
        <BeneficiarySpendTable
          transactions={allTransactions}
          formatCurrency={displayAmount}
        />
      </div>

      {/* Fila 4: Intereses de tarjetas de crédito */}
      <CreditCardInterestsCard
        creditCardInterests={creditCardInterests}
        totals={totals}
        formatCurrency={displayPreciseAmount}
      />

      {/* Fila 5: Consulta por periodo personalizado */}
      <PeriodSummaryCard
        transactions={allTransactions}
        accounts={accounts}
      />
      </>
      )}
    </div>
  );
};

