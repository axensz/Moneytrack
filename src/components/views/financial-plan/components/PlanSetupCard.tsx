'use client';

import React from 'react';
import { Shield, Sparkles, Target } from 'lucide-react';
import { sectionTitle, UI_TEXT } from '../../../../config/ui';
import { formatNumberForInput, unformatNumber } from '../../../../utils/formatters';
import type { PlanEmptyStateInfo } from '../hooks/useFinancialPlanViewState';

export interface PlanSetupCardProps {
  showSetup: boolean;
  setupForm: { startMonth: string; income: string };
  onShowSetup: () => void;
  onCancelSetup: () => void;
  onChangeSetupForm: React.Dispatch<React.SetStateAction<{ startMonth: string; income: string }>>;
  onSubmitSetup: () => void;
}

export const PlanSetupCard: React.FC<PlanSetupCardProps> = ({
  showSetup,
  setupForm,
  onShowSetup,
  onCancelSetup,
  onChangeSetupForm,
  onSubmitSetup,
}) => (
  <div className="card">
    <div className="text-center py-4 sm:py-6">
      <div className="mx-auto mb-3 sm:mb-4 flex h-12 w-12 sm:h-16 sm:w-16 items-center justify-center rounded-2xl bg-primary/10">
        <Target size={24} className="text-primary" />
      </div>
      <h3 className="text-xl sm:text-2xl font-black text-gray-900 dark:text-gray-100">
        {sectionTitle('financial-plan')}
      </h3>
      <p className="text-sm text-gray-500 dark:text-gray-400 mt-1.5 sm:mt-2 max-w-sm mx-auto leading-relaxed">
        Analiza tus hábitos, obtén un score personalizado y proyecta tu ahorro con IA
      </p>

      {!showSetup ? (
        <button type="button" onClick={onShowSetup} className="btn-primary mt-4 sm:mt-5 mx-auto">
          <Sparkles size={18} /> Iniciar plan
        </button>
      ) : (
        <div className="mt-4 sm:mt-5 max-w-sm mx-auto space-y-3 text-left p-4 sm:p-5 bg-muted/50 rounded-2xl border border-border">
          <div className="flex items-center gap-2 text-[11px] text-muted-foreground justify-center mb-1">
            <Shield size={12} className="text-muted-foreground" />
            Se guarda en tu cuenta para que persista entre sesiones.
          </div>
          <div>
            <label htmlFor="plan-setup-start-month" className="label-base">Analizar desde</label>
            <input
              id="plan-setup-start-month"
              type="month"
              value={setupForm.startMonth}
              onChange={e => onChangeSetupForm(f => ({ ...f, startMonth: e.target.value }))}
              className="input-base"
            />
          </div>
          <div>
            <label htmlFor="plan-setup-income" className="label-base">Ingreso mensual</label>
            <input
              id="plan-setup-income"
              type="text"
              inputMode="numeric"
              value={formatNumberForInput(setupForm.income)}
              onChange={e => onChangeSetupForm(f => ({ ...f, income: unformatNumber(e.target.value) }))}
              placeholder="Ej: 4.000.000"
              className="input-base"
            />
          </div>
          <div className="flex gap-2 pt-1">
            <button type="button" onClick={onSubmitSetup} className="btn-submit flex-1">Iniciar</button>
            <button type="button" onClick={onCancelSetup} className="btn-cancel flex-1">{UI_TEXT.actions.cancel}</button>
          </div>
        </div>
      )}
    </div>
  </div>
);

export interface PlanInsufficientDataCardProps {
  startMonth: string;
  planEmptyState: PlanEmptyStateInfo | null;
  incomeEditor: React.ReactNode;
  onOpenIncomeEditor: () => void;
  onRequestReconfigure: () => void;
}

export const PlanInsufficientDataCard: React.FC<PlanInsufficientDataCardProps> = ({
  startMonth,
  planEmptyState,
  incomeEditor,
  onOpenIncomeEditor,
  onRequestReconfigure,
}) => (
  <div className="card text-center py-8">
    <p className="text-sm font-bold text-gray-900 dark:text-gray-100">
      {planEmptyState?.title ?? 'No hay suficientes datos'}
    </p>
    <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto leading-relaxed">
      {planEmptyState?.message ?? `No hay suficientes datos desde ${startMonth} para generar el plan.`}
    </p>
    <div className="mt-3 flex justify-center gap-3">
      <button type="button" onClick={onOpenIncomeEditor} className="min-h-11 px-2 text-xs font-semibold text-primary-on-surface hover:underline">
        Editar sueldo
      </button>
      <button type="button" onClick={onRequestReconfigure} className="min-h-11 px-2 text-xs font-semibold text-primary-on-surface hover:underline">
        Reconfigurar
      </button>
    </div>
    <div className="mt-4 text-left">{incomeEditor}</div>
  </div>
);
