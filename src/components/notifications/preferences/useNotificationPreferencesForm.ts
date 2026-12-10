import { useEffect, useRef, useState } from 'react';
import type { NotificationPreferences } from '../../../types/finance';
import { showToast } from '../../../utils/toastHelpers';

export type InvalidField =
  | 'budgetWarning'
  | 'budgetCritical'
  | 'budgetExceeded'
  | 'unusualSpending'
  | 'lowBalance'
  | null;

export interface ThresholdRefs {
  budgetWarning: React.RefObject<HTMLInputElement | null>;
  budgetCritical: React.RefObject<HTMLInputElement | null>;
  budgetExceeded: React.RefObject<HTMLInputElement | null>;
  unusualSpending: React.RefObject<HTMLInputElement | null>;
  lowBalance: React.RefObject<HTMLInputElement | null>;
}

/** Maps a thrown validation message to the first offending threshold field. */
function invalidFieldFromMessage(message: string): InvalidField {
  if (/warning/i.test(message)) return 'budgetWarning';
  if (/critical/i.test(message)) return 'budgetCritical';
  if (/exceeded/i.test(message)) return 'budgetExceeded';
  if (/unusual/i.test(message)) return 'unusualSpending';
  if (/balance/i.test(message)) return 'lowBalance';
  return null;
}

function useThresholdInputRefs(): ThresholdRefs {
  const budgetWarning = useRef<HTMLInputElement>(null);
  const budgetCritical = useRef<HTMLInputElement>(null);
  const budgetExceeded = useRef<HTMLInputElement>(null);
  const unusualSpending = useRef<HTMLInputElement>(null);
  const lowBalance = useRef<HTMLInputElement>(null);
  return { budgetWarning, budgetCritical, budgetExceeded, unusualSpending, lowBalance };
}

function createPreferenceDraftHandlers(
  setLocalPreferences: React.Dispatch<React.SetStateAction<NotificationPreferences>>,
) {
  const handleToggle = (type: keyof NotificationPreferences['enabled']) => {
    setLocalPreferences(prev => ({
      ...prev,
      enabled: { ...prev.enabled, [type]: !prev.enabled[type] },
    }));
  };

  const handleThresholdChange = (
    threshold: keyof NotificationPreferences['thresholds'],
    value: string,
  ) => {
    const numValue = parseFloat(value);
    if (isNaN(numValue)) return;
    setLocalPreferences(prev => ({
      ...prev,
      thresholds: { ...prev.thresholds, [threshold]: numValue },
    }));
  };

  const handleQuietHoursToggle = () => {
    setLocalPreferences(prev => ({
      ...prev,
      quietHours: { ...prev.quietHours, enabled: !prev.quietHours.enabled },
    }));
  };

  const handleQuietHoursChange = (field: 'startHour' | 'endHour', value: string) => {
    const numValue = parseInt(value);
    if (isNaN(numValue) || numValue < 0 || numValue > 23) return;
    setLocalPreferences(prev => ({
      ...prev,
      quietHours: { ...prev.quietHours, [field]: numValue },
    }));
  };

  const handleDailyReminderToggle = () => {
    setLocalPreferences(prev => ({
      ...prev,
      dailyExpenseReminder: {
        ...prev.dailyExpenseReminder,
        enabled: !prev.dailyExpenseReminder.enabled,
      },
    }));
  };

  const handleReminderTimeChange = (value: string) => {
    const [hourValue, minuteValue] = value.split(':');
    const hour = parseInt(hourValue, 10);
    const minute = parseInt(minuteValue, 10);
    if (isNaN(hour) || isNaN(minute)) return;
    if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return;
    setLocalPreferences(prev => ({
      ...prev,
      dailyExpenseReminder: { ...prev.dailyExpenseReminder, hour, minute },
    }));
  };

  return {
    handleToggle,
    handleThresholdChange,
    handleQuietHoursToggle,
    handleQuietHoursChange,
    handleDailyReminderToggle,
    handleReminderTimeChange,
  };
}

interface UseNotificationPreferencesFormParams {
  preferences: NotificationPreferences;
  updatePreferences: (updates: Partial<NotificationPreferences>) => Promise<void>;
  onSave?: () => void;
}

function useDelayedCallback(delayMs: number) {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timerRef.current !== null) clearTimeout(timerRef.current);
  }, []);

  return (callback: () => void) => {
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      callback();
    }, delayMs);
  };
}

export function useNotificationPreferencesForm({
  preferences,
  updatePreferences,
  onSave,
}: UseNotificationPreferencesFormParams) {
  const [localPreferences, setLocalPreferences] = useState<NotificationPreferences>(preferences);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [invalidField, setInvalidField] = useState<InvalidField>(null);
  const thresholdRefs = useThresholdInputRefs();

  useEffect(() => {
    setLocalPreferences(preferences);
    setSaveError(null);
    setInvalidField(null);
  }, [preferences]);

  const draftHandlers = createPreferenceDraftHandlers(setLocalPreferences);

  const persistDraft = async (draft: NotificationPreferences): Promise<boolean> => {
    setSaving(true);
    setSaveError(null);
    setInvalidField(null);
    try {
      await updatePreferences(draft);
      return true;
    } catch (error: unknown) {
      const message = error instanceof Error
        ? error.message
        : 'No se pudieron guardar las preferencias.';
      const field = invalidFieldFromMessage(message);
      if (field) {
        setInvalidField(field);
        setSaveError(
          'Revisa los umbrales de alerta: el orden no es válido y no se guardó ningún cambio.',
        );
        thresholdRefs[field].current?.focus();
      } else {
        setSaveError('No se pudieron guardar las preferencias. Tus cambios siguen aquí.');
      }
      return false;
    } finally {
      setSaving(false);
    }
  };

  const scheduleClose = useDelayedCallback(500);

  const handleSave = async () => {
    const ok = await persistDraft(localPreferences);
    if (ok) {
      showToast.success('Preferencias guardadas correctamente');
      if (onSave) scheduleClose(onSave);
    }
  };

  const handleRetrySave = async () => {
    const ok = await persistDraft(localPreferences);
    if (ok) {
      showToast.success('Preferencias guardadas correctamente');
    }
  };

  return {
    localPreferences,
    saving,
    saveError,
    invalidField,
    thresholdRefs,
    ...draftHandlers,
    handleSave,
    handleRetrySave,
  };
}
