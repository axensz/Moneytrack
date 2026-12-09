'use client';

import React from 'react';
import { Clock, CreditCard, Shield, TrendingUp, Zap } from 'lucide-react';
import type { FinancialPlan } from '../../../../hooks/useFinancialPlan';

const formatCoverageMonths = (months: number): string => {
  const floored = Math.floor(months * 10) / 10;
  return floored.toLocaleString('es-CO', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
};

const emergencyIconColor = (fund: FinancialPlan['emergencyFund']): string => {
  if (fund.monthlyExpenses <= 0) return 'text-gray-400';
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

const creditUtilizationMeta = (ratio: number) => {
  if (ratio <= 0.3) return { color: 'text-success', label: 'sano' };
  if (ratio <= 0.5) return { color: 'text-warning', label: 'medio' };
  return { color: 'text-destructive', label: 'alto' };
};

export const PlanSavingsProjectionCard: React.FC<{
  plan: FinancialPlan;
  displayAmount: (amount: number) => string;
}> = ({ plan, displayAmount }) => {
  const milestones = [
    { months: 3, amount: plan.projection.in3Months, icon: <Clock size={14} /> },
    { months: 6, amount: plan.projection.in6Months, icon: <TrendingUp size={14} /> },
    { months: 12, amount: plan.projection.in12Months, icon: <Zap size={14} /> },
  ];
  const creditMeta = plan.creditUtilization
    ? creditUtilizationMeta(plan.creditUtilization.ratio)
    : null;

  return (
    <div className="card">
      <h3 className="text-sm font-bold text-gray-900 dark:text-gray-100 mb-4">Proyección de ahorro</h3>
      <div className="grid grid-cols-3 gap-3 mb-4">
        {milestones.map(item => (
          <div key={item.months} className="rounded-xl p-4 text-center bg-gray-50 dark:bg-gray-800/50">
            <div className="mx-auto mb-2 flex h-7 w-7 items-center justify-center rounded-lg text-gray-400 bg-gray-100 dark:bg-gray-700/50">
              {item.icon}
            </div>
            <p className="text-sm font-black text-gray-900 dark:text-gray-100">{displayAmount(item.amount)}</p>
            <p className="text-[10px] font-medium text-muted-foreground mt-0.5">{item.months} meses</p>
          </div>
        ))}
      </div>

      <div className="p-3.5 rounded-xl bg-gray-50 dark:bg-gray-800/50">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2">
            <Shield size={14} className={emergencyIconColor(plan.emergencyFund)} />
            <span className="text-xs font-bold text-gray-800 dark:text-gray-200">Fondo de emergencia</span>
          </div>
          {plan.emergencyFund.monthlyExpenses > 0 && (
            <span className="text-xs font-bold text-gray-900 dark:text-gray-100">
              {formatCoverageMonths(plan.emergencyFund.coverageMonths)}{' '}
              <span className="font-normal text-muted-foreground">meses cubiertos</span>
            </span>
          )}
        </div>

        {plan.emergencyFund.monthlyExpenses > 0 ? (
          <>
            <div className="relative">
              <div className="w-full h-2 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-[width] duration-700 ${emergencyBarColor(plan.emergencyFund.status)}`}
                  style={{ width: `${Math.min(100, (plan.emergencyFund.coverageMonths / 6) * 100)}%` }}
                />
              </div>
              <div className="absolute -top-0.5 bottom-0 w-0.5 bg-gray-500 dark:bg-gray-400 rounded-full" style={{ left: '50%' }} />
            </div>
            <div className="flex justify-between mt-1.5 text-[10px] text-muted-foreground">
              <span>mín 3 · ideal 6 meses</span>
              <span className="font-medium">{formatEmergencyProgressLabel(plan.emergencyFund)}</span>
            </div>
          </>
        ) : (
          <p className="text-[11px] text-muted-foreground leading-relaxed">
            Registra tus gastos para calcular cuántos meses cubre tu fondo de emergencia.
          </p>
        )}
      </div>

      {plan.creditUtilization && creditMeta && (
        <div className="mt-3 flex items-center justify-between p-2.5 rounded-xl bg-gray-50 dark:bg-gray-800/50">
          <div className="flex items-center gap-2">
            <CreditCard size={13} className="text-gray-400" />
            <span className="text-[11px] text-gray-600 dark:text-gray-400">Uso de tarjetas</span>
          </div>
          <div className="flex items-center gap-2">
            <span className={`text-xs font-bold ${creditMeta.color}`}>
              {Math.round(plan.creditUtilization.ratio * 100)}%
            </span>
            <span className="text-[10px] text-muted-foreground">{creditMeta.label}</span>
          </div>
        </div>
      )}
    </div>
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
    <div className="card">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-sm font-bold text-gray-900 dark:text-gray-100">Histórico</h3>
        <span className="text-[11px] text-muted-foreground font-medium">
          Prom: {avgMonthlySavings >= 0 ? '+' : ''}{displayAmount(avgMonthlySavings)}/mes
        </span>
      </div>
      <div className="space-y-1.5 max-h-56 overflow-y-auto scrollbar-thin pr-1">
        {[...months].reverse().map(m => {
          const barWidth = Math.min(100, Math.max(5, ((m.savingsRate + 30) / 80) * 100));
          const isPositive = m.savingsRate >= 0;
          const isCurrent = m.key === currentMonthKey;
          return (
            <div
              key={m.key}
              className={`flex items-center gap-3 py-2.5 px-3 rounded-xl transition-colors ${isCurrent ? 'bg-purple-50/50 dark:bg-purple-900/10 border border-purple-200/30 dark:border-purple-800/20' : 'hover:bg-gray-50 dark:hover:bg-gray-800/30'}`}
            >
              <span className={`text-[11px] font-semibold w-14 shrink-0 ${isCurrent ? 'text-purple-600 dark:text-purple-400' : 'text-gray-500 dark:text-gray-400'}`}>
                {m.label}{isCurrent ? ' •' : ''}
              </span>
              <div className="flex-1 h-2 bg-gray-100 dark:bg-gray-800 rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-[width] duration-500 ${isPositive ? 'bg-emerald-500' : 'bg-rose-500'}`}
                  style={{ width: `${barWidth}%` }}
                />
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className={`text-xs font-bold ${isPositive ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                  {isPositive ? '+' : ''}{m.savingsRate}%
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
