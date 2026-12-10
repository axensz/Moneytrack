'use client';

import React from 'react';
import { Home, PiggyBank, Sparkles } from 'lucide-react';
import type { FinancialPlan } from '../../../../hooks/useFinancialPlan';

interface DistributionRowItem {
  label: string;
  pct: number;
  target: number;
  amount: number;
  targetAmount: number;
  gap: FinancialPlan['needsGap'];
  Icon: typeof Home;
}

const formatGapText = (
  item: DistributionRowItem,
  displayAmount: (amount: number) => string
): string => {
  if (item.gap.status === 'over') return `Te pasas por ${displayAmount(item.gap.difference)}`;
  if (item.gap.status === 'under') return `Faltan ${displayAmount(item.gap.difference)} para llegar`;
  if (item.gap.difference > 0) {
    return item.label === 'Ahorro'
      ? `Superas la meta por ${displayAmount(item.gap.difference)}`
      : `Margen ${displayAmount(item.gap.difference)}`;
  }
  return 'Dentro del rango';
};

const DistributionBarRow: React.FC<{
  item: DistributionRowItem;
  displayAmount: (amount: number) => string;
}> = ({ item, displayAmount }) => {
  const linearWidth = Math.min(100, Math.max(0, item.pct));
  const warn = item.gap.status === 'over' || item.gap.status === 'under';
  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <div className="flex items-center gap-2">
          <item.Icon size={16} className="text-muted-foreground" aria-hidden="true" />
          <span className="text-sm font-semibold text-foreground">{item.label}</span>
        </div>
        <div className="flex items-baseline gap-1 font-mono tabular-nums">
          <span className={`text-lg font-black ${warn ? 'text-destructive' : 'text-foreground'}`}>
            {item.pct}%
          </span>
          <span className="text-xs font-sans text-muted-foreground">/ {item.target}%</span>
        </div>
      </div>
      <div className="flex items-center justify-between text-[11px] mb-2 px-0.5 tabular-nums">
        <span className="text-muted-foreground">
          Usas{' '}
          <span className={`font-bold font-mono ${warn ? 'text-destructive' : 'text-foreground'}`}>
            {displayAmount(item.amount)}
          </span>
        </span>
        <span className="text-muted-foreground">
          ideal{' '}
          <span className="font-bold font-mono text-foreground">
            {displayAmount(item.targetAmount)}
          </span>
        </span>
      </div>
      <div className={`mb-2 text-[11px] font-semibold tabular-nums ${warn ? 'text-destructive' : 'text-success'}`}>
        {formatGapText(item, displayAmount)}
      </div>
      <div className="relative">
        <div className="w-full h-3 bg-muted rounded-full overflow-hidden">
          <div
            className={`h-full rounded-full ${warn ? 'bg-destructive' : 'bg-primary'} transition-[width] duration-700`}
            style={{ width: `${linearWidth}%` }}
          />
        </div>
        <div className="absolute -top-0.5 bottom-0 flex flex-col items-center" style={{ left: `${item.target}%` }}>
          <div className="w-0.5 h-4 bg-muted-foreground/60 rounded-full" />
        </div>
      </div>
      <div className="mt-1 text-[10px] text-muted-foreground text-right pr-0.5" style={{ marginRight: `${100 - item.target}%` }}>
        ideal {item.target}%
      </div>
    </div>
  );
};

export interface PlanDistributionCardProps {
  plan: FinancialPlan;
  declaredIncome: number;
  showIncomeEditor: boolean;
  incomeEditor: React.ReactNode;
  displayAmount: (amount: number) => string;
  onOpenIncomeEditor: () => void;
  onApplyDetectedIncome: (detectedIncome: number) => void;
}

export const PlanDistributionCard: React.FC<PlanDistributionCardProps> = ({
  plan,
  declaredIncome,
  showIncomeEditor,
  incomeEditor,
  displayAmount,
  onOpenIncomeEditor,
  onApplyDetectedIncome,
}) => {
  const rows: DistributionRowItem[] = [
    {
      label: 'Necesidades',
      pct: plan.rule503020.needsPct,
      target: 50,
      amount: plan.rule503020.needs,
      targetAmount: plan.needsGap.target,
      gap: plan.needsGap,
      Icon: Home,
    },
    {
      label: 'Gustos',
      pct: plan.rule503020.wantsPct,
      target: 30,
      amount: plan.rule503020.wants,
      targetAmount: plan.wantsGap.target,
      gap: plan.wantsGap,
      Icon: Sparkles,
    },
    {
      label: 'Ahorro',
      pct: Math.max(0, plan.rule503020.savingsPct),
      target: 20,
      amount: Math.max(0, plan.rule503020.savings),
      targetAmount: plan.savingsGap.target,
      gap: plan.savingsGap,
      Icon: PiggyBank,
    },
  ];

  return (
    <div className="card">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <h3 className="text-sm font-bold text-foreground">Distribución mensual</h3>
        <div className="flex items-center gap-2 text-right">
          <span className="text-[11px] text-muted-foreground font-medium tabular-nums">
            de {displayAmount(declaredIncome)} · {plan.analysisLabel}
          </span>
          <button
            type="button"
            onClick={onOpenIncomeEditor}
            className="min-h-11 inline-flex items-center rounded-lg px-2.5 text-xs font-semibold text-primary-on-surface transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            Editar sueldo
          </button>
        </div>
      </div>

      {incomeEditor}

      {!showIncomeEditor && plan.incomeInsight && (
        <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between rounded-xl border border-primary/20 bg-primary/5 p-3">
          <div className="min-w-0">
            <p className="text-xs font-bold text-foreground tabular-nums">
              Ingreso real detectado: {displayAmount(plan.incomeInsight.detectedMonthlyIncome)}/mes
            </p>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              Un {plan.incomeInsight.deltaPct}% {plan.incomeInsight.direction === 'higher' ? 'por encima' : 'por debajo'} de tu sueldo declarado ({plan.incomeInsight.basisLabel}).
            </p>
          </div>
          <button
            type="button"
            onClick={() => onApplyDetectedIncome(plan.incomeInsight!.detectedMonthlyIncome)}
            className="shrink-0 rounded-lg bg-primary-solid px-3 py-1.5 text-xs font-medium text-white transition-opacity hover:opacity-90"
          >
            Actualizar a {displayAmount(plan.incomeInsight.detectedMonthlyIncome)}
          </button>
        </div>
      )}

      <div className="space-y-5">
        {rows.map(item => (
          <DistributionBarRow key={item.label} item={item} displayAmount={displayAmount} />
        ))}
      </div>
    </div>
  );
};
