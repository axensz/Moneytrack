'use client';

import React, { useRef, useState } from 'react';
import { Target, Trophy, Calendar, Trash2, DollarSign, X, Clock, CheckCircle2, Info, Lightbulb } from 'lucide-react';
import { useGoalsDomain } from '../../../hooks/useFinanceSelectors';
import { useUIPreferences } from '../../../contexts/UIPreferencesContext';
import { formatCurrency, formatNumberForInput, unformatNumber, parseCurrency, parseDateFromInput } from '../../../utils/formatters';
import { showToast } from '../../../utils/toastHelpers';
import { ConfirmDialog } from '../../modals/ConfirmDialog';
import { ACTION_ICONS, sectionTitle, UI_TEXT } from '../../../config/ui';
import type { SavingsGoal } from '../../../types/finance';

const createEmptyGoalForm = () => ({
  name: '',
  targetAmount: '',
  targetDate: '',
});
const NewIcon = ACTION_ICONS.new;

/**
 * Vista de metas de ahorro
 * Permite crear metas con montos objetivo y trackear progreso
 */
export const GoalsView: React.FC = () => {
  const {
    addGoal,
    deleteGoal,
    addSavings,
    goalStatuses,
    goalStats,
  } = useGoalsDomain();
  const { hideBalances } = useUIPreferences();

  const [showForm, setShowForm] = useState(false);
  const [showAddSavings, setShowAddSavings] = useState<string | null>(null);
  const [savingsAmount, setSavingsAmount] = useState('');
  const [showCompleted, setShowCompleted] = useState(false);
  const [goalToDelete, setGoalToDelete] = useState<SavingsGoal | null>(null);
  const [isSubmittingGoal, setIsSubmittingGoal] = useState(false);
  const submittingGoalRef = useRef(false);
  const submittingSavingsRef = useRef(false);

  const [formData, setFormData] = useState(createEmptyGoalForm);
  const [formErrors, setFormErrors] = useState<{ name?: string; targetAmount?: string }>({});
  const [savingsError, setSavingsError] = useState<string | null>(null);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submittingGoalRef.current) return;

    setFormErrors({});
    const amount = parseCurrency(formData.targetAmount);
    if (!formData.name.trim()) {
      const message = 'Ingresa un nombre para la meta';
      setFormErrors({ name: message });
      showToast.error(message);
      return;
    }
    if (isNaN(amount) || amount <= 0) {
      const message = 'El monto objetivo debe ser mayor a 0';
      setFormErrors({ targetAmount: message });
      showToast.error(message);
      return;
    }

    submittingGoalRef.current = true;
    setIsSubmittingGoal(true);
    try {
      await addGoal({
        name: formData.name.trim(),
        targetAmount: amount,
        currentAmount: 0,
        targetDate: formData.targetDate ? parseDateFromInput(formData.targetDate) : undefined,
        isCompleted: false,
      });

      showToast.success('Meta creada');
      setFormData(createEmptyGoalForm());
      setFormErrors({});
      setShowForm(false);
    } catch (error) {
      showToast.error(error instanceof Error ? error.message : 'No se pudo guardar la meta');
    } finally {
      submittingGoalRef.current = false;
      setIsSubmittingGoal(false);
    }
  };

  const handleCancelGoalForm = () => {
    if (isSubmittingGoal) return;
    setFormData(createEmptyGoalForm());
    setFormErrors({});
    setShowForm(false);
  };

  const handleToggleGoalForm = () => {
    if (showForm) {
      handleCancelGoalForm();
    } else {
      setFormErrors({});
      setShowForm(true);
    }
  };

  const handleAddSavings = async (event: React.FormEvent<HTMLFormElement>, goalId: string) => {
    event.preventDefault();
    if (submittingSavingsRef.current) return;

    setSavingsError(null);
    const amount = parseCurrency(savingsAmount);
    if (isNaN(amount) || amount <= 0) {
      const message = 'El monto debe ser mayor a 0';
      setSavingsError(message);
      showToast.error(message);
      return;
    }

    submittingSavingsRef.current = true;
    try {
      await addSavings(goalId, amount);
      showToast.success('Ahorro registrado');
      setSavingsAmount('');
      setSavingsError(null);
      setShowAddSavings(null);
    } catch (error) {
      showToast.error(error instanceof Error ? error.message : 'No se pudo registrar el ahorro');
    } finally {
      submittingSavingsRef.current = false;
    }
  };

  const handleDelete = (goal: SavingsGoal) => {
    setGoalToDelete(goal);
  };

  const confirmDeleteGoal = async () => {
    if (!goalToDelete) return;
    try {
      await deleteGoal(goalToDelete.id!);
      setGoalToDelete(null);
      showToast.success('Meta eliminada');
    } catch (error) {
      showToast.error(error instanceof Error ? error.message : 'No se pudo eliminar la meta');
    }
  };

  const activeGoals = goalStatuses.filter(gs => !gs.goal.isCompleted);
  const completedGoals = goalStatuses.filter(gs => gs.goal.isCompleted);

  const displayAmount = (amount: number) => hideBalances ? '••••••' : formatCurrency(amount);

  return (
    <div className="space-y-6 pb-16 lg:pb-0 animate-in fade-in slide-in-from-bottom-2 duration-500">
      <div className="card">
        {/* Header con descripción */}
        <div className="mb-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 id="view-heading-goals" tabIndex={-1} className="text-xl font-bold text-foreground">
                {sectionTitle('goals')}
              </h2>
              <p className="text-sm text-muted-foreground mt-0.5">
                Define y alcanza tus objetivos financieros
              </p>
            </div>
            <button
              type="button"
              onClick={handleToggleGoalForm}
              className="btn-primary w-full sm:w-auto text-sm"
            >
              <NewIcon size={16} aria-hidden="true" />
              {UI_TEXT.actions.newFeminine} meta
            </button>
          </div>
          {/* P-goals-isolated: las metas son un seguimiento informativo aparte.
              "Agregar ahorro" solo incrementa un contador; NO descuenta dinero de
              ninguna cuenta. Se divulga para evitar que el usuario crea que el
              dinero ahorrado dejó sus saldos (se contaría doble). */}
          <div className="mt-3 flex items-start gap-2 rounded-lg bg-info-muted border border-info/20 px-3 py-2">
            <Info size={14} className="mt-0.5 shrink-0 text-info" aria-hidden="true" />
            <p className="text-xs text-info">
              Seguimiento manual — registrar un ahorro aquí <strong>no mueve dinero</strong> de tus cuentas ni afecta tus saldos.
            </p>
          </div>
        </div>

        {/* Stats - tira plana sin tarjetas anidadas */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mb-6">
          <div className="rounded-xl bg-muted/50 p-3 flex flex-col justify-between">
            <div className="flex items-center gap-1.5 mb-1.5">
              <Target className="text-muted-foreground shrink-0" size={15} aria-hidden="true" />
              <span className="text-xs font-medium text-muted-foreground">Metas activas</span>
            </div>
            <p className="text-base sm:text-xl font-bold font-mono tabular-nums text-foreground">{goalStats.activeCount}</p>
          </div>
          <div className="rounded-xl bg-muted/50 p-3 flex flex-col justify-between">
            <div className="flex items-center gap-1.5 mb-1.5">
              <Target className="text-muted-foreground shrink-0" size={15} aria-hidden="true" />
              <span className="text-xs font-medium text-muted-foreground">Objetivo total</span>
            </div>
            <p className="text-base sm:text-xl font-bold font-mono tabular-nums text-foreground break-words">{displayAmount(goalStats.totalTarget)}</p>
          </div>
          <div className="rounded-xl bg-muted/50 p-3 flex flex-col justify-between">
            <div className="flex items-center gap-1.5 mb-1.5">
              <CheckCircle2 className="text-muted-foreground shrink-0" size={15} aria-hidden="true" />
              <span className="text-xs font-medium text-muted-foreground">Ahorrado</span>
            </div>
            <p className="text-base sm:text-xl font-bold font-mono tabular-nums text-foreground break-words">{displayAmount(goalStats.totalSaved)}</p>
          </div>
          <div className="rounded-xl bg-muted/50 p-3 flex flex-col justify-between">
            <div className="flex items-center gap-1.5 mb-1.5">
              <Trophy className="text-muted-foreground shrink-0" size={15} aria-hidden="true" />
              <span className="text-xs font-medium text-muted-foreground">Completadas</span>
            </div>
            <p className="text-base sm:text-xl font-bold font-mono tabular-nums text-foreground">{goalStats.completedCount}</p>
          </div>
        </div>

        {/* Subtítulo sección */}
        <h3 className="text-base font-semibold text-foreground mb-3">
          Mis metas
        </h3>

        {/* Form */}
        {showForm && (
          <form aria-labelledby="new-goal-title" onSubmit={handleSubmit} noValidate className="bg-muted/50 border border-border rounded-xl p-4 mb-4 space-y-3">
            <h4 id="new-goal-title" className="sr-only">Nueva meta</h4>
            <div>
              <label htmlFor="new-goal-name" className="block text-xs font-medium text-muted-foreground mb-1">Nombre de la meta</label>
              <input
                id="new-goal-name"
                type="text"
                value={formData.name}
                onChange={e => setFormData(f => ({ ...f, name: e.target.value }))}
                placeholder="Nombre de la meta (ej: Vacaciones)"
                className="input-base"
                aria-invalid={Boolean(formErrors.name)}
                aria-describedby={formErrors.name ? 'new-goal-name-error' : undefined}
              />
              {formErrors.name && <p id="new-goal-name-error" role="alert" className="mt-1 text-xs text-destructive">{formErrors.name}</p>}
            </div>

            <div>
              <label htmlFor="new-goal-amount" className="block text-xs font-medium text-muted-foreground mb-1">Monto objetivo</label>
              <input
                id="new-goal-amount"
                type="text"
                inputMode="numeric"
                value={formatNumberForInput(formData.targetAmount)}
                onChange={e => setFormData(f => ({ ...f, targetAmount: unformatNumber(e.target.value) }))}
                placeholder="Monto objetivo (COP)"
                className="input-base font-mono tabular-nums"
                aria-invalid={Boolean(formErrors.targetAmount)}
                aria-describedby={formErrors.targetAmount ? 'new-goal-amount-error' : undefined}
              />
              {formErrors.targetAmount && <p id="new-goal-amount-error" role="alert" className="mt-1 text-xs text-destructive">{formErrors.targetAmount}</p>}
            </div>

            <div>
              <label htmlFor="new-goal-date" className="text-xs font-medium text-muted-foreground mb-1 block">
                Fecha límite (opcional)
              </label>
              <input
                id="new-goal-date"
                type="date"
                value={formData.targetDate}
                onChange={e => setFormData(f => ({ ...f, targetDate: e.target.value }))}
                className="input-base"
              />
            </div>

            <div className="flex gap-2">
              <button
                type="submit"
                disabled={isSubmittingGoal}
                className="btn-submit flex-1 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isSubmittingGoal ? UI_TEXT.states.saving : 'Crear meta'}
              </button>
              <button
                type="button"
                onClick={handleCancelGoalForm}
                disabled={isSubmittingGoal}
                className="btn-cancel flex-1 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {UI_TEXT.actions.cancel}
              </button>
            </div>
          </form>
        )}

        {/* Active Goals */}
        {activeGoals.length > 0 ? (
          <div className="space-y-3">
            {activeGoals.map(({ goal, percentage, remaining, suggestedMonthly, daysRemaining, isOverdue }) => (
              <div
                key={goal.id}
                className="border border-border rounded-xl p-4 bg-card"
              >
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div className="min-w-0">
                    <span className="text-sm font-semibold text-foreground break-words">
                      {goal.name}
                    </span>
                    {goal.targetDate && (
                      <div className="flex items-center gap-1 mt-0.5">
                        {isOverdue ? (
                          <Clock size={12} className="text-destructive shrink-0" aria-hidden="true" />
                        ) : (
                          <Calendar size={12} className="text-muted-foreground shrink-0" aria-hidden="true" />
                        )}
                        <span className={`text-xs ${isOverdue ? 'text-destructive font-medium' : 'text-muted-foreground'}`}>
                          {isOverdue
                            ? `Vencida hace ${Math.abs(daysRemaining!)} ${Math.abs(daysRemaining!) === 1 ? 'día' : 'días'}`
                            : `${daysRemaining} ${daysRemaining === 1 ? 'día restante' : 'días restantes'}`
                          }
                        </span>
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      aria-label={`Agregar ahorro a ${goal.name}`}
                      onClick={() => {
                        if (showAddSavings === goal.id) {
                          setShowAddSavings(null);
                          setSavingsError(null);
                        } else {
                          setShowAddSavings(goal.id!);
                          setSavingsAmount('');
                          setSavingsError(null);
                        }
                      }}
                      className="inline-flex min-h-11 items-center gap-1 rounded-lg bg-success-muted px-3 text-xs font-semibold text-success transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      title="Agregar ahorro"
                    >
                      <DollarSign size={14} aria-hidden="true" />
                      <span>Ahorrar</span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Eliminar meta ${goal.name}`}
                      onClick={() => handleDelete(goal)}
                      className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-destructive-muted hover:text-destructive transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      title="Eliminar"
                    >
                      <Trash2 size={16} aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {/* Amounts */}
                <div className="flex flex-wrap items-baseline gap-2 mb-2 font-mono tabular-nums">
                  <span className="text-lg font-bold text-foreground">
                    {displayAmount(goal.currentAmount)}
                  </span>
                  <span className="text-xs font-sans text-muted-foreground">
                    de {displayAmount(goal.targetAmount)}
                  </span>
                </div>

                {/* Progress bar — marca mientras avanza, éxito al completar */}
                <div className="w-full bg-muted rounded-full h-2.5 mb-2 overflow-hidden">
                  <div
                    className={`h-2.5 rounded-full transition-[width,background-color] duration-500 ${percentage >= 100 ? 'bg-success' : 'bg-primary'}`}
                    style={{ width: `${Math.min(100, percentage)}%` }}
                  />
                </div>

                <div className="flex justify-between gap-2 text-xs text-muted-foreground tabular-nums">
                  <span>{percentage >= 100 ? 'Completada' : `${Math.min(100, percentage)}% completado`}</span>
                  <span className="font-mono">Faltan {displayAmount(remaining)}</span>
                </div>

                {suggestedMonthly && (
                  <p className="text-xs text-muted-foreground mt-1.5 flex items-center gap-1.5 tabular-nums">
                    <Lightbulb size={12} className="text-muted-foreground shrink-0" aria-hidden="true" />
                    Ahorra {displayAmount(suggestedMonthly)}/mes para alcanzar tu meta
                  </p>
                )}

                {/* Add savings form */}
                {showAddSavings === goal.id && (
                  <form aria-label={`Agregar ahorro a ${goal.name}`} onSubmit={event => handleAddSavings(event, goal.id!)} noValidate className="mt-3">
                    <div className="flex gap-2">
                      <label htmlFor={`goal-savings-${goal.id}`} className="sr-only">Monto a ahorrar para {goal.name}</label>
                      <input
                        id={`goal-savings-${goal.id}`}
                        type="text"
                        inputMode="numeric"
                        value={formatNumberForInput(savingsAmount)}
                        onChange={e => setSavingsAmount(unformatNumber(e.target.value))}
                        placeholder="Monto a ahorrar"
                        className="input-base font-mono tabular-nums flex-1 text-sm"
                        aria-invalid={Boolean(savingsError)}
                        aria-describedby={savingsError ? `goal-savings-${goal.id}-error` : undefined}
                        autoFocus
                      />
                      <button type="submit" className="btn-submit text-sm px-3">
                        Ahorrar
                      </button>
                      <button
                        type="button"
                        aria-label={`Cerrar ahorro para ${goal.name}`}
                        onClick={() => {
                          setShowAddSavings(null);
                          setSavingsAmount('');
                          setSavingsError(null);
                        }}
                        className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      >
                        <X size={16} aria-hidden="true" />
                      </button>
                    </div>
                    {savingsError && <p id={`goal-savings-${goal.id}-error`} role="alert" className="mt-1 text-xs text-destructive">{savingsError}</p>}
                  </form>
                )}
                {showAddSavings === goal.id && (
                  <p className="mt-1.5 text-[11px] text-muted-foreground">
                    Solo actualiza el progreso de la meta; no descuenta de tus cuentas.
                  </p>
                )}
              </div>
            ))}
          </div>
        ) : (
          !showForm && (
            <div className="text-center py-8 text-muted-foreground">
              <Target size={40} className="mx-auto mb-3 opacity-30" aria-hidden="true" />
              <p className="text-sm font-medium text-foreground">No hay metas de ahorro</p>
              <p className="text-xs mt-1">Crea una meta para empezar a ahorrar con propósito</p>
            </div>
          )
        )}

        {/* Completed Goals */}
        {completedGoals.length > 0 && (
          <div className="mt-4">
            <button
              type="button"
              onClick={() => setShowCompleted(!showCompleted)}
              className="min-h-11 inline-flex items-center px-2 rounded-lg text-sm text-muted-foreground hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              {showCompleted ? 'Ocultar' : 'Mostrar'} completadas ({completedGoals.length})
            </button>
            {showCompleted && (
              <div className="mt-2 space-y-2">
                {completedGoals.map(({ goal }) => (
                  <div key={goal.id} className="flex items-center justify-between p-3 bg-success-muted rounded-lg">
                    <div className="flex items-center gap-2">
                      <Trophy size={16} className="text-warning" aria-hidden="true" />
                      <span className="text-sm font-medium text-foreground">
                        {goal.name}
                      </span>
                    </div>
                    <span className="text-sm font-mono tabular-nums text-success font-semibold">
                      {displayAmount(goal.targetAmount)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Confirmación eliminar meta */}
      <ConfirmDialog
        isOpen={!!goalToDelete}
        title="Eliminar meta"
        message={goalToDelete && (
          <>
            ¿Eliminar la meta{' '}
            <span className="font-semibold text-foreground">{goalToDelete.name}</span>?
          </>
        )}
        confirmLabel={UI_TEXT.actions.delete}
        onConfirm={confirmDeleteGoal}
        onClose={() => setGoalToDelete(null)}
      />
    </div>
  );
};
