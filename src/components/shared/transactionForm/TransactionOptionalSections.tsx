import type React from 'react';
import { ChevronDown, CreditCard, Repeat } from 'lucide-react';
import type { Account, NewTransaction, RecurringPayment } from '@/types/finance';
import { formatCurrency } from '@/utils/formatters';
import { INSTALLMENT_OPTIONS } from '@/utils/interestCalculator';
import type { InstallmentPreview } from './useTransactionFormState';

export function TransactionDetailsSection({
  isDetailsOpen,
  onToggle,
  detailsDateLabel,
  newTransaction,
  setNewTransaction,
  beneficiaries,
}: {
  isDetailsOpen: boolean;
  onToggle: () => void;
  detailsDateLabel: string;
  newTransaction: NewTransaction;
  setNewTransaction: React.Dispatch<React.SetStateAction<NewTransaction>>;
  beneficiaries: string[];
}) {
  return (
    <>
      <div className="mt-4">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={isDetailsOpen}
          aria-controls="tx-form-additional-details"
          className="flex w-full items-center justify-between rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 text-sm font-medium text-gray-700 transition-colors hover:border-gray-300 hover:bg-gray-100 dark:border-gray-700 dark:bg-gray-800/60 dark:text-gray-200 dark:hover:border-gray-600 dark:hover:bg-gray-800"
        >
          <span className="flex items-center gap-2">
            <span>Más detalles</span>
            <span className="text-xs font-normal text-muted-foreground">{detailsDateLabel}</span>
          </span>
          <ChevronDown
            size={18}
            aria-hidden="true"
            className={`transition-transform ${isDetailsOpen ? 'rotate-180' : ''}`}
          />
        </button>
      </div>

      {isDetailsOpen && (
        <div id="tx-form-additional-details" className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="tx-form-date" className="label-base">Fecha</label>
            <input
              id="tx-form-date"
              type="date"
              value={newTransaction.date}
              onChange={e => setNewTransaction({ ...newTransaction, date: e.target.value })}
              className="input-base"
            />
          </div>

          <div>
            <label htmlFor="tx-form-beneficiary" className="label-base">Persona / Beneficiario</label>
            <select
              id="tx-form-beneficiary"
              value={newTransaction.beneficiary || ''}
              onChange={e => setNewTransaction({ ...newTransaction, beneficiary: e.target.value })}
              className="input-base"
            >
              <option value="">Sin persona</option>
              {beneficiaries.map(beneficiary => (
                <option key={beneficiary} value={beneficiary}>{beneficiary}</option>
              ))}
            </select>
          </div>
        </div>
      )}
    </>
  );
}

export function TransactionInstallmentsSection({
  isInstallmentOpen,
  onToggle,
  newTransaction,
  setNewTransaction,
  installmentPreview,
  selectedAccountRate,
}: {
  isInstallmentOpen: boolean;
  onToggle: () => void;
  newTransaction: NewTransaction;
  setNewTransaction: React.Dispatch<React.SetStateAction<NewTransaction>>;
  installmentPreview: InstallmentPreview | null;
  selectedAccountRate?: number;
}) {
  return (
    <div className="mt-4 rounded-lg border border-gray-200 bg-gray-50 dark:border-gray-700 dark:bg-gray-800/60">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={isInstallmentOpen}
        aria-controls="tx-form-installment-details"
        className="flex w-full items-center justify-between px-4 py-3 text-sm font-medium text-gray-700 dark:text-gray-200"
      >
        <span className="flex items-center gap-2">
          <CreditCard size={18} aria-hidden="true" className="text-blue-600 dark:text-blue-400" />
          <span>Configuración de cuotas</span>
        </span>
        <span className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
          <span>
            {newTransaction.installments === 1 ? '1 cuota' : `${newTransaction.installments} cuotas`}
          </span>
          <ChevronDown
            size={18}
            aria-hidden="true"
            className={`transition-transform ${isInstallmentOpen ? 'rotate-180' : ''}`}
          />
        </span>
      </button>

      {isInstallmentOpen && (
        <div id="tx-form-installment-details" className="border-t border-gray-200 px-4 pb-4 pt-3 dark:border-gray-700">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="tx-form-installments" className="label-base">Número de cuotas</label>
              <select
                id="tx-form-installments"
                value={newTransaction.installments}
                onChange={e => {
                  const installments = parseInt(e.target.value);
                  setNewTransaction({
                    ...newTransaction,
                    installments,
                    hasInterest: installments === 1 ? false : newTransaction.hasInterest,
                  });
                }}
                className="input-base"
              >
                {INSTALLMENT_OPTIONS.map(opt => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </div>

            <div>
              <span className="label-base" id="tx-form-purchase-type-label">Tipo de compra</span>
              <div
                className="flex items-center gap-4 min-h-[42px]"
                role="group"
                aria-labelledby="tx-form-purchase-type-label"
              >
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newTransaction.hasInterest}
                    onChange={e => setNewTransaction({ ...newTransaction, hasInterest: e.target.checked })}
                    disabled={newTransaction.installments === 1}
                    className="h-5 w-5 rounded border-gray-300 text-blue-600 focus:ring-blue-500 dark:border-gray-600 dark:bg-gray-700 disabled:opacity-50 disabled:cursor-not-allowed"
                  />
                  <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
                    Con intereses
                  </span>
                </label>
              </div>
            </div>
          </div>

          {installmentPreview?.missingRate ? (
            <div className="mt-3 p-3 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg">
              <p className="text-xs text-amber-800 dark:text-amber-200">
                <strong>Configura la tasa E.A. de la tarjeta</strong> para estimar los intereses de esta compra a cuotas.
              </p>
            </div>
          ) : installmentPreview ? (
            <div className="mt-3 p-3 bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg">
              <p className="text-sm font-semibold text-blue-900 dark:text-blue-100">
                {formatCurrency(installmentPreview.monthlyInstallmentAmount)}/mes durante {installmentPreview.installments} meses
              </p>
              <p className="text-xs text-blue-800 dark:text-blue-200 mt-1">
                {installmentPreview.wantsInterest ? (
                  <>Interés total {formatCurrency(installmentPreview.totalInterestAmount)} · Total {formatCurrency(installmentPreview.totalAmount)} · E.A. {selectedAccountRate}%</>
                ) : (
                  <>Sin intereses · Total {formatCurrency(installmentPreview.totalAmount)}</>
                )}
              </p>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

export function TransactionRecurringSection({
  newTransaction,
  setNewTransaction,
  recurringPayments,
  selectableAccounts,
}: {
  newTransaction: NewTransaction;
  setNewTransaction: React.Dispatch<React.SetStateAction<NewTransaction>>;
  recurringPayments: RecurringPayment[];
  selectableAccounts: Account[];
}) {
  const handleRecurringSelect = (value: string) => {
    const paymentId = value || undefined;
    const payment = recurringPayments.find(p => p.id === paymentId);
    const paymentAccount = payment?.accountId
      ? selectableAccounts.find(acc => acc.id === payment.accountId)
      : undefined;
    setNewTransaction({
      ...newTransaction,
      recurringPaymentId: paymentId,
      ...(payment && {
        category: payment.category,
        description: payment.name,
        amount: payment.amount.toString(),
        currency: 'COP',
        exchangeRate: '',
        ...(paymentAccount?.id && {
          accountId: paymentAccount.id,
          ...(paymentAccount.type !== 'credit' && {
            installments: 1,
            hasInterest: false,
          }),
        }),
      }),
    });
  };

  return (
    <div
      className={`mt-4 rounded-lg border p-3 transition-colors ${newTransaction.recurringPaymentId
        ? 'bg-purple-50 dark:bg-purple-900/20 border-purple-300 dark:border-purple-700'
        : 'bg-gray-50 dark:bg-gray-800/50 border-gray-200 dark:border-gray-700'}`}
    >
      <label htmlFor="tx-form-recurring" className="label-base flex items-center gap-2 mb-2">
        <Repeat size={18} className={newTransaction.recurringPaymentId ? 'text-purple-600' : 'text-gray-400'} />
        <span className={newTransaction.recurringPaymentId ? 'text-purple-700 dark:text-purple-300' : ''}>
          ¿Es un pago periódico?
        </span>
      </label>
      <select
        id="tx-form-recurring"
        value={newTransaction.recurringPaymentId || ''}
        onChange={e => handleRecurringSelect(e.target.value)}
        className="input-base"
      >
        <option value="">No, es un gasto normal</option>
        <optgroup label="Mis pagos periódicos">
          {recurringPayments.filter(p => p.isActive).map(payment => (
            <option key={payment.id} value={payment.id}>
              🔄 {payment.name} ({formatCurrency(payment.amount)}/mes)
            </option>
          ))}
        </optgroup>
      </select>
      {newTransaction.recurringPaymentId && (
        <div className="mt-2 flex items-center gap-2 text-sm text-purple-600 dark:text-purple-400">
          <span className="inline-block h-2 w-2 rounded-full bg-purple-500" />
          Se marcará como pagado para este mes
        </div>
      )}
    </div>
  );
}
