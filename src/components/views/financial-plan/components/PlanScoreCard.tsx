'use client';

import React from 'react';
import {
  BarChart3,
  Home,
  Lightbulb,
  Minus,
  PiggyBank,
  Target,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { FinancialPlan } from '../../../../hooks/useFinancialPlan';

export const scoreColor = (score: number): string => (
  score >= 80
    ? 'text-success'
    : score >= 60
      ? 'text-info'
      : score >= 40
        ? 'text-warning'
        : 'text-destructive'
);

export const scoreStroke = (score: number): string => (
  score >= 80
    ? 'stroke-success'
    : score >= 60
      ? 'stroke-info'
      : score >= 40
        ? 'stroke-warning'
        : 'stroke-destructive'
);

export const levelLabel = (level: string): string => (
  level === 'excelente'
    ? 'Excelente'
    : level === 'bueno'
      ? 'Bueno'
      : level === 'regular'
        ? 'Regular'
        : 'Crítico'
);

export const getTrendMeta = (trend: FinancialPlan['trend']) => {
  if (trend === 'improving') {
    return { label: 'Mejorando', Icon: TrendingUp, color: 'text-success' };
  }
  if (trend === 'declining') {
    return { label: 'Empeorando', Icon: TrendingDown, color: 'text-destructive' };
  }
  return { label: 'Estable', Icon: Minus, color: 'text-muted-foreground' };
};

export const ScoreBreakdownCard: React.FC<{ plan: FinancialPlan }> = ({ plan }) => {
  const { breakdown, total, level } = plan.score;
  const items = [
    { label: 'Ahorro', value: breakdown.savingsRate, max: 30, Icon: PiggyBank },
    { label: 'Consistencia', value: breakdown.consistency, max: 25, Icon: BarChart3 },
    { label: 'Necesidades', value: breakdown.needsRatio, max: 25, Icon: Home },
    { label: 'Control', value: breakdown.debtControl, max: 20, Icon: Target },
  ];

  return (
    <section className="card" aria-labelledby="plan-score-breakdown-title">
      <div className="flex items-center justify-between gap-2 mb-4">
        <h3 id="plan-score-breakdown-title" className="text-sm font-bold text-foreground">
          Desglose de salud financiera
        </h3>
        <span className="inline-flex items-baseline gap-1 text-xs font-semibold text-muted-foreground">
          <span className={`text-sm font-black font-mono tabular-nums ${scoreColor(total)}`}>
            {total}
          </span>
          <span className="font-mono tabular-nums">/100</span>
          <span>· {levelLabel(level)}</span>
        </span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-y-4 sm:divide-x divide-border/60 border-t border-border/60 pt-4">
        {items.map((item, idx) => {
          const ratio = item.max > 0 ? item.value / item.max : 0;
          const stateLabel = ratio >= 0.8 ? 'Bien' : ratio >= 0.5 ? 'Aceptable' : 'A mejorar';
          const padClass = idx === 0 ? 'pr-3 sm:pr-4' : idx === items.length - 1 ? 'sm:pl-4' : 'pr-3 sm:px-4';
          return (
            <div key={item.label} className={padClass}>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <item.Icon size={13} aria-hidden="true" />
                  <span>{item.label}</span>
                </span>
                <span className="text-xs font-bold font-mono tabular-nums text-foreground">
                  {item.value}
                  <span className="text-muted-foreground font-normal">/{item.max}</span>
                </span>
              </div>
              <div className="h-1.5 w-full bg-muted rounded-full overflow-hidden">
                <div
                  className="h-full rounded-full bg-primary transition-[width] duration-500"
                  style={{ width: `${ratio * 100}%` }}
                />
              </div>
              <span className="text-[11px] text-muted-foreground mt-1 block">{stateLabel}</span>
            </div>
          );
        })}
      </div>

      {plan.nextStep && (
        <div className="mt-4 pt-4 border-t border-border/60 flex items-start gap-2 text-xs text-muted-foreground leading-relaxed">
          <Lightbulb size={14} className="text-primary-on-surface shrink-0 mt-0.5" aria-hidden="true" />
          <p>
            <span className="font-semibold text-primary-on-surface">Siguiente paso</span>
            {' · '}
            {plan.nextStep.message}
          </p>
        </div>
      )}
    </section>
  );
};
