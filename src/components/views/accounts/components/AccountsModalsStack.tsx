'use client';

import React from 'react';
import { Banknote, CreditCard, Wallet } from 'lucide-react';
import { UI_LABELS } from '../../../../config/constants';
import type { useCardPaymentSchedule } from '../../../../hooks/useCardPaymentSchedule';
import type { Account, Debt, RecurringPayment } from '../../../../types/finance';
import type { buildCreditCardUsagePlans } from '../../../../utils/creditCardOptimizer';
import type { useAccountForm } from '../hooks/useAccountForm';
import type { useAccountsActions } from '../hooks/useAccountsActions';
import { AccountFormModal } from './AccountFormModal';
import { CardStatementsModal } from './CardStatementsModal';
import { CreditCardOptimizerModal } from './CreditCardOptimizerModal';
import { DeleteConfirmModal } from './DeleteConfirmModal';
import { MergeCreditCardsModal } from './MergeCreditCardsModal';
import { PaymentInstrumentsSection } from './PaymentInstrumentsSection';

const ACCOUNT_TYPES = [
  { value: 'savings' as const, label: UI_LABELS.accountTypes.savings, icon: Wallet },
  { value: 'credit' as const, label: UI_LABELS.accountTypes.credit, icon: CreditCard },
  { value: 'cash' as const, label: UI_LABELS.accountTypes.cash, icon: Banknote },
];

export interface AccountsModalsStackProps {
  userId: string | null;
  accounts: Account[];
  savingsAccounts: Account[];
  creditCards: Account[];
  recurringPayments: RecurringPayment[];
  debts: Debt[];
  accountForm: ReturnType<typeof useAccountForm>;
  actions: ReturnType<typeof useAccountsActions>;
  showOptimizer: boolean;
  onCloseOptimizer: () => void;
  cardUsagePlans: ReturnType<typeof buildCreditCardUsagePlans>;
  showStatements: boolean;
  onCloseStatements: () => void;
  paymentSchedule: ReturnType<typeof useCardPaymentSchedule>;
  usedCreditByCard: Record<string, number>;
  cardsNeedingStatementConfig: Array<{ id: string; name: string; usedCredit: number }>;
  paymentInstrumentsAccountId: string | null;
  onClosePaymentInstruments: () => void;
  formatCurrency: (amount: number) => string;
  getAccountBalance: (accountId: string) => number;
  getCreditUsed: (accountId: string) => number;
  getTransactionCountForAccount: (accountId: string) => number;
}

export const AccountsModalsStack: React.FC<AccountsModalsStackProps> = (props) => {
  const {
    userId, accounts, savingsAccounts, creditCards, recurringPayments, debts,
    accountForm, actions, showOptimizer, onCloseOptimizer, cardUsagePlans,
    showStatements, onCloseStatements, paymentSchedule, usedCreditByCard,
    cardsNeedingStatementConfig, paymentInstrumentsAccountId, onClosePaymentInstruments,
    formatCurrency, getAccountBalance, getCreditUsed, getTransactionCountForAccount,
  } = props;
  const { deleteConfirm, setDeleteConfirm } = actions;
  const deleteAccountId = deleteConfirm?.accountId;
  const mergeableCards = creditCards.filter(card => (
    actions.mergeSourceCard?.bankAccountId != null
    && card.bankAccountId === actions.mergeSourceCard.bankAccountId
  ));

  return (
    <>
      <AccountFormModal
        isOpen={accountForm.showAccountForm}
        isSubmitting={accountForm.isSubmitting}
        editingAccount={accountForm.editingAccount}
        newAccount={accountForm.newAccount}
        balanceAdjustment={accountForm.balanceAdjustment}
        initialBalanceInput={accountForm.initialBalanceInput}
        creditLimitInput={accountForm.creditLimitInput}
        monthlyLimitInput={accountForm.monthlyLimitInput}
        interestRateInput={accountForm.interestRateInput}
        savingsAccounts={savingsAccounts}
        accountTypes={ACCOUNT_TYPES}
        setNewAccount={accountForm.setNewAccount}
        setBalanceAdjustment={accountForm.setBalanceAdjustment}
        setInitialBalanceInput={accountForm.setInitialBalanceInput}
        setCreditLimitInput={accountForm.setCreditLimitInput}
        setMonthlyLimitInput={accountForm.setMonthlyLimitInput}
        setInterestRateInput={accountForm.setInterestRateInput}
        onClose={accountForm.closeForm}
        onSubmit={accountForm.handleSubmit}
        formatNumberForInput={accountForm.formatNumberForInput}
        unformatNumber={accountForm.unformatNumber}
        formatCurrency={formatCurrency}
        getAccountBalance={getAccountBalance}
        getCreditUsed={getCreditUsed}
      />

      <DeleteConfirmModal
        isOpen={Boolean(deleteConfirm)}
        accountName={deleteConfirm?.name || ''}
        transactionCount={deleteAccountId ? getTransactionCountForAccount(deleteAccountId) : 0}
        recurringCount={deleteAccountId ? recurringPayments.filter(p => p.accountId === deleteAccountId).length : 0}
        debtCount={deleteAccountId ? debts.filter(d => d.accountId === deleteAccountId).length : 0}
        deleteConfirmName={deleteConfirm?.confirmName || ''}
        confirmDeleteWithTransactions={deleteConfirm?.confirmTransactions || false}
        setDeleteConfirmName={(value) => setDeleteConfirm((prev) => (prev ? { ...prev, confirmName: value } : null))}
        setConfirmDeleteWithTransactions={(value) => setDeleteConfirm((prev) => (prev ? { ...prev, confirmTransactions: value } : null))}
        onConfirm={actions.handleDeleteAccount}
        onClose={() => setDeleteConfirm(null)}
        isDeleting={actions.isDeletingAccount}
      />

      <CreditCardOptimizerModal
        isOpen={showOptimizer}
        onClose={onCloseOptimizer}
        plans={cardUsagePlans}
        formatCurrency={formatCurrency}
      />

      <CardStatementsModal
        isOpen={showStatements}
        onClose={onCloseStatements}
        schedule={paymentSchedule}
        formatCurrency={formatCurrency}
        usedCreditByCard={usedCreditByCard}
        cardsNeedingStatementConfig={cardsNeedingStatementConfig}
      />

      <MergeCreditCardsModal
        isOpen={Boolean(actions.mergeSourceCard)}
        sourceCard={actions.mergeSourceCard}
        targetCardId={actions.mergeTargetCardId}
        creditCards={mergeableCards}
        combinedCreditLimit={actions.mergeCombinedCreditLimit}
        combinedUsedDebt={actions.mergeCombinedUsedDebt}
        combinedAvailableCredit={actions.mergeCombinedAvailableCredit}
        newCreditLimitInput={actions.mergeCreditLimitInput}
        desiredDebtInput={actions.mergeDesiredDebtInput}
        isSubmitting={actions.isMergingCreditCards}
        formatCurrency={formatCurrency}
        onTargetCardChange={actions.handleMergeTargetChange}
        onNewCreditLimitChange={actions.setMergeCreditLimitInput}
        onDesiredDebtChange={actions.setMergeDesiredDebtInput}
        onConfirm={actions.mergeCreditCards}
        onClose={actions.closeMergeCreditCardsModal}
      />

      <PaymentInstrumentsSection
        userId={userId}
        accounts={accounts}
        accountId={paymentInstrumentsAccountId}
        isOpen={paymentInstrumentsAccountId !== null}
        onClose={onClosePaymentInstruments}
      />
    </>
  );
};
