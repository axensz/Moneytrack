'use client';

import React from 'react';
import { Clock, Shield, TrendingUp, Zap } from 'lucide-react';
import type { FinancialPlan } from '../../../../hooks/useFinancialPlan';

const formatCoverageMonths = (months: number): string => {
  const floored = Math.floor(months * 10) / 10;
  return floored.toLocaleString('es-CO', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
};

const emergencyIconColor = (fund: FinancialPlan['emergencyFund']): string => {
  if (fund.monthlyExpenses <= 0) return 'text-muted-foreground';
  if (fund.status === 'none') return 'text-destructive';
  return fund.status === 'building' ? 'text-warning' : 'text-success';
};

const emergencyBarColor = (status: FinancialPlan['emergencyFund']['status']): string => {
  if (status === 'none') return 'bg-destructive';
  return status === 'building' ? 'bg-warning' : 'bg-success';
};

const formatEmergencyProgressLabel = (fund: FinancialPlan['emergencyFund']): string => {
  if (fund.coverageMonths >= 3) return '✓ cubres el mínimo';
  if (fund.monthsTo3m === null) return 'sin ahorro mensual para avanzar';
  return `${fund.monthsTo3m} ${fund.monthsTo3m === 1 ? 'mes' : 'meses'} al mínimo`;
};

const getHistoryBarMetrics = (savingsRate: number): {
  widthPct: number;
  barTone: string;
  textTone: string;
  label: string;
} => {
  if (savingsRate === 0) {
    return {
      widthPct: 0,
      barTone: 'bg-muted',
      textTone: 'text-muted-foreground',
      label: '0%',
    };
  }
  const widthPct = Math.min(100, Math.max(6, (Math.abs(savingsRate) / 60) * 100));
  if (savingsRate > 0) {
    return {
      widthPct,
      barTone: 'bg-success',
      textTone: 'text-success',
      label: `+${savingsRate}%`,
    };
  }
  return {
    widthPct,
    barTone: 'bg-destructive',
    textTone: 'text-destructive',
    label: `${savingsRate}%`,
  };
};

export const PlanSavingsProjectionCard: React.FC<{
  plan: FinancialPlan;
  displayAmount: (amount: number) => string;
}> = ({ plan, displayAmount }) => {
  const milestones = [
    { months: 3, amount: plan.projection.in3Months, Icon: Clock },
    { months: 6, amount: plan.projection.in6Months, Icon: TrendingUp },
    { months: 12, amount: plan.projection.in12Months, Icon: Zap },
  ];

  return (
    <section className="card h-full flex flex-col justify-between" aria-labelledby="plan-savings-projection-title">
      <div>
        <h3 id="plan-savings-projection-title" className="text-sm font-bold text-foreground mb-4">
          Proyección de ahorro
        </h3>

        <div className="grid grid-cols-3 divide-x divide-border/60 border-y border-border/60 py-4 mb-4">
          {milestones.map(item => (
            <div key={item.months} className="px-2 text-center first:pl-0 last:pr-0">
              <div className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
                <item.Icon size={12} aria-hidden="true" />
                <span>{item.months} meses</span>
              </div>
              <p className="mt-1 text-sm sm:text-base font-black font-mono tabular-nums text-foreground">
                {displayAmount(item.amount)}
              </p>
            </div>
          ))}
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-2">
            <Shield size={14} className={emergencyIconColor(plan.emergencyFund)} aria-hidden="true" />
            <span className="text-xs font-bold text-foreground">Fondo de emergencia</span>
          </div>
          {plan.emergencyFund.monthlyExpenses > 0 && (
            <span className="text-xs font-bold font-mono tabular-nums text-foreground">
              {formatCoverageMonths(plan.emergencyFund.coverageMonths)}{' '}
              <span className="font-sans font-normal text-muted-foreground">meses cubiertos</span>
            </span>
          )}
        </div>

        {plan.emergencyFund.monthlyExpenses > 0 ? (
          <>
            <div className="relative">
              <div className="w-full h-2 bg-muted rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-[width] duration-500 ${emergencyBarColor(plan.emergencyFund.status)}`}
                  style={{ width: `${Math.min(100, (plan.emergencyFund.coverageMonths / 6) * 100)}%` }}
                />
              </div>
              <div
                className="absolute -top-0.5 bottom-0 w-0.5 bg-muted-foreground/70 rounded-full"
                style={{ left: '50%' }}
              />
            </div>
            <div className="flex justify-between mt-1.5 text-[11px] text-muted-foreground">
              <span>mín 3 · ideal 6 meses</span>
              <span className="font-medium">{formatEmergencyProgressLabel(plan.emergencyFund)}</span>
            </div>
          </>
        ) : (
          <p className="text-xs text-muted-foreground leading-relaxed">
            Registra tus gastos para calcular cuántos meses cubre tu fondo de emergencia.
          </p>
        )}
      </div>
    </section>
  );
};

export const PlanMonthlyHistoryCard: React.FC<{
  months: FinancialPlan['months'];
  avgMonthlySavings: number;
  displayAmount: (amount: number) => string;
}> = ({ months, avgMonthlySavings, displayAmount }) => {
  if (months.length <= 1) return null;
  const now = new Date();
  const currentMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  return (
    <section className="card" aria-labelledby="plan-monthly-history-title">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <h3 id="plan-monthly-history-title" className="text-sm font-bold text-foreground">
          Histórico
        </h3>
        <span className="text-[11px] text-muted-foreground font-medium font-mono tabular-nums">
          <span className="font-sans">Prom: </span>
          {avgMonthlySavings >= 0 ? '+' : ''}
          {displayAmount(avgMonthlySavings)}
          <span className="font-sans">/mes</span>
        </span>
      </div>

      <div className="space-y-1.5">
        {[...months].reverse().map(month => {
          const bar = getHistoryBarMetrics(month.savingsRate);
          const isCurrent = month.key === currentMonthKey;
          return (
            <div
              key={month.key}
              className={`flex items-center gap-3 py-2 px-3 rounded-xl transition-colors ${
                isCurrent
                  ? 'bg-surface-primary border border-border-accent'
                  : 'hover:bg-muted/60'
              }`}
            >
              <span
                className={`text-[11px] font-semibold w-14 shrink-0 ${
                  isCurrent ? 'text-primary-on-surface' : 'text-muted-foreground'
                }`}
              >
                {month.label}
                {isCurrent ? ' •' : ''}
              </span>
              <div className="flex-1 h-2 bg-muted rounded-full overflow-hidden">
                {bar.widthPct > 0 && (
                  <div
                    className={`h-full rounded-full transition-[width] duration-500 ${bar.barTone}`}
                    style={{ width: `${bar.widthPct}%` }}
                  />
                )}
              </div>
              <span
                className={`text-xs font-bold font-mono tabular-nums w-12 text-right shrink-0 ${bar.textTone}`}
              >
                {bar.label}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
};
