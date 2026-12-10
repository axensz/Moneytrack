'use client';

import React from 'react';
import { AlertTriangle, ArrowRight, Lightbulb } from 'lucide-react';
import type { FinancialPlan } from '../../../../hooks/useFinancialPlan';
import type { MonthlySalaryPlan } from '../../../../utils/salarySpendingPlan';
import { levelLabel, scoreColor } from './PlanScoreCard';

function formatMonthTitle(monthLabel: string): string {
  if (!monthLabel) return '';
  const trimmed = monthLabel.trim();
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1).toLowerCase();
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

function getPaydayShortHint(salaryPlan: MonthlySalaryPlan): string {
  if (salaryPlan.monthlySalaryBase <= 0) return 'Sin sueldo configurado';
  const dateLabel = salaryPlan.nextPaydayDate.toLocaleDateString('es-CO', {
    day: 'numeric',
    month: 'short',
  });
  if (salaryPlan.remainingSalaryThisMonth <= 0) return `Próximo: ${dateLabel}`;
  if (salaryPlan.isPaydayOverdue) return `${dateLabel} (pendiente de registro)`;
  if (salaryPlan.daysUntilPayday === 0) return `${dateLabel} (hoy)`;
  return `${dateLabel} · en ${salaryPlan.daysUntilPayday}d`;
}

const KeyFiguresRow: React.FC<{
  salaryPlan: MonthlySalaryPlan;
  displayAmount: (amount: number) => string;
}> = ({ salaryPlan, displayAmount }) => {
  const hasRemainingSalary = salaryPlan.remainingSalaryThisMonth > 0;
  const salaryLabel = salaryPlan.monthlySalaryBase <= 0
    ? 'Sin ingreso salarial'
    : hasRemainingSalary
      ? 'Restante de tu salario este mes'
      : 'Salario del mes completado';

  return (
    <div className="mt-5 pt-4 border-t border-border/70 grid grid-cols-1 sm:grid-cols-3 gap-4">
      <div>
        <p className="text-xs text-muted-foreground">{salaryLabel}</p>
        <p className="mt-0.5 text-base font-bold font-mono tabular-nums text-foreground">
          {displayAmount(
            hasRemainingSalary
              ? salaryPlan.remainingSalaryThisMonth
              : salaryPlan.salaryReceivedTowardsBase,
          )}
        </p>
        <p className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
          {getPaydayShortHint(salaryPlan)} · {salaryPlan.receivedPct}% recibido
        </p>
      </div>

      <div>
        <p className="text-xs text-muted-foreground">Fijos pendientes</p>
        <p className="mt-0.5 text-base font-bold font-mono tabular-nums text-foreground">
          {displayAmount(salaryPlan.fixedPendingThisMonth)}
        </p>
        <p className="mt-0.5 text-[11px] text-muted-foreground font-mono tabular-nums">
          <span className="font-sans">de </span>
          {displayAmount(salaryPlan.fixedCommitmentsTotal)}
          <span className="font-sans"> del mes</span>
        </p>
      </div>

      <div>
        <p className="text-xs text-muted-foreground">
          {salaryPlan.liquidAvailableNow > 0 ? 'Líquido hoy' : 'Ahorro meta'}
        </p>
        <p className="mt-0.5 text-base font-bold font-mono tabular-nums text-foreground">
          {displayAmount(
            salaryPlan.liquidAvailableNow > 0
              ? salaryPlan.liquidAvailableNow
              : salaryPlan.recommendedSavings,
          )}
        </p>
        <p className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
          {salaryPlan.liquidAvailableNow > 0 ? 'disponible en cuentas' : 'reserva mensual'}
        </p>
      </div>
    </div>
  );
};

const SummaryFocusRow: React.FC<{
  plan: FinancialPlan;
  displayAmount: (amount: number) => string;
  onJumpToDiagnostics: () => void;
}> = ({ plan, displayAmount, onJumpToDiagnostics }) => {
  const topAction = plan.actionItems[0];
  const topRisk = plan.accountInsights.liquidityRisks[0];
  const extraRisks = Math.max(0, plan.accountInsights.liquidityRisks.length - 1);

  if (!topAction && !plan.nextStep && !topRisk) return null;

  return (
    <div className="mt-4 pt-4 border-t border-border/70 space-y-2">
      {topAction ? (
        <div className="flex items-start gap-2 text-xs text-muted-foreground leading-relaxed">
          <Lightbulb size={14} className="text-primary-on-surface shrink-0 mt-0.5" aria-hidden="true" />
          <p>
            <span className="font-semibold text-primary-on-surface">Tu prioridad este mes</span>
            {' · '}
            <span className="font-semibold text-foreground">{topAction.label}</span> (
            <span className="font-semibold font-mono tabular-nums text-foreground">
              {displayAmount(topAction.amount)}
            </span>
            ).
          </p>
        </div>
      ) : plan.nextStep ? (
        <div className="flex items-start gap-2 text-xs text-muted-foreground leading-relaxed">
          <Lightbulb size={14} className="text-primary-on-surface shrink-0 mt-0.5" aria-hidden="true" />
          <p>{plan.nextStep.message}</p>
        </div>
      ) : null}

      {topRisk && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 text-xs"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle size={14} className="text-destructive shrink-0" aria-hidden="true" />
            <p className="text-foreground truncate">
              <span className="font-semibold">
                Liquidez en {topRisk.accountName}
                {extraRisks > 0 ? ` (+${extraRisks})` : ''}:
              </span>{' '}
              <span className="font-bold font-mono tabular-nums text-destructive">
                faltan {displayAmount(topRisk.shortfall)}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onJumpToDiagnostics}
            className="min-h-11 -my-2 shrink-0 inline-flex items-center gap-1 rounded-lg px-2 text-xs font-semibold text-destructive hover:bg-destructive-muted transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <span>Ver</span>
            <ArrowRight size={13} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
};

export const PlanHeroSpendingPanel: React.FC<{
  plan: FinancialPlan;
  displayAmount: (amount: number) => string;
  onJumpToDiagnostics: () => void;
}> = ({ plan, displayAmount, onJumpToDiagnostics }) => {
  const { salaryPlan } = plan;
  const pace = getPaceLabel(salaryPlan.remainingDaysInMonth);
  const paceAmount =
    salaryPlan.remainingDaysInMonth < 7
      ? salaryPlan.variableRemainingThisMonth
      : salaryPlan.safeWeeklySpend;
  const variableBarTone =
    salaryPlan.variableUsedPct >= 100
      ? 'bg-destructive'
      : salaryPlan.variableUsedPct >= 80
        ? 'bg-warning'
        : 'bg-primary';
  const hasSalaryNotes =
    salaryPlan.advancesReceivedThisMonth > 0 || salaryPlan.bonusReceivedThisMonth > 0;

  return (
    <section className="card" aria-label="Resumen operativo del mes">
      <div className="flex items-center justify-between gap-2 mb-3">
        <p className="text-xs text-muted-foreground min-w-0">
          <span className="font-semibold text-foreground">Salario restante y plan de gasto</span>
          {salaryPlan.monthLabel ? ` · ${formatMonthTitle(salaryPlan.monthLabel)}` : ''}
        </p>
        <button
          type="button"
          onClick={onJumpToDiagnostics}
          className="sm:hidden min-h-11 -my-2 shrink-0 whitespace-nowrap inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground cursor-pointer"
        >
          <span className={`font-black font-mono tabular-nums ${scoreColor(plan.score.total)}`}>
            {plan.score.total}
          </span>
          <span className="font-mono tabular-nums">/100</span>
          <span>· {levelLabel(plan.score.level)}</span>
        </button>
      </div>

      {salaryPlan.isTightMonth && (
        <div
          role="status"
          className="mb-4 rounded-xl border border-warning/40 bg-warning-muted px-3 py-2 text-xs text-warning"
        >
          <p className="font-semibold">Mes ajustado: sin margen variable disponible</p>
          <p className="mt-0.5 text-foreground/85 tabular-nums">
            Tus compromisos fijos ({displayAmount(salaryPlan.fixedCommitmentsTotal)}) cubren o
            superan tu base salarial ({displayAmount(salaryPlan.monthlySalaryBase)}).
          </p>
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <p className="text-xs text-muted-foreground">{pace.title}</p>
          <p className="mt-1 text-3xl sm:text-4xl font-black font-mono tracking-tight text-primary-on-surface tabular-nums">
            {displayAmount(paceAmount)}
            <span className="text-sm font-sans font-semibold text-muted-foreground">
              {pace.suffix}
            </span>
          </p>
          <p className="mt-1 text-xs text-muted-foreground font-mono tabular-nums">
            ~{displayAmount(salaryPlan.safeDailySpend)}
            <span className="font-sans">
              /día · quedan {salaryPlan.remainingDaysInMonth}{' '}
              {salaryPlan.remainingDaysInMonth === 1 ? 'día' : 'días'}
            </span>
          </p>
        </div>

        <div className="sm:text-right">
          <p className="text-xs text-muted-foreground">Cupo variable restante</p>
          <p className="mt-0.5 text-base font-bold font-mono tabular-nums text-foreground">
            {displayAmount(salaryPlan.variableRemainingThisMonth)}
            <span className="text-xs font-sans font-normal text-muted-foreground">
              {' '}de {displayAmount(salaryPlan.variableSpendingCap)}
            </span>
          </p>
        </div>
      </div>

      <div className="mt-3 h-1.5 w-full rounded-full bg-muted overflow-hidden">
        <div
          className={`h-full rounded-full transition-[width] duration-500 ${variableBarTone}`}
          style={{ width: `${Math.min(100, salaryPlan.variableUsedPct)}%` }}
        />
      </div>

      {hasSalaryNotes && (
        <p className="mt-2.5 text-[11px] text-muted-foreground tabular-nums">
          {salaryPlan.advancesReceivedThisMonth > 0 && (
            <span>
              Adelantos descontados:{' '}
              <span className="font-mono text-foreground">
                {displayAmount(salaryPlan.advancesReceivedThisMonth)}
              </span>
            </span>
          )}
          {salaryPlan.advancesReceivedThisMonth > 0 && salaryPlan.bonusReceivedThisMonth > 0 && ' · '}
          {salaryPlan.bonusReceivedThisMonth > 0 && (
            <span>
              Prima aparte:{' '}
              <span className="font-mono text-foreground">
                {displayAmount(salaryPlan.bonusReceivedThisMonth)}
              </span>
            </span>
          )}
        </p>
      )}

      <KeyFiguresRow salaryPlan={salaryPlan} displayAmount={displayAmount} />

      <SummaryFocusRow
        plan={plan}
        displayAmount={displayAmount}
        onJumpToDiagnostics={onJumpToDiagnostics}
      />
    </section>
  );
};
