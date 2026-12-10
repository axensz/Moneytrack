'use client';

import React from 'react';
import {
  BarChart3,
  ChevronDown,
  ChevronUp,
  Home,
  Lightbulb,
  Minus,
  PiggyBank,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import { sectionTitle } from '../../../../config/ui';
import type { FinancialPlan } from '../../../../hooks/useFinancialPlan';

const scoreColor = (s: number) => (
  s >= 80 ? 'text-success' : s >= 60 ? 'text-info' : s >= 40 ? 'text-warning' : 'text-destructive'
);

const scoreStroke = (s: number) => (
  s >= 80 ? 'stroke-success' : s >= 60 ? 'stroke-info' : s >= 40 ? 'stroke-warning' : 'stroke-destructive'
);

const levelLabel = (l: string) => (
  l === 'excelente' ? 'Excelente' : l === 'bueno' ? 'Bueno' : l === 'regular' ? 'Regular' : 'Crítico'
);

const getTrendMeta = (trend: FinancialPlan['trend']) => {
  if (trend === 'improving') {
    return { label: 'Mejorando', Icon: TrendingUp, color: 'text-success' };
  }
  if (trend === 'declining') {
    return { label: 'Empeorando', Icon: TrendingDown, color: 'text-destructive' };
  }
  return { label: 'Estable', Icon: Minus, color: 'text-muted-foreground' };
};

export interface PlanScoreCardProps {
  plan: FinancialPlan;
  planMinimized: boolean;
  displayAmount: (amount: number) => string;
  onToggleMinimized: () => void;
  onRequestClose: () => void;
}

const ScoreBreakdownGrid: React.FC<{ breakdown: FinancialPlan['score']['breakdown'] }> = ({
  breakdown,
}) => {
  const items = [
    { label: 'Ahorro', value: breakdown.savingsRate, max: 30, Icon: PiggyBank },
    { label: 'Consistencia', value: breakdown.consistency, max: 25, Icon: BarChart3 },
    { label: 'Necesidades', value: breakdown.needsRatio, max: 25, Icon: Home },
    { label: 'Control', value: breakdown.debtControl, max: 20, Icon: Target },
  ];
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
      {items.map(item => {
        const ratio = item.max > 0 ? item.value / item.max : 0;
        const stateLabel = ratio >= 0.8 ? 'Bien' : ratio >= 0.5 ? 'Aceptable' : 'A mejorar';
        return (
          <div key={item.label} className="p-2.5 rounded-xl bg-white/60 dark:bg-gray-800/40 border border-gray-100 dark:border-gray-700/50">
            <div className="flex items-center gap-1.5 mb-1.5">
              <item.Icon size={12} className="text-gray-400" />
              <span className="text-[10px] font-medium text-gray-500 dark:text-gray-400">{item.label}</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex-1 h-1.5 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
                <div className="h-full rounded-full bg-primary transition-[width] duration-700" style={{ width: `${ratio * 100}%` }} />
              </div>
              <span className="text-[11px] font-bold text-gray-700 dark:text-gray-300">
                {item.value}<span className="text-muted-foreground font-normal">/{item.max}</span>
              </span>
            </div>
            <span className="text-[10px] text-muted-foreground mt-1 block">{stateLabel}</span>
          </div>
        );
      })}
    </div>
  );
};

export const PlanScoreCard: React.FC<PlanScoreCardProps> = ({
  plan,
  planMinimized,
  displayAmount,
  onToggleMinimized,
  onRequestClose,
}) => {
  const trend = getTrendMeta(plan.trend);
  const TrendIcon = trend.Icon;
  const topAction = plan.actionItems[0];

  return (
    <div className="card">
      <div>
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={onToggleMinimized}
            aria-expanded={!planMinimized}
            className="flex items-center gap-2.5 group"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10">
              <Sparkles size={14} className="text-primary" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-lg font-black text-gray-900 dark:text-gray-100">
                  {sectionTitle('financial-plan')}
                </h3>
                <span className={`text-2xl font-black ${scoreColor(plan.score.total)}`}>
                  {plan.score.total}
                </span>
                <span className="text-xs text-muted-foreground">/100</span>
                {planMinimized
                  ? <ChevronDown size={16} className="text-gray-400" />
                  : <ChevronUp size={16} className="text-gray-400" />}
              </div>
              <div className={`flex items-center gap-1.5 text-[11px] font-medium ${trend.color}`}>
                <TrendIcon size={11} /> {trend.label}
              </div>
            </div>
          </button>
          <button
            onClick={onRequestClose}
            aria-label="Cerrar plan"
            className="p-2 text-gray-400 hover:text-destructive rounded-xl hover:bg-destructive-muted transition-colors"
            title="Cerrar plan"
          >
            <X size={18} />
          </button>
        </div>

        {!planMinimized && (
          <div className="mt-6">
            {topAction && (
              <div className="mb-5 flex items-start gap-3 rounded-xl border border-primary/20 bg-primary/5 p-3.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10">
                  <Lightbulb size={16} className="text-primary-on-surface" />
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] font-bold text-primary-on-surface uppercase tracking-wide">Tu prioridad este mes</p>
                  <p className="text-sm font-black text-gray-900 dark:text-gray-100 mt-0.5">{topAction.label}</p>
                  <p className="text-xs text-gray-600 dark:text-gray-300 mt-1 leading-relaxed">
                    {topAction.category ? 'Ajusta' : 'Aparta'}{' '}
                    <span className="font-bold text-gray-900 dark:text-gray-100">
                      {displayAmount(topAction.amount)}
                    </span>
                    {topAction.category ? ` en ${topAction.category}` : ''}. {topAction.message}
                  </p>
                </div>
              </div>
            )}

            <div className="flex flex-col items-center mb-6">
              <div className="relative mb-2">
                <svg className="w-32 h-32 -rotate-90" viewBox="0 0 120 120">
                  <circle cx="60" cy="60" r="50" fill="none" strokeWidth="10" className="stroke-gray-100 dark:stroke-gray-800" />
                  <circle
                    cx="60"
                    cy="60"
                    r="50"
                    fill="none"
                    strokeWidth="10"
                    strokeLinecap="round"
                    className={scoreStroke(plan.score.total)}
                    strokeDasharray={`${(plan.score.total / 100) * 314.16} 314.16`}
                    style={{ transition: 'stroke-dasharray 1s ease' }}
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className={`text-4xl font-black leading-none ${scoreColor(plan.score.total)}`}>
                    {plan.score.total}
                  </span>
                  <span className="text-[11px] text-muted-foreground font-medium mt-0.5">de 100</span>
                </div>
              </div>
              <span className="text-sm font-semibold text-gray-700 dark:text-gray-300">
                {levelLabel(plan.score.level)}
              </span>
            </div>

            <ScoreBreakdownGrid breakdown={plan.score.breakdown} />

            {plan.nextStep && (
              <div className="mt-5 flex items-start gap-2.5 p-3 rounded-xl bg-primary/5 border border-primary/15">
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/10">
                  <Lightbulb size={14} className="text-primary-on-surface" />
                </div>
                <div>
                  <p className="text-[10px] font-bold text-primary-on-surface uppercase tracking-wide">Siguiente paso</p>
                  <p className="text-xs text-gray-700 dark:text-gray-300 mt-0.5 leading-relaxed">
                    {plan.nextStep.message}
                  </p>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
