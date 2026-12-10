'use client';

import React, { useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronUp, Clock, CreditCard } from 'lucide-react';
import type { FinancialPlan } from '../../../../hooks/useFinancialPlan';

const formatRecurringDueLabel = (status: string, daysUntilDue: number): string => {
  if (status === 'overdue') {
    const absDays = Math.abs(daysUntilDue);
    return `${absDays} ${absDays === 1 ? 'día vencido' : 'días vencidos'}`;
  }
  if (daysUntilDue === 0) return 'Vence hoy';
  return `En ${daysUntilDue} ${daysUntilDue === 1 ? 'día' : 'días'}`;
};

const formatMonthTitle = (monthLabel: string): string => {
  if (!monthLabel) return '';
  const trimmed = monthLabel.trim();
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1).toLowerCase();
};

export const PlanRecurringForecastCard: React.FC<{
  forecast: FinancialPlan['recurringForecast'];
  displayAmount: (amount: number) => string;
}> = ({ forecast, displayAmount }) => {
  const [expanded, setExpanded] = useState(false);
  if (forecast.items.length === 0) return null;

  const visibleItems = expanded ? forecast.items : forecast.items.slice(0, 3);
  const hiddenCount = Math.max(0, forecast.items.length - visibleItems.length);

  return (
    <section className="card" aria-labelledby="plan-recurring-forecast-title">
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <h3 id="plan-recurring-forecast-title" className="text-sm font-bold text-foreground">
          Gastos programados del mes
        </h3>
        <span className="text-[11px] text-muted-foreground font-medium">
          {formatMonthTitle(forecast.monthLabel)}
        </span>
      </div>

      <p className="text-xs text-muted-foreground mb-3 tabular-nums">
        <span>Por venir</span>{' '}
        <strong className="font-semibold font-mono text-foreground">
          {displayAmount(forecast.pendingAmount)}
        </strong>{' '}
        · <span>Cierre estimado</span>{' '}
        <strong className="font-semibold font-mono text-foreground">
          {displayAmount(forecast.projectedExpenses)}
        </strong>
      </p>

      <div className="divide-y divide-border/60 border-t border-border/60">
        {visibleItems.map(item => {
          const dueLabel = formatRecurringDueLabel(item.status, item.daysUntilDue);
          const dueDate = item.dueDate.toLocaleDateString('es-CO', {
            day: 'numeric',
            month: 'short',
          });
          return (
            <div key={item.id} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  {item.status === 'overdue'
                    ? <AlertTriangle size={13} className="text-destructive shrink-0" aria-hidden="true" />
                    : <Clock size={13} className="text-muted-foreground shrink-0" aria-hidden="true" />}
                  <p className="truncate text-xs font-bold text-foreground">{item.name}</p>
                </div>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  {item.category} ·{' '}
                  <span className={item.status === 'overdue' ? 'font-semibold text-destructive' : ''}>
                    {dueLabel}
                  </span>{' '}
                  · {dueDate}
                </p>
              </div>
              <span className="shrink-0 text-xs font-black font-mono tabular-nums text-foreground">
                {displayAmount(item.amount)}
              </span>
            </div>
          );
        })}
      </div>

      {forecast.items.length > 3 && (
        <button
          type="button"
          onClick={() => setExpanded(prev => !prev)}
          aria-expanded={expanded}
          className="mt-1 min-h-11 inline-flex items-center gap-1 text-xs font-semibold text-primary-on-surface hover:underline cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
        >
          <span>{expanded ? 'Ver menos pagos' : `Ver ${hiddenCount} pagos más`}</span>
          {expanded
            ? <ChevronUp size={13} aria-hidden="true" />
            : <ChevronDown size={13} aria-hidden="true" />}
        </button>
      )}
    </section>
  );
};

export const PlanAccountInsightsCard: React.FC<{
  insights: FinancialPlan['accountInsights'];
  displayAmount: (amount: number) => string;
}> = ({ insights, displayAmount }) => {
  const { liquidityRisks, topWantsLeakAccount, priorityCreditCard } = insights;
  if (liquidityRisks.length === 0 && !topWantsLeakAccount && !priorityCreditCard) return null;

  return (
    <section className="card h-full flex flex-col" aria-labelledby="plan-account-insights-title">
      <div className="flex items-center justify-between gap-2 mb-4">
        <h3 id="plan-account-insights-title" className="text-sm font-bold text-foreground">
          Inteligencia por cuenta
        </h3>
        <span className="text-[11px] text-muted-foreground font-medium">
          saldos y hábitos
        </span>
      </div>

      <div className="divide-y divide-border/60 border-t border-border/60">
        {liquidityRisks.map(risk => (
          <div
            key={risk.accountId}
            className="flex items-start justify-between gap-4 py-4"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <AlertTriangle size={13} className="text-destructive shrink-0" aria-hidden="true" />
                <p className="text-xs font-bold text-foreground">
                  Riesgo de liquidez en {risk.accountName}
                </p>
              </div>
              <p className="mt-1 text-xs text-muted-foreground leading-relaxed tabular-nums">
                Tienes <span className="font-mono text-foreground">{displayAmount(risk.availableBalance)}</span>{' '}
                disponibles y vienen pagos por{' '}
                <span className="font-mono text-foreground">{displayAmount(risk.pendingRecurringAmount)}</span> (
                {risk.paymentNames.join(', ')}).
              </p>
            </div>
            <span className="shrink-0 text-xs font-black font-mono tabular-nums text-destructive">
              Faltan {displayAmount(risk.shortfall)}
            </span>
          </div>
        ))}

        {topWantsLeakAccount && (
          <div className="flex items-start justify-between gap-4 py-4">
            <div className="min-w-0">
              <p className="text-xs font-bold text-foreground">
                Mayor salida en gustos: {topWantsLeakAccount.accountName}
              </p>
              <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
                Concentra el {topWantsLeakAccount.shareOfWantsPct}% de tus gastos discrecionales (
                {topWantsLeakAccount.txCount} compras, sobre todo en {topWantsLeakAccount.topCategory}).
              </p>
            </div>
            <span className="shrink-0 text-xs font-black font-mono tabular-nums text-foreground">
              {displayAmount(topWantsLeakAccount.wantsSpent)}/mes
            </span>
          </div>
        )}

        {priorityCreditCard && (
          <div className="flex items-start justify-between gap-4 py-4 last:pb-0">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <CreditCard size={13} className="text-muted-foreground shrink-0" aria-hidden="true" />
                <p className="text-xs font-bold text-foreground">
                  Tarjeta prioritaria: {priorityCreditCard.accountName}
                </p>
              </div>
              <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
                Uso del {Math.round(priorityCreditCard.utilizationRatio * 100)}%
                {priorityCreditCard.interestRate > 0 ? ` · ${priorityCreditCard.interestRate}% E.A.` : ''}
                {priorityCreditCard.suggestedPaydownToHealthy > 0
                  ? ` · Abona ${displayAmount(priorityCreditCard.suggestedPaydownToHealthy)} para bajar al 30% sano.`
                  : ' · Dentro del rango saludable (<30%).'}
              </p>
            </div>
            <span className="shrink-0 text-xs font-black font-mono tabular-nums text-foreground">
              {displayAmount(priorityCreditCard.used)}
            </span>
          </div>
        )}
      </div>
    </section>
  );
};
