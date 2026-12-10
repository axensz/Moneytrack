'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  PieChart,
  Sparkles,
  ToggleLeft,
  ToggleRight,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useBudgetsDomain, useCategoryDomain, useTransactionDomain } from '../../../hooks/useFinanceSelectors';
import { useUIPreferences } from '../../../contexts/UIPreferencesContext';
import { UI_LABELS } from '../../../config/constants';
import { ACTION_ICONS, sectionTitle, UI_TEXT } from '../../../config/ui';
import { formatCurrency, formatNumberForInput, parseCurrency, unformatNumber } from '../../../utils/formatters';
import { showToast } from '../../../utils/toastHelpers';
import { useBudgetRecommendations } from '../../../hooks/useBudgetRecommendations';
import { ConfirmDialog } from '../../modals/ConfirmDialog';

export interface BudgetDraft {
  category: string;
  suggestedLimit: number;
}

const createEmptyBudgetForm = () => ({ category: '', monthlyLimit: '' });
const NewIcon = ACTION_ICONS.new;

interface BudgetsViewProps {
  initialDraft?: BudgetDraft | null;
  onInitialDraftApplied?: () => void;
  onOpenFinancialPlan?: () => void;
}

export const BudgetsView: React.FC<BudgetsViewProps> = ({
  initialDraft,
  onInitialDraftApplied,
  onOpenFinancialPlan,
}) => {
  const { budgets, addBudget, updateBudget, deleteBudget, budgetStatuses, budgetStats } = useBudgetsDomain();
  const { categories } = useCategoryDomain();
  const { transactions, balanceTransactions = transactions } = useTransactionDomain();
  const { hideBalances } = useUIPreferences();
  const analysisTransactions = balanceTransactions.length > 0 ? balanceTransactions : transactions;

  const [showForm, setShowForm] = useState(false);
  const [budgetsMinimized, setBudgetsMinimized] = useState(false);
  const [formData, setFormData] = useState(createEmptyBudgetForm);
  const [formErrors, setFormErrors] = useState<{ category?: string; monthlyLimit?: string }>({});
  const [budgetToDelete, setBudgetToDelete] = useState<{ id: string; category: string } | null>(null);
  const [isSubmittingBudget, setIsSubmittingBudget] = useState(false);
  const submittingBudgetRef = useRef(false);

  const availableCategories = useMemo(
    () => categories.expense.filter(cat => !budgets.some(b => b.category === cat)),
    [budgets, categories.expense],
  );

  const budgetAnalysis = useBudgetRecommendations(analysisTransactions, budgets);
  const selectedRecommendation = formData.category
    ? budgetAnalysis?.recommendations.find(r => r.category === formData.category)
    : undefined;

  const displayAmount = (amount: number) => hideBalances ? '••••••' : formatCurrency(amount);

  useEffect(() => {
    if (!initialDraft) return;

    setBudgetsMinimized(false);
    setShowForm(true);
    setFormErrors({});
    setFormData({
      category: initialDraft.category,
      monthlyLimit: String(initialDraft.suggestedLimit),
    });
    onInitialDraftApplied?.();
  }, [initialDraft, onInitialDraftApplied]);

  const handleBudgetSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submittingBudgetRef.current) return;

    setFormErrors({});
    const limit = parseCurrency(formData.monthlyLimit);
    if (!formData.category) {
      const message = 'Selecciona una categoría';
      setFormErrors({ category: message });
      showToast.error(message);
      return;
    }
    if (isNaN(limit) || limit <= 0) {
      const message = 'El límite debe ser mayor a 0';
      setFormErrors({ monthlyLimit: message });
      showToast.error(message);
      return;
    }
    submittingBudgetRef.current = true;
    setIsSubmittingBudget(true);
    try {
      await addBudget({ category: formData.category, monthlyLimit: limit, isActive: true });
    showToast.success('Presupuesto creado');
    setFormData(createEmptyBudgetForm());
    setFormErrors({});
    setShowForm(false);
    } catch (error) {
      showToast.error(error instanceof Error ? error.message : 'No se pudo guardar el presupuesto');
    } finally {
      submittingBudgetRef.current = false;
      setIsSubmittingBudget(false);
    }
  };

  const handleCancelBudgetForm = () => {
    if (isSubmittingBudget) return;
    setFormData(createEmptyBudgetForm());
    setFormErrors({});
    setShowForm(false);
  };

  const handleToggleBudgetForm = () => {
    setBudgetsMinimized(false);
    if (showForm && !budgetsMinimized) {
      handleCancelBudgetForm();
      return;
    }
    setFormErrors({});
    setShowForm(true);
  };

  const handleDelete = (id: string, category: string) => {
    setBudgetToDelete({ id, category });
  };

  const confirmDeleteBudget = async () => {
    if (!budgetToDelete) return;
    try {
      await deleteBudget(budgetToDelete.id);
      setBudgetToDelete(null);
      showToast.success('Presupuesto eliminado');
    } catch (error) {
      showToast.error(error instanceof Error ? error.message : 'No se pudo eliminar el presupuesto');
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'exceeded': return <XCircle size={16} className="text-destructive" />;
      case 'warning': return <AlertTriangle size={16} className="text-warning" />;
      default: return <CheckCircle2 size={16} className="text-success" />;
    }
  };

  return (
    <div className="space-y-4 pb-16 lg:pb-0 animate-in fade-in slide-in-from-bottom-2 duration-500">
      <div className="card">
        <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
          <div>
            <h2 id="view-heading-budgets" tabIndex={-1} className="text-xl font-bold text-foreground">
              <button
                type="button"
                onClick={() => setBudgetsMinimized(prev => !prev)}
                aria-expanded={!budgetsMinimized}
                className="inline-flex min-h-11 items-center gap-2 rounded-lg text-left transition-colors hover:text-primary-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <span>{sectionTitle('budgets')}</span>
                {budgetsMinimized
                  ? <ChevronDown size={16} className="text-muted-foreground" aria-hidden="true" />
                  : <ChevronUp size={16} className="text-muted-foreground" aria-hidden="true" />}
              </button>
            </h2>
            <p className="text-sm text-muted-foreground mt-0.5">Límites mensuales por categoría</p>
          </div>
          {availableCategories.length > 0 && (
            <button
              type="button"
              onClick={handleToggleBudgetForm}
              className="btn-primary text-sm"
            >
              <NewIcon size={16} aria-hidden="true" /> {UI_TEXT.actions.new}
            </button>
          )}
        </div>

        {!budgetsMinimized && budgetStats.active > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-xl bg-muted/50 p-3 flex flex-col justify-between">
              <p className="text-xs font-medium text-muted-foreground">Activos</p>
              <p className="mt-1 text-base sm:text-lg font-bold font-mono tabular-nums text-foreground">
                {budgetStats.active}
              </p>
            </div>
            <div className="rounded-xl bg-muted/50 p-3 flex flex-col justify-between">
              <p className="text-xs font-medium text-muted-foreground">Presupuestado</p>
              <p className="mt-1 text-base sm:text-lg font-bold font-mono tabular-nums text-foreground break-words">
                {displayAmount(budgetStats.totalBudgeted)}
              </p>
            </div>
            <div className="rounded-xl bg-muted/50 p-3 flex flex-col justify-between">
              <p className="text-xs font-medium text-muted-foreground">Gastado</p>
              <p className="mt-1 text-base sm:text-lg font-bold font-mono tabular-nums text-foreground break-words">
                {displayAmount(budgetStats.totalSpent)}
              </p>
            </div>
            <div className={`rounded-xl p-3 flex flex-col justify-between ${budgetStats.exceeded > 0 ? 'bg-destructive-muted' : 'bg-muted/50'}`}>
              <p className={`text-xs font-medium ${budgetStats.exceeded > 0 ? 'text-destructive' : 'text-muted-foreground'}`}>
                Excedidos
              </p>
              <p className={`mt-1 text-base sm:text-lg font-bold font-mono tabular-nums ${budgetStats.exceeded > 0 ? 'text-destructive' : 'text-foreground'}`}>
                {budgetStats.exceeded}
              </p>
            </div>
          </div>
        )}
      </div>

      {!budgetsMinimized && (
        <>
          {showForm && (
            <form className="card" aria-labelledby="new-budget-title" onSubmit={handleBudgetSubmit} noValidate>
              <h3 id="new-budget-title" className="text-sm font-semibold text-foreground mb-3">Nuevo presupuesto</h3>
              <div className="space-y-3">
                <div>
                  <label htmlFor="new-budget-category" className="block text-xs font-medium text-muted-foreground mb-1">Categoría</label>
                  <select
                    id="new-budget-category"
                    value={formData.category}
                    onChange={e => setFormData(f => ({ ...f, category: e.target.value }))}
                    className="input-base"
                    aria-invalid={Boolean(formErrors.category)}
                    aria-describedby={formErrors.category ? 'new-budget-category-error' : undefined}
                  >
                    <option value="">{UI_LABELS.forms.selectCategory}</option>
                    {availableCategories.map(cat => (<option key={cat} value={cat}>{cat}</option>))}
                  </select>
                  {formErrors.category && <p id="new-budget-category-error" role="alert" className="mt-1 text-xs text-destructive">{formErrors.category}</p>}
                </div>

                {selectedRecommendation && selectedRecommendation.suggestedLimit > 0 && (
                  <div className="flex items-center justify-between gap-2 p-3 rounded-lg bg-primary/5 border border-border-accent">
                    <p className="text-xs text-foreground">
                      <Sparkles size={12} className="inline mr-1 text-primary-on-surface" aria-hidden="true" />
                      Sugerencia: <strong className="font-mono tabular-nums">{formatCurrency(selectedRecommendation.suggestedLimit)}/mes</strong>
                      <span className="block text-muted-foreground mt-0.5">{selectedRecommendation.reason}</span>
                    </p>
                    <button
                      type="button"
                      onClick={() => setFormData(f => ({ ...f, monthlyLimit: String(selectedRecommendation.suggestedLimit) }))}
                      className="shrink-0 min-h-11 px-3 text-xs font-semibold rounded-lg bg-primary-solid text-primary-foreground hover:opacity-90 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      Usar
                    </button>
                  </div>
                )}

                <div>
                  <label htmlFor="new-budget-limit" className="block text-xs font-medium text-muted-foreground mb-1">Límite mensual</label>
                  <input
                    id="new-budget-limit"
                    type="text" inputMode="numeric"
                    value={formatNumberForInput(formData.monthlyLimit)}
                    onChange={e => setFormData(f => ({ ...f, monthlyLimit: unformatNumber(e.target.value) }))}
                    placeholder="Límite mensual" className="input-base font-mono tabular-nums"
                    aria-invalid={Boolean(formErrors.monthlyLimit)}
                    aria-describedby={formErrors.monthlyLimit ? 'new-budget-limit-error' : undefined}
                  />
                  {formErrors.monthlyLimit && <p id="new-budget-limit-error" role="alert" className="mt-1 text-xs text-destructive">{formErrors.monthlyLimit}</p>}
                </div>
                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={isSubmittingBudget}
                    className="btn-submit flex-1 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isSubmittingBudget ? UI_TEXT.states.saving : UI_TEXT.actions.create}
                  </button>
                  <button
                    type="button"
                    onClick={handleCancelBudgetForm}
                    disabled={isSubmittingBudget}
                    className="btn-cancel flex-1 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {UI_TEXT.actions.cancel}
                  </button>
                </div>
              </div>
            </form>
          )}

          {budgetStatuses.length > 0 ? (
            <div className="space-y-3">
              {budgetStatuses.map(({ budget, spent, remaining, percentage, status }) => (
                <div key={budget.id} className="card p-3.5 sm:p-4">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {getStatusIcon(status)}
                      <span className="text-sm font-semibold text-foreground truncate">{budget.category}</span>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        aria-label={`${budget.isActive ? 'Desactivar' : 'Activar'} presupuesto de ${budget.category}`}
                        onClick={() => updateBudget(budget.id!, { isActive: !budget.isActive })}
                        className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-primary/10 hover:text-primary-on-surface transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      >
                        {budget.isActive
                          ? <ToggleRight size={20} className="text-primary-on-surface" aria-hidden="true" />
                          : <ToggleLeft size={20} aria-hidden="true" />}
                      </button>
                      <button
                        type="button"
                        aria-label={`Eliminar presupuesto de ${budget.category}`}
                        onClick={() => handleDelete(budget.id!, budget.category)}
                        className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-destructive-muted hover:text-destructive transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      >
                        <Trash2 size={16} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                  <div className="flex justify-between gap-2 text-xs text-muted-foreground mb-1.5 font-mono tabular-nums">
                    <span>{displayAmount(spent)} gastado</span>
                    <span>{displayAmount(remaining)} disponible</span>
                  </div>
                  <div className="w-full bg-muted rounded-full h-2 overflow-hidden">
                    <div
                      className={`h-2 rounded-full transition-[width] duration-500 ${status === 'exceeded' ? 'bg-destructive' : status === 'warning' ? 'bg-warning' : 'bg-success'}`}
                      style={{ width: `${Math.min(100, percentage)}%` }}
                    />
                  </div>
                  <div className="flex justify-between gap-2 mt-1.5 font-mono tabular-nums">
                    <span className={`text-xs font-semibold ${status === 'exceeded' ? 'text-destructive' : status === 'warning' ? 'text-warning' : 'text-success'}`}>{percentage}%</span>
                    <span className="text-xs text-muted-foreground">Límite: {displayAmount(budget.monthlyLimit)}</span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            !showForm && (
              <div className="card text-center py-8 text-muted-foreground">
                <PieChart size={40} className="mx-auto mb-3 opacity-30" aria-hidden="true" />
                <p className="text-sm text-foreground font-medium">No hay presupuestos configurados</p>
                <p className="text-xs mt-1">Define límites de gasto por categoría</p>
              </div>
            )
          )}
        </>
      )}

      {onOpenFinancialPlan && (
        <div className="card flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10">
              <Sparkles size={18} className="text-primary-on-surface" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-foreground">{sectionTitle('financial-plan')}</h3>
              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                Score, acciones y proyección de ahorro viven en una vista propia.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenFinancialPlan}
            className="min-h-11 inline-flex items-center justify-center rounded-lg border border-border-accent bg-primary/10 px-4 py-2 text-sm font-medium text-primary-on-surface transition-colors hover:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            Abrir plan
          </button>
        </div>
      )}

      <ConfirmDialog
        isOpen={!!budgetToDelete}
        title="Eliminar presupuesto"
        message={budgetToDelete && (
          <>
            ¿Eliminar el presupuesto de{' '}
            <span className="font-semibold text-foreground">{budgetToDelete.category}</span>?
          </>
        )}
        confirmLabel={UI_TEXT.actions.delete}
        onConfirm={confirmDeleteBudget}
        onClose={() => setBudgetToDelete(null)}
      />
    </div>
  );
};
