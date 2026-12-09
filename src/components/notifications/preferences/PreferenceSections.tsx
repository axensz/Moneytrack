import { AlertTriangle, Clock, CreditCard, DollarSign, Users } from 'lucide-react';
import type { NotificationPreferences } from '../../../types/finance';
import { SwitchInput, ThresholdInput, ToggleItem } from './PreferenceControls';
import type { InvalidField, ThresholdRefs } from './useNotificationPreferencesForm';

const HOURS_OF_DAY = Array.from({ length: 24 }, (_, hour) => hour);

export function DailyReminderCard({
  reminder,
  onToggle,
  onTimeChange,
}: {
  reminder: NotificationPreferences['dailyExpenseReminder'];
  onToggle: () => void;
  onTimeChange: (value: string) => void;
}) {
  const formattedTime = `${reminder.hour.toString().padStart(2, '0')}:${reminder.minute.toString().padStart(2, '0')}`;
  return (
    <div className="card">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <Clock className="w-5 h-5 text-muted-foreground" />
          <h3 className="text-lg font-semibold text-foreground">
            Recordatorio diario de gastos
          </h3>
        </div>
        <SwitchInput
          id="daily-expense-reminder-enabled"
          label="Recordatorio diario de gastos"
          checked={reminder.enabled}
          onChange={onToggle}
        />
      </div>
      <p id="daily-expense-reminder-desc" className="text-sm text-muted-foreground mb-4">
        Elige la hora en la que quieres que MoneyTrack te recuerde agregar tus gastos.
      </p>
      {reminder.enabled && (
        <div className="space-y-2">
          <div className="max-w-xs">
            <label htmlFor="daily-expense-reminder-time" className="label-base">
              Hora del aviso
            </label>
            <input
              id="daily-expense-reminder-time"
              type="time"
              value={formattedTime}
              onChange={e => onTimeChange(e.target.value)}
              className="input-base"
              aria-describedby="daily-expense-reminder-desc"
            />
          </div>
        </div>
      )}
    </div>
  );
}

export function NotificationTypesCard({
  enabled,
  onToggle,
}: {
  enabled: NotificationPreferences['enabled'];
  onToggle: (type: keyof NotificationPreferences['enabled']) => void;
}) {
  return (
    <div className="card">
      <h3 className="text-lg font-semibold text-foreground mb-4">
        Tipos de notificaciones
      </h3>
      <div className="space-y-4">
        <ToggleItem
          id="type-budget"
          icon={<DollarSign className="w-5 h-5" />}
          label="Alertas de presupuesto"
          description="Recibe notificaciones cuando te acerques o excedas tus límites de presupuesto"
          checked={enabled.budget}
          onChange={() => onToggle('budget')}
        />
        <ToggleItem
          id="type-recurring"
          icon={<CreditCard className="w-5 h-5" />}
          label="Recordatorios de pagos"
          description="Recibe recordatorios antes de que venzan tus pagos recurrentes"
          checked={enabled.recurring}
          onChange={() => onToggle('recurring')}
        />
        <ToggleItem
          id="type-unusual"
          icon={<AlertTriangle className="w-5 h-5" />}
          label="Gastos inusuales"
          description="Recibe alertas cuando realices compras significativamente mayores al promedio"
          checked={enabled.unusualSpending}
          onChange={() => onToggle('unusualSpending')}
        />
        <ToggleItem
          id="type-low-balance"
          icon={<DollarSign className="w-5 h-5" />}
          label="Saldo bajo"
          description="Recibe alertas cuando el saldo de tus cuentas caiga por debajo del umbral"
          checked={enabled.lowBalance}
          onChange={() => onToggle('lowBalance')}
        />
        <ToggleItem
          id="type-debt"
          icon={<Users className="w-5 h-5" />}
          label="Recordatorios de deudas"
          description="Recibe recordatorios sobre deudas pendientes"
          checked={enabled.debt}
          onChange={() => onToggle('debt')}
        />
      </div>
    </div>
  );
}

export function AlertThresholdsCard({
  thresholds,
  thresholdRefs,
  invalidField,
  onChange,
}: {
  thresholds: NotificationPreferences['thresholds'];
  thresholdRefs: ThresholdRefs;
  invalidField: InvalidField;
  onChange: (threshold: keyof NotificationPreferences['thresholds'], value: string) => void;
}) {
  return (
    <div className="card">
      <h3 className="text-lg font-semibold text-foreground mb-4">
        Umbrales de alerta
      </h3>
      <div className="space-y-4">
        <ThresholdInput
          id="threshold-budget-warning"
          inputRef={thresholdRefs.budgetWarning}
          label="Advertencia de presupuesto"
          value={thresholds.budgetWarning}
          onChange={v => onChange('budgetWarning', v)}
          suffix="%"
          min={0}
          max={100}
          description="Alerta cuando alcances este porcentaje del presupuesto"
          invalid={invalidField === 'budgetWarning'}
        />
        <ThresholdInput
          id="threshold-budget-critical"
          inputRef={thresholdRefs.budgetCritical}
          label="Presupuesto crítico"
          value={thresholds.budgetCritical}
          onChange={v => onChange('budgetCritical', v)}
          suffix="%"
          min={0}
          max={100}
          description="Alerta de alta prioridad a este porcentaje"
          invalid={invalidField === 'budgetCritical'}
        />
        <ThresholdInput
          id="threshold-budget-exceeded"
          inputRef={thresholdRefs.budgetExceeded}
          label="Presupuesto excedido"
          value={thresholds.budgetExceeded}
          onChange={v => onChange('budgetExceeded', v)}
          suffix="%"
          min={0}
          max={200}
          description="Alerta cuando excedas el presupuesto"
          invalid={invalidField === 'budgetExceeded'}
        />
        <ThresholdInput
          id="threshold-unusual"
          inputRef={thresholdRefs.unusualSpending}
          label="Gasto inusual"
          value={thresholds.unusualSpending}
          onChange={v => onChange('unusualSpending', v)}
          suffix="%"
          min={100}
          max={1000}
          description="Alerta cuando un gasto supere este porcentaje del promedio"
          invalid={invalidField === 'unusualSpending'}
        />
        <ThresholdInput
          id="threshold-low-balance"
          inputRef={thresholdRefs.lowBalance}
          label="Saldo bajo"
          value={thresholds.lowBalance}
          onChange={v => onChange('lowBalance', v)}
          suffix="COP"
          min={0}
          max={10000000}
          step={10000}
          description="Alerta cuando el saldo caiga por debajo de este monto"
          invalid={invalidField === 'lowBalance'}
        />
      </div>
    </div>
  );
}

export function QuietHoursCard({
  quietHours,
  onToggle,
  onChange,
}: {
  quietHours: NotificationPreferences['quietHours'];
  onToggle: () => void;
  onChange: (field: 'startHour' | 'endHour', value: string) => void;
}) {
  return (
    <div className="card">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <Clock className="w-5 h-5 text-muted-foreground" />
          <h3 className="text-lg font-semibold text-foreground">
            Horas silenciosas
          </h3>
        </div>
        <SwitchInput
          id="quiet-hours-enabled"
          label="Horas silenciosas"
          checked={quietHours.enabled}
          onChange={onToggle}
        />
      </div>
      <p id="quiet-hours-desc" className="text-sm text-muted-foreground mb-4">
        No mostrar notificaciones emergentes durante estas horas (las notificaciones se guardarán en el centro)
      </p>
      {quietHours.enabled && (
        <div className="flex gap-4">
          <div className="flex-1">
            <label htmlFor="quiet-hours-start" className="label-base">
              Desde
            </label>
            <select
              id="quiet-hours-start"
              value={quietHours.startHour}
              onChange={e => onChange('startHour', e.target.value)}
              className="input-base"
              aria-describedby="quiet-hours-desc"
            >
              {HOURS_OF_DAY.map(hour => (
                <option key={hour} value={hour}>
                  {hour.toString().padStart(2, '0')}:00
                </option>
              ))}
            </select>
          </div>
          <div className="flex-1">
            <label htmlFor="quiet-hours-end" className="label-base">
              Hasta
            </label>
            <select
              id="quiet-hours-end"
              value={quietHours.endHour}
              onChange={e => onChange('endHour', e.target.value)}
              className="input-base"
              aria-describedby="quiet-hours-desc"
            >
              {HOURS_OF_DAY.map(hour => (
                <option key={hour} value={hour}>
                  {hour.toString().padStart(2, '0')}:00
                </option>
              ))}
            </select>
          </div>
        </div>
      )}
    </div>
  );
}
