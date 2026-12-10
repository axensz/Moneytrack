'use client';

import React, { useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import type { BudgetRecommendation } from '../../../hooks/useBudgetRecommendations';

interface BudgetRecommendationsCardProps {
  recommendations: BudgetRecommendation[];
  displayAmount: (amount: number) => string;
  onUseRecommendation: (category: string, suggestedLimit: number) => void;
}

export const BudgetRecommendationsCard: React.FC<BudgetRecommendationsCardProps> = ({
  recommendations,
  displayAmount,
  onUseRecommendation,
}) => {
  const [expanded, setExpanded] = useState(false);

  if (recommendations.length === 0) return null;

  return (
    <section className="card" aria-labelledby="budget-recommendations-title">
      <button
        type="button"
        onClick={() => setExpanded(prev => !prev)}
        aria-expanded={expanded}
        className="w-full min-h-11 flex items-center justify-between gap-2 text-left rounded-lg cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <div className="flex items-center gap-2 min-w-0">
          <h3 id="budget-recommendations-title" className="text-sm font-bold text-foreground">
            Presupuestos sugeridos
          </h3>
          <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-muted px-1.5 py-0.5 text-[11px] font-semibold font-mono tabular-nums text-muted-foreground">
            {recommendations.length}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0 text-muted-foreground">
          <span className="hidden sm:inline text-[11px] font-medium">
            según tu historial de gastos
          </span>
          {expanded
            ? <ChevronUp size={16} aria-hidden="true" />
            : <ChevronDown size={16} aria-hidden="true" />}
        </div>
      </button>

      {expanded && (
        <div className="mt-2 divide-y divide-border/60 border-t border-border/60">
          {recommendations.map(rec => (
            <div
              key={rec.category}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 py-3 last:pb-0"
            >
              <div className="min-w-0">
                <p className="text-xs font-bold text-foreground">{rec.category}</p>
                <p className="text-[11px] text-muted-foreground mt-0.5 leading-relaxed tabular-nums">
                  Límite sugerido{' '}
                  <span className="font-semibold font-mono text-foreground">
                    {displayAmount(rec.suggestedLimit)}
                  </span>
                  /mes · {rec.reason}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onUseRecommendation(rec.category, rec.suggestedLimit)}
                className="min-h-11 shrink-0 rounded-lg border border-primary/30 bg-primary/10 px-3.5 py-2 text-xs font-semibold text-primary-on-surface hover:bg-primary/15 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                Usar sugerencia
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};
