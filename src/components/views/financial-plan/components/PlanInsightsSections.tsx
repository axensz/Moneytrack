'use client';

import React from 'react';
import { AlertTriangle, Clock, CreditCard } from 'lucide-react';
import type { FinancialPlan } from '../../../../hooks/useFinancialPlan';
import type { BudgetRecommendation } from '../../../../hooks/useBudgetRecommendations';
import type { SalaryActionItem } from '../hooks/useFinancialPlanViewState';

const formatRecurringDueLabel = (status: string, daysUntilDue: number): string => {
  if (status === 'overdue') {
    const absDays = Math.abs(daysUntilDue);
    return `${absDays} ${absDays === 1 ? 'día vencido' : 'días vencidos'}`;
  }
  if (daysUntilDue === 0) return 'Vence hoy';
  return `En ${daysUntilDue} ${daysUntilDue === 1 ? 'día' : 'días'}`;
};

export const PlanRecurringForecastCard: React.FC<{
  forecast: FinancialPlan['recurringForecast'];
  displayAmount: (amount: number) => string;
}> = ({ forecast, displayAmount }) => {
  if (forecast.items.length === 0) return null;

  return (
    <div className="card">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-sm font-bold text-gray-900 dark:text-gray-100">Gastos programados del mes</h3>
        <span className="text-[10px] text-muted-foreground font-medium capitalize">{forecast.monthLabel}</span>
      </div>

      <div className="grid grid-cols-3 gap-2 mb-4">
        <div className="rounded-xl bg-gray-50 dark:bg-gray-800/50 p-3">
          <p className="text-[10px] text-muted-foreground">Por venir</p>
          <p className="mt-1 text-sm font-black text-gray-900 dark:text-gray-100">{displayAmount(forecast.pendingAmount)}</p>
        </div>
        <div className="rounded-xl bg-gray-50 dark:bg-gray-800/50 p-3">
          <p className="text-[10px] text-muted-foreground">Cierre estimado</p>
          <p className="mt-1 text-sm font-black text-gray-900 dark:text-gray-100">{displayAmount(forecast.projectedExpenses)}</p>
        </div>
        <div className="rounded-xl bg-gray-50 dark:bg-gray-800/50 p-3">
          <p className="text-[10px] text-muted-foreground">Ahorro estimado</p>
          <p className={`mt-1 text-sm font-black ${forecast.projectedSavings < 0 ? 'text-destructive' : 'text-gray-900 dark:text-gray-100'}`}>
            {displayAmount(forecast.projectedSavings)}
          </p>
        </div>
      </div>

      <div className="space-y-2">
        {forecast.items.slice(0, 3).map(item => {
          const dueLabel = formatRecurringDueLabel(item.status, item.daysUntilDue);
          const dueDate = item.dueDate.toLocaleDateString('es-CO', { day: 'numeric', month: 'short' });
          return (
            <div key={item.id} className="flex items-center justify-between gap-3 rounded-xl border border-gray-100 dark:border-gray-700/60 p-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  {item.status === 'overdue'
                    ? <AlertTriangle size={13} className="text-destructive" />
                    : <Clock size={13} className="text-gray-400" />}
                  <p className="truncate text-xs font-bold text-gray-900 dark:text-gray-100">{item.name}</p>
                </div>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  {item.category} · {dueLabel} · {dueDate}
                </p>
              </div>
              <span className="shrink-0 text-xs font-black text-gray-900 dark:text-gray-100">
                {displayAmount(item.amount)}
              </span>
            </div>
          );
        })}
        {forecast.items.length > 3 && (
          <p className="text-[11px] text-muted-foreground">
            +{forecast.items.length - 3} pagos más este mes
          </p>
        )}
      </div>
    </div>
  );
};

export const PlanAccountInsightsCard: React.FC<{
  insights: FinancialPlan['accountInsights'];
  displayAmount: (amount: number) => string;
}> = ({ insights, displayAmount }) => {
  const { liquidityRisks, topWantsLeakAccount, priorityCreditCard } = insights;
  if (liquidityRisks.length === 0 && !topWantsLeakAccount && !priorityCreditCard) return null;

  return (
    <div className="card">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-sm font-bold text-gray-900 dark:text-gray-100">Inteligencia por cuenta</h3>
        <span className="text-[10px] text-muted-foreground font-medium">aprendizaje de saldos y hábitos</span>
      </div>

      <div className="space-y-2.5">
        {liquidityRisks.map(risk => (
          <div key={risk.accountId} className="flex items-start justify-between gap-3 rounded-xl border border-destructive/25 bg-destructive-muted/40 p-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <AlertTriangle size={13} className="text-destructive shrink-0" />
                <p className="text-xs font-bold text-gray-900 dark:text-gray-100">
                  Riesgo de liquidez en {risk.accountName}
                </p>
              </div>
              <p className="mt-0.5 text-[11px] text-muted-foreground leading-relaxed">
                Tienes {displayAmount(risk.availableBalance)} disponibles y vienen pagos por {displayAmount(risk.pendingRecurringAmount)} ({risk.paymentNames.join(', ')}).
              </p>
            </div>
            <span className="shrink-0 text-xs font-black text-destructive">
              Faltan {displayAmount(risk.shortfall)}
            </span>
          </div>
        ))}

        {topWantsLeakAccount && (
          <div className="flex items-start justify-between gap-3 rounded-xl bg-gray-50 dark:bg-gray-800/50 p-3">
            <div className="min-w-0">
              <p className="text-xs font-bold text-gray-900 dark:text-gray-100">
                Mayor salida en gustos: {topWantsLeakAccount.accountName}
              </p>
              <p className="mt-0.5 text-[11px] text-muted-foreground leading-relaxed">
                Concentra el {topWantsLeakAccount.shareOfWantsPct}% de tus gastos discrecionales ({topWantsLeakAccount.txCount} compras, sobre todo en {topWantsLeakAccount.topCategory}).
              </p>
            </div>
            <span className="shrink-0 text-xs font-black text-gray-900 dark:text-gray-100">
              {displayAmount(topWantsLeakAccount.wantsSpent)}/mes
            </span>
          </div>
        )}

        {priorityCreditCard && (
          <div className="flex items-start justify-between gap-3 rounded-xl bg-gray-50 dark:bg-gray-800/50 p-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <CreditCard size={13} className="text-gray-400 shrink-0" />
                <p className="text-xs font-bold text-gray-900 dark:text-gray-100">
                  Tarjeta prioritaria: {priorityCreditCard.accountName}
                </p>
              </div>
              <p className="mt-0.5 text-[11px] text-muted-foreground leading-relaxed">
                Uso del {Math.round(priorityCreditCard.utilizationRatio * 100)}%
                {priorityCreditCard.interestRate > 0 ? ` · ${priorityCreditCard.interestRate}% E.A.` : ''}
                {priorityCreditCard.suggestedPaydownToHealthy > 0
                  ? ` · Abona ${displayAmount(priorityCreditCard.suggestedPaydownToHealthy)} para bajar al 30% sano.`
                  : ' · Dentro del rango saludable (<30%).'}
              </p>
            </div>
            <span className="shrink-0 text-xs font-black text-gray-900 dark:text-gray-100">
              {displayAmount(priorityCreditCard.used)}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};

export const PlanDetectedSubscriptionsCard: React.FC<{
  subscriptions: FinancialPlan['detectedSubscriptions'];
  displayAmount: (amount: number) => string;
}> = ({ subscriptions, displayAmount }) => {
  if (subscriptions.length === 0) return null;

  return (
    <div className="card">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-bold text-gray-900 dark:text-gray-100">Cobros repetidos detectados</h3>
        <span className="text-[10px] text-muted-foreground font-medium">posibles suscripciones no agendadas</span>
      </div>
      <div className="space-y-2">
        {subscriptions.map(sub => (
          <div key={sub.key} className="flex items-center justify-between gap-3 rounded-xl bg-gray-50 dark:bg-gray-800/50 p-3">
            <div className="min-w-0">
              <p className="truncate text-xs font-bold text-gray-900 dark:text-gray-100">{sub.merchant}</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                {sub.category}
                {sub.accountName ? ` · ${sub.accountName}` : ''}
                {` · Día ~${sub.typicalDayOfMonth} (${sub.monthsDetected} meses seguidos)`}
              </p>
            </div>
            <span className="shrink-0 text-xs font-black text-gray-900 dark:text-gray-100">
              {displayAmount(sub.estimatedAmount)}/mes
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

export const PlanRecommendedActionsCard: React.FC<{
  salaryActions: SalaryActionItem[];
  recommendations: BudgetRecommendation[];
  displayAmount: (amount: number) => string;
  onUseRecommendation: (category: string, suggestedLimit: number) => void;
}> = ({ salaryActions, recommendations, displayAmount, onUseRecommendation }) => {
  if (salaryActions.length === 0 && recommendations.length === 0) return null;

  return (
    <div className="card">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-sm font-bold text-gray-900 dark:text-gray-100">Acciones recomendadas</h3>
        <span className="text-[10px] text-muted-foreground font-medium">sobre tu sueldo mensual</span>
      </div>

      {salaryActions.length > 0 && (
        <div className="space-y-2 mb-4">
          {salaryActions.map(item => (
            <div key={item.key} className="flex items-start justify-between gap-3 rounded-xl bg-gray-50 dark:bg-gray-800/50 p-3">
              <div className="min-w-0">
                <p className="text-xs font-bold text-gray-900 dark:text-gray-100">{item.label}</p>
                <p className="text-[11px] text-muted-foreground mt-0.5 leading-relaxed">{item.message}</p>
              </div>
              <span className="shrink-0 text-xs font-black text-gray-900 dark:text-gray-100">
                {displayAmount(item.amount)}
              </span>
            </div>
          ))}
        </div>
      )}

      {recommendations.length > 0 && (
        <div className="space-y-2">
          {recommendations.map(rec => (
            <div key={rec.category} className="flex items-center justify-between gap-3 rounded-xl border border-primary/10 bg-primary/5 p-3">
              <div className="min-w-0">
                <p className="text-xs font-bold text-gray-900 dark:text-gray-100">{rec.category}</p>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Límite sugerido {displayAmount(rec.suggestedLimit)}/mes · {rec.reason}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onUseRecommendation(rec.category, rec.suggestedLimit)}
                className="shrink-0 rounded-lg bg-primary-solid px-3 py-2 text-xs font-medium text-white transition-opacity hover:opacity-90"
              >
                Usar sugerencia
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
