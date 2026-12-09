'use client';

import React from 'react';
import { formatNumberForInput, unformatNumber } from '../../../../utils/formatters';
import { UI_TEXT } from '../../../../config/ui';

interface PlanIncomeEditorProps {
  incomeEdit: string;
  paydayEdit: string;
  inferredPayday?: number;
  onIncomeChange: (rawNumeric: string) => void;
  onPaydayChange: (rawDay: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
}

/**
 * Formulario compacto para editar el sueldo mensual y el día habitual de pago
 * (opcional, 1–31) sin reiniciar el plan financiero (SPEC-6).
 */
export function PlanIncomeEditor({
  incomeEdit,
  paydayEdit,
  inferredPayday,
  onIncomeChange,
  onPaydayChange,
  onSubmit,
  onCancel,
}: PlanIncomeEditorProps) {
  return (
    <form
      onSubmit={event => {
        event.preventDefault();
        onSubmit();
      }}
      className="mb-4 rounded-xl border border-primary/15 bg-primary/5 p-3"
    >
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12 sm:items-end">
        <div className="sm:col-span-6">
          <label htmlFor="financial-plan-income" className="label-base">
            Sueldo mensual
          </label>
          <input
            id="financial-plan-income"
            type="text"
            inputMode="numeric"
            value={formatNumberForInput(incomeEdit)}
            onChange={event => onIncomeChange(unformatNumber(event.target.value))}
            className="input-base mt-1 w-full"
            aria-label="Sueldo mensual"
          />
        </div>
        <div className="sm:col-span-3">
          <label htmlFor="financial-plan-payday" className="label-base">
            Día habitual de pago
          </label>
          <input
            id="financial-plan-payday"
            type="number"
            inputMode="numeric"
            min={1}
            max={31}
            value={paydayEdit}
            onChange={event => onPaydayChange(event.target.value)}
            placeholder={inferredPayday ? `Auto (${inferredPayday})` : '1–31 (auto)'}
            className="input-base mt-1 w-full"
            aria-label="Día habitual de pago"
          />
        </div>
        <div className="flex gap-2 sm:col-span-3">
          <button type="submit" className="btn-submit min-h-11 flex-1 sm:flex-none">
            Guardar
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="btn-cancel min-h-11 flex-1 sm:flex-none"
          >
            {UI_TEXT.actions.cancel}
          </button>
        </div>
      </div>
      <p className="mt-2 text-[11px] text-muted-foreground">
        Las metas y sugerencias se recalcularán con este sueldo.
      </p>
    </form>
  );
}
