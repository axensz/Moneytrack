'use client';

import React, { useState } from 'react';
import {
  Calendar,
  ChevronDown,
  ChevronUp,
  CreditCard,
  PiggyBank,
  ShoppingBag,
  Sparkles,
  Wallet,
} from 'lucide-react';
import type {
  CategorySpendingAllocation,
  MonthlySalaryPlan,
} from '../../../../utils/salarySpendingPlan';

function getPaydayHint(salaryPlan: MonthlySalaryPlan): string {
  if (salaryPlan.monthlySalaryBase <= 0) {
    return 'Configura tu ingreso mensual para proyectar tu próximo pago';
  }
  const nextPaydayLabel = salaryPlan.nextPaydayDate.toLocaleDateString('es-CO', {
    day: 'numeric',
    month: 'short',
  });
  if (salaryPlan.remainingSalaryThisMonth <= 0) {
    return `Próximo pago estimado: ${nextPaydayLabel}`;
  }
  if (salaryPlan.isPaydayOverdue) {
    return `Esperado alrededor del ${nextPaydayLabel} (pendiente de registro)`;
  }
  if (salaryPlan.daysUntilPayday === 0) {
    return `Esperado alrededor del ${nextPaydayLabel} (hoy)`;
  }
  const unit = salaryPlan.daysUntilPayday === 1 ? 'día' : 'días';
  return `Esperado alrededor del ${nextPaydayLabel} (en ${salaryPlan.daysUntilPayday} ${unit})`;
}

export function SalaryPlanHeader({
  monthLabel,
  liquidAvailableNow,
  displayAmount,
}: {
  monthLabel: string;
  liquidAvailableNow: number;
  displayAmount: (amount: number) => string;
}) {
  const formattedMonth = monthLabel
    ? monthLabel.charAt(0).toUpperCase() + monthLabel.slice(1).toLowerCase()
    : '';
  return (
    <div className="flex flex-wrap items-start justify-between gap-2 mb-4">
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10">
          <Wallet size={15} className="text-primary-on-surface" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <h3 id="salary-spending-plan-title" className="text-sm font-bold text-foreground">
            Salario restante y plan de gasto
          </h3>
          <p className="text-[11px] text-muted-foreground">
            {formattedMonth} · automático cada mes
          </p>
        </div>
      </div>
      {liquidAvailableNow > 0 && (
        <span className="rounded-full bg-muted px-2.5 py-1 text-[11px] font-medium text-muted-foreground tabular-nums">
          Líquido hoy:{' '}
          <strong className="text-foreground">{displayAmount(liquidAvailableNow)}</strong>
        </span>
      )}
    </div>
  );
}

export function SalaryCycleBanner({
  salaryPlan,
  displayAmount,
}: {
  salaryPlan: MonthlySalaryPlan;
  displayAmount: (amount: number) => string;
}) {
  const paydayHint = getPaydayHint(salaryPlan);
  const hasRemaining = salaryPlan.remainingSalaryThisMonth > 0;
  return (
    <div className="rounded-xl bg-muted/60 p-3.5 sm:p-4 mb-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-muted-foreground">
            {salaryPlan.monthlySalaryBase <= 0
              ? 'Sin ingreso salarial configurado'
              : hasRemaining
                ? 'Restante de tu salario este mes'
                : 'Salario del mes completado'}
          </p>
          <p className="mt-1 text-2xl sm:text-3xl font-black font-mono tracking-tight text-foreground tabular-nums">
            {displayAmount(
              hasRemaining
                ? salaryPlan.remainingSalaryThisMonth
                : salaryPlan.salaryReceivedTowardsBase,
            )}
          </p>
          <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
            <Calendar size={12} className="shrink-0" aria-hidden="true" />
            <span>{paydayHint}</span>
          </p>
        </div>
        <div className="text-left sm:text-right">
          <p className="text-[11px] text-muted-foreground tabular-nums">
            Base mensual:{' '}
            <span className="font-semibold text-foreground">
              {displayAmount(salaryPlan.monthlySalaryBase)}
            </span>
          </p>
          <p className="text-[11px] text-muted-foreground tabular-nums">
            Recibido a cuenta:{' '}
            <span className="font-semibold text-foreground">
              {displayAmount(salaryPlan.salaryReceivedTowardsBase)}
            </span>{' '}
            ({salaryPlan.receivedPct}%)
          </p>
        </div>
      </div>

      <div className="mt-3">
        <div
          className="h-2 w-full rounded-full bg-foreground/15 overflow-hidden"
          role="progressbar"
          aria-label="Porcentaje del salario mensual recibido"
          aria-valuenow={salaryPlan.receivedPct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className="h-full rounded-full bg-primary transition-[width] duration-500"
            style={{ width: `${Math.min(100, salaryPlan.receivedPct)}%` }}
          />
        </div>
      </div>

      {(salaryPlan.advancesReceivedThisMonth > 0 || salaryPlan.bonusReceivedThisMonth > 0) && (
        <div className="mt-3 flex flex-wrap gap-2">
          {salaryPlan.advancesReceivedThisMonth > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-warning-muted px-2.5 py-1 text-[11px] font-semibold text-warning tabular-nums">
              Adelantos descontados: {displayAmount(salaryPlan.advancesReceivedThisMonth)}
            </span>
          )}
          {salaryPlan.bonusReceivedThisMonth > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-success-muted px-2.5 py-1 text-[11px] font-semibold text-success tabular-nums">
              <Sparkles size={11} aria-hidden="true" />
              Prima / extra aparte: {displayAmount(salaryPlan.bonusReceivedThisMonth)}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export function MonthlyDistributionSection({
  salaryPlan,
  showBreakdown,
  onToggleBreakdown,
  displayAmount,
}: {
  salaryPlan: MonthlySalaryPlan;
  showBreakdown: boolean;
  onToggleBreakdown: () => void;
  displayAmount: (amount: number) => string;
}) {
  const bd = salaryPlan.remainingSalaryBreakdown;
  return (
    <div className="mb-4">
      <div className="flex items-center justify-between mb-2">
        <p className="text-xs font-bold text-foreground">Cómo repartir tu mes</p>
        {bd && (
          <button
            type="button"
            onClick={onToggleBreakdown}
            aria-expanded={showBreakdown}
            className="min-h-11 px-2 inline-flex items-center gap-1 text-[11px] font-semibold text-primary-on-surface hover:underline rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <span>Ver plan del restante</span>
            {showBreakdown ? <ChevronUp size={13} aria-hidden="true" /> : <ChevronDown size={13} aria-hidden="true" />}
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-y-3 sm:divide-x divide-border/60 py-3 border-y border-border/60">
        <div className="pr-3">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
            <Calendar size={11} aria-hidden="true" />
            <span>Fijos del mes</span>
          </div>
          <p className="mt-1 text-sm font-black font-mono text-foreground tabular-nums">
            {displayAmount(salaryPlan.fixedCommitmentsTotal)}
          </p>
          {salaryPlan.fixedPendingThisMonth > 0 && (
            <p className="mt-0.5 text-[11px] font-mono text-muted-foreground tabular-nums">
              {displayAmount(salaryPlan.fixedPendingThisMonth)}{' '}
              <span className="font-sans">pendientes</span>
            </p>
          )}
        </div>

        <div className="sm:px-3">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
            <ShoppingBag size={11} aria-hidden="true" />
            <span>Gasto variable</span>
          </div>
          <p className="mt-1 text-sm font-black font-mono text-foreground tabular-nums">
            {displayAmount(salaryPlan.variableSpendingCap)}
          </p>
          <p className="mt-0.5 text-[11px] font-mono text-muted-foreground tabular-nums">
            ~{displayAmount(salaryPlan.monthlyWeeklyTarget)}
            <span className="font-sans">/sem</span>
          </p>
        </div>

        {salaryPlan.recommendedCreditPaydown > 0 && (
          <div className="pr-3 sm:px-3">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
              <CreditCard size={11} aria-hidden="true" />
              <span>Abono tarjetas</span>
            </div>
            <p className="mt-1 text-sm font-black font-mono text-foreground tabular-nums">
              {displayAmount(salaryPlan.recommendedCreditPaydown)}
            </p>
            <p className="mt-0.5 text-[11px] font-mono text-muted-foreground tabular-nums">
              <span className="font-sans">de </span>
              {displayAmount(salaryPlan.creditCardDebtTotal)}
            </p>
          </div>
        )}

        <div className="sm:pl-3">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
            <PiggyBank size={11} aria-hidden="true" />
            <span>Ahorro / colchón</span>
          </div>
          <p className="mt-1 text-sm font-black font-mono text-success tabular-nums">
            {displayAmount(salaryPlan.recommendedSavings)}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            {salaryPlan.creditCardDebtTotal > 0 ? 'reserva base' : 'meta mensual'}
          </p>
        </div>
      </div>

      {showBreakdown && bd && (
        <div className="mt-2.5 rounded-xl border border-border-accent bg-primary/5 p-3 text-xs space-y-1.5">
          <p className="font-bold text-foreground tabular-nums">
            Al llegar tu restante ({displayAmount(bd.incomingAmount)}):
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
            <div className="flex justify-between gap-2">
              <span className="text-muted-foreground">Cubrir fijos pendientes</span>
              <span className="font-bold text-foreground tabular-nums">{displayAmount(bd.forPendingFixed)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-muted-foreground">Gasto variable restante</span>
              <span className="font-bold text-foreground tabular-nums">{displayAmount(bd.forVariableRemaining)}</span>
            </div>
            {bd.forCreditPaydown > 0 && (
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Abonar a tarjetas</span>
                <span className="font-bold text-foreground tabular-nums">{displayAmount(bd.forCreditPaydown)}</span>
              </div>
            )}
            <div className="flex justify-between gap-2">
              <span className="text-muted-foreground">Guardar en ahorro</span>
              <span className="font-bold text-success tabular-nums">{displayAmount(bd.forSavings)}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function CategoryAllocationsSection({
  allocations,
  displayAmount,
  collapsibleLimit,
}: {
  allocations: readonly CategorySpendingAllocation[];
  displayAmount: (amount: number) => string;
  collapsibleLimit?: number;
}) {
  const [expanded, setExpanded] = useState(false);
  if (allocations.length === 0) return null;

  const limit = collapsibleLimit && !expanded ? collapsibleLimit : allocations.length;
  const visibleItems = allocations.slice(0, limit);
  const hiddenCount = Math.max(0, allocations.length - visibleItems.length);

  return (
    <div className="mb-1">
      {!collapsibleLimit && (
        <div className="flex items-center justify-between mb-2">
          <p className="text-xs font-bold text-foreground">Topes sugeridos por categoría</p>
          <span className="text-[10px] text-muted-foreground">mensual · semanal</span>
        </div>
      )}
      <div className="divide-y divide-border/60">
        {visibleItems.map(item => {
          const barColor =
            item.status === 'exceeded' ? 'bg-destructive' : item.status === 'warning' ? 'bg-warning' : 'bg-primary';
          const statusText =
            item.status === 'exceeded' ? 'text-destructive' : item.status === 'warning' ? 'text-warning' : 'text-muted-foreground';
          return (
            <div key={item.category} className="py-2.5 first:pt-1">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs font-semibold text-foreground truncate">{item.category}</span>
                <span className={`text-xs font-mono tabular-nums shrink-0 ${statusText}`}>
                  <strong className="text-foreground">{displayAmount(item.spentThisMonth)}</strong>
                  {' / '}
                  {displayAmount(item.monthlyLimit)}
                </span>
              </div>
              <div className="mt-1.5 h-1.5 w-full rounded-full bg-muted overflow-hidden">
                <div
                  className={`h-full rounded-full transition-[width] duration-500 ${barColor}`}
                  style={{ width: `${Math.min(100, item.pctUsed)}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>

      {collapsibleLimit && allocations.length > collapsibleLimit && (
        <button
          type="button"
          onClick={() => setExpanded(prev => !prev)}
          aria-expanded={expanded}
          className="mt-1 min-h-11 inline-flex items-center gap-1 text-xs font-semibold text-primary-on-surface hover:underline cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
        >
          <span>{expanded ? 'Ver menos categorías' : `Ver ${hiddenCount} categorías más`}</span>
          {expanded
            ? <ChevronUp size={13} aria-hidden="true" />
            : <ChevronDown size={13} aria-hidden="true" />}
        </button>
      )}
    </div>
  );
}
