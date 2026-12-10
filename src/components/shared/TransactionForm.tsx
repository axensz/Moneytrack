import React, { memo } from 'react';
import { AlertTriangle, Zap } from 'lucide-react';
import { BaseModal } from '@/components/modals/BaseModal';
import { UI_TEXT } from '@/config/ui';
import type { NewTransaction } from '@/types/finance';
import type { DuplicateMatch } from '@/utils/duplicateDetector';
import { formatCurrency, formatDate, formatNumberForInput, unformatNumber } from '@/utils/formatters';
import {
  TransactionDetailsSection,
  TransactionInstallmentsSection,
  TransactionRecurringSection,
} from './transactionForm/TransactionOptionalSections';
import {
  TransactionAccountField,
  TransactionTargetField,
  TransactionTypeSelector,
} from './transactionForm/TransactionTypeAndTargetFields';
import { useTransactionFormState } from './transactionForm/useTransactionFormState';

interface TransactionFormProps {
  isOpen?: boolean;
  newTransaction: NewTransaction;
  setNewTransaction: React.Dispatch<React.SetStateAction<NewTransaction>>;
  onSubmit: () => void;
  onSubmitAndContinue?: () => void;
  onCancel: () => void;
  batchCount?: number;
}

const OFFICIAL_TRM_URL = 'https://www.datos.gov.co/resource/32sa-8pi3.json?$limit=1&$order=vigenciadesde%20DESC';

function AmountAndTrmFields({
  newTransaction,
  setNewTransaction,
  isCreditCard,
  supportsForeignCurrency,
  selectedCurrency,
  creditUsed,
  isFetchingTrm,
  officialTrmError,
  trmStatusText,
  onCurrencyChange,
  onExchangeRateChange,
  onUseOfficialTrm,
}: {
  newTransaction: NewTransaction;
  setNewTransaction: React.Dispatch<React.SetStateAction<NewTransaction>>;
  isCreditCard: boolean;
  supportsForeignCurrency: boolean;
  selectedCurrency: 'COP' | 'USD';
  creditUsed: number;
  isFetchingTrm: boolean;
  officialTrmError: string;
  trmStatusText: string;
  onCurrencyChange: (currency: 'COP' | 'USD') => void;
  onExchangeRateChange: (value: string) => void;
  onUseOfficialTrm: () => void;
}) {
  return (
    <>
      <div className="order-2 lg:col-span-3">
        <label htmlFor="tx-form-amount" className="label-base">Monto</label>
        <input
          id="tx-form-amount"
          type="text"
          inputMode="decimal"
          value={formatNumberForInput(newTransaction.amount)}
          onChange={e => setNewTransaction({ ...newTransaction, amount: unformatNumber(e.target.value) })}
          placeholder={selectedCurrency === 'USD' ? '0,00' : '0'}
          className="input-base font-mono tabular-nums"
        />
        {supportsForeignCurrency && (
          <div className="mt-2 flex gap-1 rounded-lg border border-border bg-muted p-1">
            {(['COP', 'USD'] as const).map(currency => (
              <button
                key={currency}
                type="button"
                onClick={() => onCurrencyChange(currency)}
                className={`flex-1 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${selectedCurrency === currency
                  ? 'bg-card text-primary-on-surface shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'}`}
                aria-pressed={selectedCurrency === currency}
              >
                {currency}
              </button>
            ))}
          </div>
        )}
        {isCreditCard && newTransaction.type === 'income' && creditUsed > 0 && (
          <p className="text-xs text-warning mt-1">
            Deuda pendiente: {formatCurrency(creditUsed)}
          </p>
        )}
      </div>

      {supportsForeignCurrency && selectedCurrency === 'USD' && (
        <div className="order-5 md:col-span-2 lg:col-span-12">
          <label htmlFor="tx-form-exchange-rate" className="label-base">TRM (Tasa Representativa del Mercado)</label>
          <div className="flex gap-2">
            <input
              id="tx-form-exchange-rate"
              type="text"
              inputMode="decimal"
              value={formatNumberForInput(newTransaction.exchangeRate || '')}
              onChange={e => onExchangeRateChange(e.target.value)}
              placeholder="4.000"
              className="input-base"
            />
            <button
              type="button"
              onClick={onUseOfficialTrm}
              disabled={isFetchingTrm}
              aria-busy={isFetchingTrm}
              className="shrink-0 min-w-[96px] px-3 py-2 rounded-lg text-xs font-semibold bg-primary-solid text-primary-foreground hover:opacity-90 disabled:opacity-60 disabled:cursor-not-allowed transition-opacity whitespace-nowrap"
            >
              {isFetchingTrm ? '...' : 'Usar oficial'}
            </button>
          </div>
          <p
            className={`text-xs mt-1 ${officialTrmError ? 'text-warning' : 'text-muted-foreground'}`}
            aria-live="polite"
          >
            {trmStatusText}
          </p>
        </div>
      )}
    </>
  );
}

function DuplicateWarningBanner({
  pendingDuplicates,
  onConfirm,
  onCancel,
}: {
  pendingDuplicates: DuplicateMatch[];
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="mt-4 p-4 bg-warning-muted border border-warning/40 rounded-xl">
      <div className="flex items-start gap-3">
        <AlertTriangle size={20} className="text-warning flex-shrink-0 mt-0.5" />
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-warning">
            Posible duplicado detectado
          </p>
          <div className="mt-2 space-y-1.5">
            {pendingDuplicates.map((dup, index) => (
              <div key={index} className="text-xs text-warning bg-warning-muted p-2 rounded-lg">
                <span className="font-medium">{formatCurrency(dup.transaction.amount)}</span>
                {' — '}
                {dup.transaction.description || dup.transaction.category}
                {' · '}
                <span className="text-warning">{formatDate(dup.transaction.date)}</span>
                <span className="ml-2 text-warning italic">({dup.reasons.join(', ')})</span>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-3 mt-3">
            <button
              type="button"
              onClick={onConfirm}
              className="min-h-11 inline-flex items-center text-xs font-medium px-3 py-2 rounded-lg bg-warning-muted text-warning border border-warning transition-colors hover:opacity-80"
            >
              No es duplicado, agregar de todos modos
            </button>
            <button
              type="button"
              onClick={onCancel}
              className="min-h-11 inline-flex items-center px-2 text-xs font-medium text-warning hover:opacity-80 underline underline-offset-2"
            >
              {UI_TEXT.actions.cancel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function TransactionFormFooter({
  onSubmit,
  onSubmitAndContinue,
  onCancel,
  batchCount,
}: {
  onSubmit: () => void;
  onSubmitAndContinue?: () => void;
  onCancel: () => void;
  batchCount: number;
}) {
  return (
    <div className="sticky bottom-0 z-10 -mx-4 -mb-4 sm:-mx-6 sm:-mb-6 mt-4 px-4 sm:px-6 py-4 flex flex-wrap gap-2.5 sm:gap-3 border-t border-border items-center bg-card">
      <button type="button" onClick={onSubmit} className="btn-submit flex-1 sm:flex-none">
        {UI_TEXT.actions.add}
      </button>
      {onSubmitAndContinue && (
        <button
          type="button"
          onClick={onSubmitAndContinue}
          aria-label="Agregar y continuar"
          title="Agregar y seguir ingresando (mantiene cuenta y fecha)"
          className="min-h-11 inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-border-accent bg-primary/10 px-3.5 py-2.5 text-sm font-medium text-primary-on-surface transition-colors hover:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <Zap size={16} aria-hidden="true" />
          <span>Guardar y otra</span>
        </button>
      )}
      <button type="button" onClick={onCancel} className="btn-cancel">
        {UI_TEXT.actions.cancel}
      </button>
      {batchCount > 0 && (
        <span className="ml-auto text-sm text-primary-on-surface font-medium bg-balance-accent px-3 py-1.5 rounded-full tabular-nums">
          {batchCount} agregada{batchCount !== 1 ? 's' : ''}
        </span>
      )}
    </div>
  );
}

export const TransactionForm: React.FC<TransactionFormProps> = memo(({
  isOpen = true,
  newTransaction,
  setNewTransaction,
  onSubmit,
  onSubmitAndContinue,
  onCancel,
  batchCount = 0,
}) => {
  const form = useTransactionFormState({
    newTransaction,
    setNewTransaction,
    onSubmit,
    onSubmitAndContinue,
    officialTrmUrl: OFFICIAL_TRM_URL,
  });

  return (
    <BaseModal
      isOpen={isOpen}
      onClose={onCancel}
      title={UI_TEXT.titles.newTransaction}
      maxWidth="max-w-4xl"
    >
      <div>
        <div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-4">
            <TransactionAccountField
              newTransaction={newTransaction}
              setNewTransaction={setNewTransaction}
              selectableAccounts={form.selectableAccounts}
            />
            <TransactionTypeSelector
              newTransaction={newTransaction}
              setNewTransaction={setNewTransaction}
              isCreditCard={form.isCreditCard}
            />
            <AmountAndTrmFields
              newTransaction={newTransaction}
              setNewTransaction={setNewTransaction}
              isCreditCard={form.isCreditCard}
              supportsForeignCurrency={form.supportsForeignCurrency}
              selectedCurrency={form.selectedCurrency}
              creditUsed={form.creditUsed}
              isFetchingTrm={form.isFetchingTrm}
              officialTrmError={form.officialTrmError}
              trmStatusText={form.trmStatusText}
              onCurrencyChange={form.handleCurrencyChange}
              onExchangeRateChange={form.handleExchangeRateChange}
              onUseOfficialTrm={form.handleUseOfficialTrm}
            />
            <TransactionTargetField
              newTransaction={newTransaction}
              setNewTransaction={setNewTransaction}
              isCreditCard={form.isCreditCard}
              selectableAccounts={form.selectableAccounts}
              categories={form.categories}
            />
          </div>

          <div className="mt-4">
            <label htmlFor="tx-form-description" className="label-base">
              Descripción <span className="text-muted-foreground font-normal">(opcional)</span>
            </label>
            <input
              id="tx-form-description"
              type="text"
              value={newTransaction.description}
              onChange={e => setNewTransaction({ ...newTransaction, description: e.target.value })}
              placeholder="Ej: Compra en supermercado"
              className="input-base"
            />
          </div>

          <TransactionDetailsSection
            isDetailsOpen={form.isDetailsOpen}
            onToggle={() => form.setIsDetailsOpen(open => !open)}
            detailsDateLabel={form.detailsDateLabel}
            newTransaction={newTransaction}
            setNewTransaction={setNewTransaction}
            beneficiaries={form.beneficiaries}
          />

          {form.isCreditCard && newTransaction.type === 'expense' && (
            <TransactionInstallmentsSection
              isInstallmentOpen={form.isInstallmentOpen}
              onToggle={() => form.setIsInstallmentOpen(open => !open)}
              newTransaction={newTransaction}
              setNewTransaction={setNewTransaction}
              installmentPreview={form.installmentPreview}
              selectedAccountRate={form.selectedAccount?.interestRate}
            />
          )}

          {form.isDetailsOpen && newTransaction.type === 'expense' && form.recurringPayments.length > 0 && (
            <TransactionRecurringSection
              newTransaction={newTransaction}
              setNewTransaction={setNewTransaction}
              recurringPayments={form.recurringPayments}
              selectableAccounts={form.selectableAccounts}
            />
          )}

          {form.pendingDuplicates.length > 0 && (
            <DuplicateWarningBanner
              pendingDuplicates={form.pendingDuplicates}
              onConfirm={form.handleConfirmDuplicate}
              onCancel={form.handleCancelDuplicate}
            />
          )}
        </div>

        <TransactionFormFooter
          onSubmit={() => form.checkDuplicatesAndSubmit('submit')}
          onSubmitAndContinue={onSubmitAndContinue
            ? () => form.checkDuplicatesAndSubmit('continue')
            : undefined}
          onCancel={onCancel}
          batchCount={batchCount}
        />
      </div>
    </BaseModal>
  );
});

TransactionForm.displayName = 'TransactionForm';
