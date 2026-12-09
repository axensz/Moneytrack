/**
 * NotificationPreferences — truthful, scoped, accessible notification settings.
 *
 * The foreground device-status surface is derived from `currentDevice.state`
 * alone, and the form preserves local draft edits across failed saves.
 */

import { Save } from 'lucide-react';
import { UI_TEXT } from '../../config/ui';
import { useNotificationContext } from '../../contexts/NotificationContext';
import { DeviceStatusCard } from './preferences/DeviceStatusCard';
import {
  AlertThresholdsCard,
  DailyReminderCard,
  NotificationTypesCard,
  QuietHoursCard,
} from './preferences/PreferenceSections';
import { useNotificationPreferencesForm } from './preferences/useNotificationPreferencesForm';

interface NotificationPreferencesProps {
  onSave?: () => void;
  onRequestSignIn?: () => void;
}

export function NotificationPreferences({ onSave, onRequestSignIn }: NotificationPreferencesProps) {
  const { preferences, updatePreferences, currentDevice } = useNotificationContext();
  const form = useNotificationPreferencesForm({ preferences, updatePreferences, onSave });

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <DeviceStatusCard
        state={currentDevice.state}
        pendingAction={currentDevice.pendingAction}
        result={currentDevice.result}
        storedTimeZone={form.localPreferences.timeZone}
        onActivate={() => void currentDevice.activate()}
        onDisable={() => void currentDevice.disable()}
        onSendTest={() => void currentDevice.sendTest()}
        onUpdateTimeZone={() => void currentDevice.updateTimeZone()}
        onReconcile={() => void currentDevice.reconcile()}
        onRequestSignIn={onRequestSignIn}
      />

      <DailyReminderCard
        reminder={form.localPreferences.dailyExpenseReminder}
        onToggle={form.handleDailyReminderToggle}
        onTimeChange={form.handleReminderTimeChange}
      />

      <NotificationTypesCard
        enabled={form.localPreferences.enabled}
        onToggle={form.handleToggle}
      />

      <AlertThresholdsCard
        thresholds={form.localPreferences.thresholds}
        thresholdRefs={form.thresholdRefs}
        invalidField={form.invalidField}
        onChange={form.handleThresholdChange}
      />

      <QuietHoursCard
        quietHours={form.localPreferences.quietHours}
        onToggle={form.handleQuietHoursToggle}
        onChange={form.handleQuietHoursChange}
      />

      {form.saveError && (
        <div role="alert" className="card bg-destructive-muted text-destructive">
          <p className="text-sm">{form.saveError}</p>
          <div className="mt-3 flex justify-end">
            <button
              type="button"
              onClick={form.handleRetrySave}
              disabled={form.saving}
              className="btn-cancel control-target-44 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Reintentar guardado
            </button>
          </div>
        </div>
      )}

      <div className="flex justify-end">
        <button
          type="button"
          onClick={form.handleSave}
          disabled={form.saving}
          className="btn-primary control-target-44 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <Save className="w-5 h-5" />
          {form.saving ? UI_TEXT.states.saving : 'Guardar cambios'}
        </button>
      </div>
    </div>
  );
}
