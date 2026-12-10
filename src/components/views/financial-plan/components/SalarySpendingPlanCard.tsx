'use client';

import React, { useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronUp, RefreshCw } from 'lucide-react';
import type { BudgetSyncDiff, MonthlySalaryPlan } from '../../../../utils/salarySpendingPlan';
import {
  CategoryAllocationsSection,
  MonthlyDistributionSection,
  SalaryCycleBanner,
  SalaryPlanHeader,
} from './SalaryPlanSections';

interface SalarySpendingPlanCardProps {
  salaryPlan: MonthlySalaryPlan;
  autoSyncBudgets: boolean;
  syncDiff: BudgetSyncDiff;
  isSyncing: boolean;
  isSavingAutoSync: boolean;
  displayAmount: (amount: number) => string;
  onToggleAutoSync: (nextEnabled: boolean) => void;
  onSyncNow: () => void;
  /** 'full' incluye banner de salario y ritmo (uso standalone/tests); 'operational' asume resumen arriba. */
  variant?: 'full' | 'operational';
}

function getPaceLabel(remainingDays: number): { title: string; suffix: string } {
  if (remainingDays < 7) {
    return {
      title:
        remainingDays === 1
          ? 'Para el último día del mes'
          : `Para los últimos ${remainingDays} días`,
      suffix: ' restante',
    };
  }
  return { title: 'Ritmo seguro de gasto', suffix: ' /sem' };
}

function AutoBudgetSyncFooter({
  autoSyncBudgets,
  syncDiff,
  isSyncing,
  isSavingAutoSync,
  onToggleAutoSync,
  onSyncNow,
}: {
  autoSyncBudgets: boolean;
  syncDiff: BudgetSyncDiff;
  isSyncing: boolean;
  isSavingAutoSync: boolean;
  onToggleAutoSync: (nextEnabled: boolean) => void;
  onSyncNow: () => void;
}) {
  const pendingSyncCount = syncDiff.toCreate.length + syncDiff.toUpdate.length;
  return (
    <div className="border-t border-border/70 pt-4 mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-center gap-2 min-w-0">
        <button
          type="button"
          role="switch"
          aria-checked={autoSyncBudgets}
          aria-label="Sincronizar presupuestos automáticamente"
          disabled={isSavingAutoSync || isSyncing}
          onClick={() => onToggleAutoSync(!autoSyncBudgets)}
          className="min-h-11 min-w-11 inline-flex shrink-0 cursor-pointer items-center justify-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:opacity-50"
        >
          <span
            aria-hidden="true"
            className={`relative inline-flex h-6 w-11 items-center rounded-full border-2 border-transparent transition-colors ${
              autoSyncBudgets ? 'bg-primary-solid' : 'bg-foreground/20'
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
                autoSyncBudgets ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </span>
        </button>
        <p className="text-xs font-medium text-foreground">
          Sincronizar presupuestos automáticamente
        </p>
      </div>

      <div className="shrink-0">
        {syncDiff.hasChanges ? (
          <button
            type="button"
            onClick={onSyncNow}
            disabled={isSyncing}
            className="min-h-11 w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-lg bg-primary-solid px-3.5 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
          >
            <RefreshCw size={13} className={isSyncing ? 'animate-spin' : ''} aria-hidden="true" />
            <span>{isSyncing ? 'Sincronizando…' : `Sincronizar ahora (${pendingSyncCount})`}</span>
          </button>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-success">
            <CheckCircle2 size={14} aria-hidden="true" />
            Presupuestos al día
          </span>
        )}
      </div>
    </div>
  );
}

function FullSalaryPacingBlock({
  salaryPlan,
  displayAmount,
}: {
  salaryPlan: MonthlySalaryPlan;
  displayAmount: (amount: number) => string;
}) {
  const variableBarTone =
    salaryPlan.variableUsedPct >= 100
      ? 'bg-destructive'
      : salaryPlan.variableUsedPct >= 80
        ? 'bg-warning'
        : 'bg-primary';
  const pace = getPaceLabel(salaryPlan.remainingDaysInMonth);
  const paceAmount =
    salaryPlan.remainingDaysInMonth < 7
      ? salaryPlan.variableRemainingThisMonth
      : salaryPlan.safeWeeklySpend;

  return (
    <>
      <SalaryPlanHeader
        monthLabel={salaryPlan.monthLabel}
        liquidAvailableNow={salaryPlan.liquidAvailableNow}
        displayAmount={displayAmount}
      />

      <SalaryCycleBanner salaryPlan={salaryPlan} displayAmount={displayAmount} />

      {salaryPlan.isTightMonth && (
        <div
          role="status"
          className="mb-4 rounded-xl border border-warning/40 bg-warning-muted px-3.5 py-2.5 text-xs text-warning"
        >
          <p className="font-semibold">Mes ajustado: sin margen variable disponible</p>
          <p className="mt-0.5 text-foreground/85">
            Tus compromisos fijos ({displayAmount(salaryPlan.fixedCommitmentsTotal)}) cubren o superan
            tu base salarial de este mes ({displayAmount(salaryPlan.monthlySalaryBase)}).
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-border/70 rounded-xl bg-muted/40 mb-4">
        <div className="p-3 sm:p-3.5">
          <p className="text-[11px] font-medium text-muted-foreground">{pace.title}</p>
          <p className="mt-1 text-lg font-black font-mono text-primary-on-surface tabular-nums">
            {displayAmount(paceAmount)}
            <span className="text-xs font-sans font-semibold text-muted-foreground">{pace.suffix}</span>
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground font-mono tabular-nums">
            ~{displayAmount(salaryPlan.safeDailySpend)}
            <span className="font-sans">
              /día · quedan {salaryPlan.remainingDaysInMonth}{' '}
              {salaryPlan.remainingDaysInMonth === 1 ? 'día' : 'días'}
            </span>
          </p>
        </div>

        <div className="p-3 sm:p-3.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-medium text-muted-foreground">Cupo variable restante</p>
            <span className="text-[11px] font-semibold font-mono text-muted-foreground tabular-nums">
              {salaryPlan.variableUsedPct}% usado
            </span>
          </div>
          <p className="mt-1 text-lg font-black font-mono text-foreground tabular-nums">
            {displayAmount(salaryPlan.variableRemainingThisMonth)}
            <span className="text-xs font-sans font-normal text-muted-foreground">
              {' '}de {displayAmount(salaryPlan.variableSpendingCap)}
            </span>
          </p>
          <div className="mt-2 h-1.5 w-full rounded-full bg-muted overflow-hidden">
            <div
              className={`h-full rounded-full transition-[width] duration-500 ${variableBarTone}`}
              style={{ width: `${Math.min(100, salaryPlan.variableUsedPct)}%` }}
            />
          </div>
        </div>
      </div>
    </>
  );
}

export function SalarySpendingPlanCard({
  salaryPlan,
  autoSyncBudgets,
  syncDiff,
  isSyncing,
  isSavingAutoSync,
  displayAmount,
  onToggleAutoSync,
  onSyncNow,
  variant = 'full',
}: SalarySpendingPlanCardProps) {
  const [showBreakdown, setShowBreakdown] = useState(false);
  const [showSplit, setShowSplit] = useState(false);

  return (
    <section className="card" aria-labelledby="salary-spending-plan-title">
      {variant === 'full' ? (
        <>
          <FullSalaryPacingBlock salaryPlan={salaryPlan} displayAmount={displayAmount} />
          <MonthlyDistributionSection
            salaryPlan={salaryPlan}
            showBreakdown={showBreakdown}
            onToggleBreakdown={() => setShowBreakdown(prev => !prev)}
            displayAmount={displayAmount}
          />
          <CategoryAllocationsSection
            allocations={salaryPlan.categoryAllocations}
            displayAmount={displayAmount}
          />
        </>
      ) : (
        <>
          <div className="flex items-center justify-between gap-2 mb-3">
            <h3 id="salary-spending-plan-title" className="text-sm font-bold text-foreground">
              Topes por categoría
            </h3>
            <button
              type="button"
              onClick={() => setShowSplit(prev => !prev)}
              aria-expanded={showSplit}
              className="min-h-11 -my-2 inline-flex items-center gap-1 rounded-lg px-2 text-xs font-semibold text-primary-on-surface hover:bg-primary/10 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span>{showSplit ? 'Ocultar reparto' : 'Ver reparto del mes'}</span>
              {showSplit
                ? <ChevronUp size={14} aria-hidden="true" />
                : <ChevronDown size={14} aria-hidden="true" />}
            </button>
          </div>

          {showSplit && (
            <div className="mb-4">
              <MonthlyDistributionSection
                salaryPlan={salaryPlan}
                showBreakdown={showBreakdown}
                onToggleBreakdown={() => setShowBreakdown(prev => !prev)}
                displayAmount={displayAmount}
              />
            </div>
          )}

          <CategoryAllocationsSection
            allocations={salaryPlan.categoryAllocations}
            displayAmount={displayAmount}
            collapsibleLimit={3}
          />
        </>
      )}

      {salaryPlan.categoryAllocations.length > 0 && (
        <AutoBudgetSyncFooter
          autoSyncBudgets={autoSyncBudgets}
          syncDiff={syncDiff}
          isSyncing={isSyncing}
          isSavingAutoSync={isSavingAutoSync}
          onToggleAutoSync={onToggleAutoSync}
          onSyncNow={onSyncNow}
        />
      )}
    </section>
  );
}
