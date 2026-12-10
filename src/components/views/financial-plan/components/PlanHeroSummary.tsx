'use client';

import React from 'react';
import { ChevronDown, ChevronUp, Pencil, Sparkles, X } from 'lucide-react';
import { sectionTitle } from '../../../../config/ui';
import type { FinancialPlan } from '../../../../hooks/useFinancialPlan';
import { getTrendMeta, levelLabel, scoreColor } from './PlanScoreCard';

export interface PlanHeroSummaryProps {
  plan: FinancialPlan;
  planMinimized: boolean;
  incomeEditor: React.ReactNode;
  onToggleMinimized: () => void;
  onOpenIncomeEditor: () => void;
  onRequestClose: () => void;
  onJumpToDiagnostics: () => void;
}

export const PlanHeroSummary: React.FC<PlanHeroSummaryProps> = ({
  plan,
  planMinimized,
  incomeEditor,
  onToggleMinimized,
  onOpenIncomeEditor,
  onRequestClose,
  onJumpToDiagnostics,
}) => {
  const trend = getTrendMeta(plan.trend);
  const TrendIcon = trend.Icon;

  return (
    <header className="space-y-3" aria-label="Cabecera del plan financiero">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <button
            type="button"
            onClick={onToggleMinimized}
            aria-expanded={!planMinimized}
            className="flex min-w-0 items-center gap-2.5 rounded-lg text-left min-h-11 pr-1 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10">
              <Sparkles size={15} className="text-primary-on-surface" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h3 className="text-base sm:text-lg font-bold text-foreground leading-tight whitespace-nowrap">
                  {sectionTitle('financial-plan')}
                </h3>
                {planMinimized
                  ? <ChevronDown size={15} className="text-muted-foreground shrink-0" aria-hidden="true" />
                  : <ChevronUp size={15} className="text-muted-foreground shrink-0" aria-hidden="true" />}
              </div>
              <div className={`flex items-center gap-1 text-xs font-medium ${trend.color}`}>
                <TrendIcon size={12} aria-hidden="true" />
                <span>{trend.label}</span>
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={onJumpToDiagnostics}
            title="Ver desglose de salud financiera"
            className="min-h-11 hidden sm:inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1 text-xs font-medium text-muted-foreground hover:border-border-accent transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <span className={`font-black font-mono tabular-nums ${scoreColor(plan.score.total)}`}>
              {plan.score.total}
            </span>
            <span className="font-mono tabular-nums">/100</span>
            <span>· {levelLabel(plan.score.level)}</span>
          </button>
        </div>

        <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
          <button
            type="button"
            onClick={onOpenIncomeEditor}
            aria-label="Editar sueldo"
            className="min-h-11 inline-flex items-center gap-1.5 rounded-lg px-2.5 sm:px-3 text-xs font-semibold text-primary-on-surface hover:bg-primary/10 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <Pencil size={13} aria-hidden="true" />
            <span className="sm:hidden">Sueldo</span>
            <span className="hidden sm:inline">Editar sueldo</span>
          </button>
          <button
            type="button"
            onClick={onRequestClose}
            aria-label="Cerrar plan"
            title="Cerrar plan"
            className="min-h-11 min-w-11 inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-muted-foreground hover:text-destructive hover:bg-destructive-muted transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <X size={16} aria-hidden="true" />
            <span className="hidden sm:inline">Cerrar</span>
          </button>
        </div>
      </div>

      {incomeEditor}
    </header>
  );
};
