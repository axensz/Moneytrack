'use client';

import React, { useRef, useState } from 'react';
import { HandCoins, Users, CheckCircle2, ArrowDownLeft, ArrowUpRight, Ban, Trash2, WalletCards } from 'lucide-react';
import { useDebtsDomain, useAccountDomain, useTransactionDomain } from '../../../hooks/useFinanceSelectors';
import { useUIPreferences } from '../../../contexts/UIPreferencesContext';
import { formatCurrency, parseCurrency, parseDateFromInput } from '../../../utils/formatters';
import { compareDebtsByNextPayment } from '../../../utils/debtPaymentSchedule';
import { debtCycleKey } from '../../../utils/debtRecurringCycle';
import { showToast } from '../../../utils/toastHelpers';
import { ConfirmDialog } from '../../modals/ConfirmDialog';
import { ACTION_ICONS, sectionTitle, UI_TEXT } from '../../../config/ui';
import type { Debt } from '../../../types/finance';
import { DebtCard } from './components/DebtCard';
import { LinkDebtPaymentModal } from './components/LinkDebtPaymentModal';
import { DebtAccountDialog } from './components/DebtAccountDialog';
import { NewDebtForm, type DebtFormErrors } from './components/NewDebtForm';
import { FORGIVEN_LABELS } from './constants';
import { createInitialDebtFormData, getDebtFormFinancials } from './utils/debtForm';
import { DebtFinancialDetails } from './components/DebtFinancialDetails';
import {
  buildPaymentScheduleUpdates,
  createEmptyPaymentScheduleForm,
  createPaymentScheduleFormFromDebt,
  type PaymentScheduleFormState,
} from './utils/paymentScheduleForm';

const NewIcon = ACTION_ICONS.new;

/**
 * Vista de préstamos y deudas
 * Permite trackear dinero prestado y recibido con pagos parciales
 */
export const DebtsView: React.FC = () => {
  const {
    debts,
    addDebt,
    updateDebt,
    deleteDebt,
    reassignDebtAccount,
    registerDebtPayment,
    linkDebtPayment,
    payDebtCycle,
    modifyDebtBalance,
    forgiveDebt,
    debtStats,
  } = useDebtsDomain();
  const { accounts } = useAccountDomain();
  const { balanceTransactions } = useTransactionDomain();
  const { hideBalances } = useUIPreferences();

  const [showForm, setShowForm] = useState(false);
  const [debtToDelete, setDebtToDelete] = useState<Debt | null>(null);
  const [debtToReassign, setDebtToReassign] = useState<Debt | null>(null);
  const [debtToPay, setDebtToPay] = useState<Debt | null>(null);
  const [showPaymentScheduleForm, setShowPaymentScheduleForm] = useState<string | null>(null);
  const [paymentScheduleForm, setPaymentScheduleForm] = useState<PaymentScheduleFormState>(createEmptyPaymentScheduleForm());
  const [showSettled, setShowSettled] = useState(false);
  const [showForgive, setShowForgive] = useState<string | null>(null);
  const [isSubmittingDebt, setIsSubmittingDebt] = useState(false);
  const submittingDebtRef = useRef(false);

  // Balance modifier state
  const [showBalanceModifier, setShowBalanceModifier] = useState<string | null>(null);
  const [modifierAmount, setModifierAmount] = useState('');
  const [modifierOperation, setModifierOperation] = useState<'add' | 'subtract'>('add');

  // Form state
  const [formData, setFormData] = useState(createInitialDebtFormData);
  const [newDebtPaymentSchedule, setNewDebtPaymentSchedule] = useState<PaymentScheduleFormState>(createEmptyPaymentScheduleForm());
  const [newDebtFormErrors, setNewDebtFormErrors] = useState<DebtFormErrors>({});

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submittingDebtRef.current) return;

    setNewDebtFormErrors({});
    const amount = parseCurrency(formData.originalAmount);
    if (!formData.personName.trim()) {
      const message = 'Ingresa el nombre de la persona';
      setNewDebtFormErrors({ personName: message });
      showToast.error(message);
      return;
    }
    if (isNaN(amount) || amount <= 0) {
      const message = 'El monto debe ser mayor a 0';
      setNewDebtFormErrors({ originalAmount: message });
      showToast.error(message);
      return;
    }

    let financials;
    try {
      financials = getDebtFormFinancials(formData, accounts, balanceTransactions);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Revisa el interés del préstamo';
      setNewDebtFormErrors({ interest: message });
      showToast.error(message);
      return;
    }

    const paymentSchedule = buildPaymentScheduleUpdates(newDebtPaymentSchedule);
    if (paymentSchedule.error || !paymentSchedule.updates) {
      const message = paymentSchedule.error || 'Revisa la próxima fecha de pago';
      setNewDebtFormErrors({ paymentSchedule: message });
      showToast.error(message);
      return;
    }

    submittingDebtRef.current = true;
    setIsSubmittingDebt(true);
    try {
      await addDebt({
      personName: formData.personName.trim(),
      type: formData.type,
      ...financials,
      description: formData.description.trim() || undefined,
      isSettled: false,
      lentDate: formData.lentDate ? parseDateFromInput(formData.lentDate) : undefined,
      dueDate: formData.dueDate ? parseDateFromInput(formData.dueDate) : undefined,
      ...paymentSchedule.updates,
    }, formData.existingTransactionId || undefined);

    showToast.success(formData.type === 'lent' ? 'Préstamo registrado' : 'Deuda registrada');
    setFormData(createInitialDebtFormData());
    setNewDebtPaymentSchedule(createEmptyPaymentScheduleForm());
    setNewDebtFormErrors({});
    setShowForm(false);
    } catch (error) {
      showToast.error(error instanceof Error ? error.message : 'No se pudo guardar el préstamo');
    } finally {
      submittingDebtRef.current = false;
      setIsSubmittingDebt(false);
    }
  };

  const handleCancelNewDebt = () => {
    if (isSubmittingDebt) return;
    setFormData(createInitialDebtFormData());
    setNewDebtPaymentSchedule(createEmptyPaymentScheduleForm());
    setNewDebtFormErrors({});
    setShowForm(false);
  };

  const handleToggleNewDebtForm = () => {
    if (showForm) {
      handleCancelNewDebt();
    } else {
      setNewDebtFormErrors({});
      setShowForm(true);
    }
  };

  const handleModifyBalance = async (debtId: string, operation: 'add' | 'subtract') => {
    const amount = parseCurrency(modifierAmount);
    if (isNaN(amount) || amount <= 0) {
      showToast.error('El monto debe ser mayor a 0');
      return;
    }

    try {
      await modifyDebtBalance(debtId, amount, operation);
      showToast.success(operation === 'add' ? 'Saldo agregado' : 'Saldo restado');
      setModifierAmount('');
      setShowBalanceModifier(null);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Error al modificar el saldo';
      showToast.error(errorMessage);
    }
  };

  const handleForgive = async (debtId: string, reason: NonNullable<Debt['forgivenReason']>) => {
    try {
      await forgiveDebt(debtId, reason);
      showToast.success('Deuda condonada');
      setShowForgive(null);
    } catch (error) {
      showToast.error(error instanceof Error ? error.message : 'No se pudo condonar la deuda');
    }
  };

  const handleOpenPaymentSchedule = (debt: Debt) => {
    if (showPaymentScheduleForm === debt.id) {
      setShowPaymentScheduleForm(null);
      return;
    }

    setPaymentScheduleForm(createPaymentScheduleFormFromDebt(debt));
    setShowPaymentScheduleForm(debt.id!);
    setDebtToPay(null);
    setShowBalanceModifier(null);
    setShowForgive(null);
  };

  const handleSavePaymentSchedule = async (debtId: string) => {
    const paymentSchedule = buildPaymentScheduleUpdates(paymentScheduleForm);
    if (paymentSchedule.error || !paymentSchedule.updates) {
      showToast.error(paymentSchedule.error || 'Revisa la próxima fecha de pago');
      return;
    }

    try {
      await updateDebt(debtId, paymentSchedule.updates);
      showToast.success('Próximo pago actualizado');
      setShowPaymentScheduleForm(null);
    } catch (error) {
      showToast.error(error instanceof Error ? error.message : 'No se pudo actualizar el próximo pago');
    }
  };

  const handleDelete = (debt: Debt) => {
    setDebtToDelete(debt);
  };

  const handleReassignAccount = async (nextAccountId?: string) => {
    if (!debtToReassign?.id) return;
    try {
      await reassignDebtAccount(debtToReassign.id, nextAccountId);
      showToast.success('Cuenta asociada actualizada');
      setDebtToReassign(null);
    } catch (error) {
      showToast.error(error instanceof Error ? error.message : 'No se pudo cambiar la cuenta asociada');
    }
  };

  const confirmDelete = async () => {
    if (!debtToDelete) return;
    try {
      await deleteDebt(debtToDelete.id!);
      showToast.success('Eliminado');
      setDebtToDelete(null);
    } catch (error) {
      showToast.error(error instanceof Error ? error.message : 'No se pudo eliminar el préstamo');
    }
  };

  const activeDebts = debts.filter(d => !d.isSettled);
  const settledDebts = debts.filter(d => d.isSettled);
  const sortDebtsByNextPayment = (items: Debt[]) =>
    [...items].sort((a, b) => compareDebtsByNextPayment(a, b) || a.personName.localeCompare(b.personName));
  const lentDebts = sortDebtsByNextPayment(activeDebts.filter(d => d.type === 'lent'));
  const borrowedDebts = sortDebtsByNextPayment(activeDebts.filter(d => d.type === 'borrowed'));

  const displayAmount = (amount: number) => hideBalances ? '••••••' : formatCurrency(amount);


  return (
    <div className="space-y-6 pb-16 lg:pb-0 animate-in fade-in slide-in-from-bottom-2 duration-500">
      {/* Header con descripción */}
      <div className="card">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
          <div>
            <h2 id="view-heading-debts" tabIndex={-1} className="text-xl font-bold text-foreground">
              {sectionTitle('debts')}
            </h2>
            <p className="text-sm text-muted-foreground mt-0.5">
              Controla el dinero que prestas y debes
            </p>
          </div>
          <button
            type="button"
            onClick={handleToggleNewDebtForm}
            className="btn-primary w-full sm:w-auto text-sm"
            aria-label="Nuevo préstamo"
          >
            <NewIcon size={18} aria-hidden="true" />
            <span>{UI_TEXT.actions.new} préstamo</span>
          </button>
        </div>

        {/* Stats - tira plana sin tarjetas anidadas (color = estado, no decoración) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
          <div className="rounded-xl bg-muted/50 p-3 flex flex-col justify-between">
            <div className="flex items-center gap-1.5 mb-1.5">
              <ArrowUpRight className="text-muted-foreground shrink-0" size={16} aria-hidden="true" />
              <span className="text-xs font-medium text-muted-foreground">Me deben</span>
            </div>
            <div>
              <p className="text-base sm:text-xl font-bold font-mono tabular-nums text-foreground break-words">{displayAmount(debtStats.totalLent)}</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {debtStats.activeLentCount} activo{debtStats.activeLentCount !== 1 ? 's' : ''}
              </p>
            </div>
          </div>

          <div className="rounded-xl bg-muted/50 p-3 flex flex-col justify-between">
            <div className="flex items-center gap-1.5 mb-1.5">
              <ArrowDownLeft className="text-muted-foreground shrink-0" size={16} aria-hidden="true" />
              <span className="text-xs font-medium text-muted-foreground">Debo</span>
            </div>
            <div>
              <p className="text-base sm:text-xl font-bold font-mono tabular-nums text-foreground break-words">{displayAmount(debtStats.totalBorrowed)}</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {debtStats.activeBorrowedCount} activo{debtStats.activeBorrowedCount !== 1 ? 's' : ''}
              </p>
            </div>
          </div>

          <div className="rounded-xl bg-muted/50 p-3 flex flex-col justify-between">
            <div className="flex items-center gap-1.5 mb-1.5">
              <CheckCircle2 className="text-muted-foreground shrink-0" size={16} aria-hidden="true" />
              <span className="text-xs font-medium text-muted-foreground">Saldados</span>
            </div>
            <p className="text-base sm:text-xl font-bold font-mono tabular-nums text-foreground">{debtStats.settledCount}</p>
          </div>

          <div className="rounded-xl bg-muted/50 p-3 flex flex-col justify-between">
            <div className="flex items-center gap-1.5 mb-1.5">
              <Users className="text-muted-foreground shrink-0" size={16} aria-hidden="true" />
              <span className="text-xs font-medium text-muted-foreground">Balance neto</span>
            </div>
            {/* Único color por estado real: positivo = a tu favor, negativo = en contra */}
            <p className={`text-base sm:text-xl font-bold font-mono tabular-nums break-words ${debtStats.totalLent - debtStats.totalBorrowed >= 0 ? 'text-success' : 'text-destructive'}`}>
              {displayAmount(debtStats.totalLent - debtStats.totalBorrowed)}
            </p>
          </div>
        </div>
      </div>

      {/* Main Card */}
      <div className="card">
        <h3 className="text-base font-semibold text-foreground mb-4">
          Gestionar préstamos
        </h3>

        {/* Form */}
        {showForm && (
          <NewDebtForm
            accounts={accounts}
            transactions={balanceTransactions}
            errors={newDebtFormErrors}
            formData={formData}
            isSubmitting={isSubmittingDebt}
            paymentSchedule={newDebtPaymentSchedule}
            onCancel={handleCancelNewDebt}
            onSubmit={handleSubmit}
            setFormData={setFormData}
            setPaymentSchedule={setNewDebtPaymentSchedule}
          />
        )}

        {/* Active Debts - Lent */}
        {lentDebts.length > 0 && (
          <div className="mb-4">
            <h4 className="text-sm font-semibold text-foreground mb-2 flex items-center gap-1.5">
              <ArrowUpRight size={14} className="text-muted-foreground" aria-hidden="true" />
              Me deben ({lentDebts.length})
            </h4>
            <div className="space-y-2">
              {lentDebts.map(debt => (
                <DebtCard
                  key={debt.id}
                  debt={debt}
                  account={accounts.find(account => account.id === debt.accountId)}
                  formatCurrency={displayAmount}
                  onOpenPayment={setDebtToPay}
                  onDelete={handleDelete}
                  onChangeAccount={setDebtToReassign}
                  showBalanceModifier={showBalanceModifier}
                  setShowBalanceModifier={setShowBalanceModifier}
                  modifierAmount={modifierAmount}
                  setModifierAmount={setModifierAmount}
                  modifierOperation={modifierOperation}
                  setModifierOperation={setModifierOperation}
                  onModifyBalance={handleModifyBalance}
                  onForgive={handleForgive}
                  showForgive={showForgive}
                  setShowForgive={setShowForgive}
                  showPaymentScheduleForm={showPaymentScheduleForm}
                  paymentScheduleForm={paymentScheduleForm}
                  setPaymentScheduleForm={setPaymentScheduleForm}
                  onOpenPaymentSchedule={handleOpenPaymentSchedule}
                  onSavePaymentSchedule={handleSavePaymentSchedule}
                  setShowPaymentScheduleForm={setShowPaymentScheduleForm}
                />
              ))}
            </div>
          </div>
        )}

        {/* Active Debts - Borrowed */}
        {borrowedDebts.length > 0 && (
          <div className="mb-4">
            <h4 className="text-sm font-semibold text-foreground mb-2 flex items-center gap-1.5">
              <ArrowDownLeft size={14} className="text-muted-foreground" aria-hidden="true" />
              Debo ({borrowedDebts.length})
            </h4>
            <div className="space-y-2">
              {borrowedDebts.map(debt => (
                <DebtCard
                  key={debt.id}
                  debt={debt}
                  account={accounts.find(account => account.id === debt.accountId)}
                  formatCurrency={displayAmount}
                  onOpenPayment={setDebtToPay}
                  onDelete={handleDelete}
                  onChangeAccount={setDebtToReassign}
                  showBalanceModifier={showBalanceModifier}
                  setShowBalanceModifier={setShowBalanceModifier}
                  modifierAmount={modifierAmount}
                  setModifierAmount={setModifierAmount}
                  modifierOperation={modifierOperation}
                  setModifierOperation={setModifierOperation}
                  onModifyBalance={handleModifyBalance}
                  onForgive={handleForgive}
                  showForgive={showForgive}
                  setShowForgive={setShowForgive}
                  showPaymentScheduleForm={showPaymentScheduleForm}
                  paymentScheduleForm={paymentScheduleForm}
                  setPaymentScheduleForm={setPaymentScheduleForm}
                  onOpenPaymentSchedule={handleOpenPaymentSchedule}
                  onSavePaymentSchedule={handleSavePaymentSchedule}
                  setShowPaymentScheduleForm={setShowPaymentScheduleForm}
                />
              ))}
            </div>
          </div>
        )}

        {/* Empty state */}
        {activeDebts.length === 0 && !showForm && (
          <div className="text-center py-8 text-muted-foreground">
            <HandCoins size={40} className="mx-auto mb-3 opacity-30" aria-hidden="true" />
            <p className="text-sm font-medium text-foreground">No hay préstamos activos</p>
            <p className="text-xs mt-1">Registra un préstamo para empezar a rastrear</p>
          </div>
        )}

        {/* Settled toggle */}
        {settledDebts.length > 0 && (
          <div className="mt-4">
            <button
              type="button"
              onClick={() => setShowSettled(!showSettled)}
              className="min-h-11 rounded-lg px-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              aria-expanded={showSettled}
            >
              {showSettled ? 'Ocultar' : 'Mostrar'} saldados ({settledDebts.length})
            </button>
            {showSettled && (
              <div className="mt-2 space-y-2">
                {settledDebts.map(debt => (
                  <div key={debt.id} className="flex items-center justify-between p-3 bg-muted/50 rounded-lg">
                    <div className="min-w-0">
                      <span className="text-sm font-medium text-foreground line-through">
                        {debt.personName}
                      </span>
                      <span className="text-xs font-mono tabular-nums text-muted-foreground ml-2">{displayAmount(debt.originalAmount)}</span>
                      {debt.forgivenReason && (
                        <span className="text-xs text-warning ml-2">
                          Condonada · {FORGIVEN_LABELS[debt.forgivenReason]}
                        </span>
                      )}
                      <p className="mt-1 text-xs text-muted-foreground">{debt.type === 'lent' ? 'Yo presté' : 'Me prestaron'}</p>
                      <DebtFinancialDetails debt={debt} account={accounts.find(account => account.id === debt.accountId)} formatAmount={displayAmount} />
                    </div>
                    <div className="flex items-center gap-1">
                      {debt.forgivenReason ? (
                        <Ban size={16} className="text-warning" aria-hidden="true" />
                      ) : (
                        <CheckCircle2 size={16} className="text-success" aria-hidden="true" />
                      )}
                      <button
                        type="button"
                        onClick={() => setDebtToReassign(debt)}
                        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-primary-on-surface hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                        aria-label={`Cambiar cuenta del ${debt.type === 'lent' ? 'préstamo' : 'deuda'} saldado de ${debt.personName}`}
                        title="Cambiar cuenta"
                      >
                        <WalletCards size={16} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(debt)}
                        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-destructive hover:bg-destructive-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                        aria-label={`Eliminar ${debt.type === 'lent' ? 'préstamo' : 'deuda'} saldado de ${debt.personName}`}
                        title="Eliminar"
                      >
                        <Trash2 size={16} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Modal de pago: registrar nuevo o enlazar una transacción existente.
          Si la deuda es periódica, opera en modo cuota (payDebtCycle del ciclo actual). */}
      <LinkDebtPaymentModal
        isOpen={!!debtToPay}
        debt={debtToPay}
        transactions={balanceTransactions}
        accounts={accounts}
        formatCurrency={formatCurrency}
        onClose={() => setDebtToPay(null)}
        onRegister={registerDebtPayment}
        onLinkExisting={linkDebtPayment}
        recurringCycle={debtToPay?.isRecurringPayment ? debtCycleKey(debtToPay) : null}
        recurringPaymentAmount={debtToPay?.recurringPaymentAmount}
        onPayCycle={payDebtCycle}
      />

      {/* Modal confirmación eliminar */}
      <DebtAccountDialog
        isOpen={!!debtToReassign}
        debt={debtToReassign}
        accounts={accounts}
        onClose={() => setDebtToReassign(null)}
        onSubmit={handleReassignAccount}
      />

      <ConfirmDialog
        isOpen={!!debtToDelete}
        title={`Eliminar ${debtToDelete?.type === 'lent' ? 'préstamo' : 'deuda'}`}
        message={debtToDelete && (
          <>
            ¿Estás seguro de eliminar{' '}
            <span className="font-semibold text-foreground">
              {debtToDelete.type === 'lent' ? 'el préstamo a' : 'la deuda con'}{' '}
              {debtToDelete.personName}
            </span>
            ? Se eliminarán también sus transacciones vinculadas y se revertirán los
            saldos afectados. Esta acción no se puede deshacer.
          </>
        )}
        confirmLabel={UI_TEXT.actions.delete}
        onConfirm={confirmDelete}
        onClose={() => setDebtToDelete(null)}
      />
    </div>
  );
};
