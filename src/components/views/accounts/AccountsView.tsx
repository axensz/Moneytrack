'use client';

import React, { useEffect, useState } from 'react';
import { Receipt, Sparkles, Wallet } from 'lucide-react';
import { ACTION_ICONS, sectionTitle, UI_TEXT } from '../../../config/ui';
import { useUIPreferences } from '../../../contexts/UIPreferencesContext';
import { useCardPaymentSchedule } from '../../../hooks/useCardPaymentSchedule';
import {
  useAccountDomain,
  useDebtsDomain,
  useFormatCurrency,
  useRecurringDomain,
  useTransactionDomain,
} from '../../../hooks/useFinanceSelectors';
import { AccountsDesktopLayout } from './components/AccountsDesktopLayout';
import { AccountsMobileLayout } from './components/AccountsMobileLayout';
import { AccountsModalsStack } from './components/AccountsModalsStack';
import { ArchivedAccountsSection } from './components/ArchivedAccountsSection';
import { useAccountForm } from './hooks/useAccountForm';
import { useAccountsActions } from './hooks/useAccountsActions';
import { useAccountsViewState } from './hooks/useAccountsViewState';
import { useDragAndDrop } from './hooks/useDragAndDrop';

const NewIcon = ACTION_ICONS.new;

interface AccountsViewProps {
  userId?: string | null;
}

const EmptyAccountsState: React.FC = () => (
  <div className="flex flex-col items-center gap-3 py-12 text-center">
    <div className="rounded-full bg-primary/10 p-3 text-primary">
      <Wallet size={28} />
    </div>
    <div>
      <p className="font-semibold text-foreground">Aún no tienes cuentas</p>
      <p className="mt-1 text-sm text-muted-foreground">
        Crea tu primera cuenta para empezar a llevar el control de tu dinero.
      </p>
    </div>
  </div>
);

const AccountsHeader: React.FC<{
  hasCreditCards: boolean;
  accountsLoading: boolean;
  onOpenOptimizer: () => void;
  onOpenStatements: () => void;
  onCreateAccount: () => void;
}> = ({ hasCreditCards, accountsLoading, onOpenOptimizer, onOpenStatements, onCreateAccount }) => (
  <div className="flex justify-between items-start mb-6 flex-wrap gap-4">
    <div>
      <h2 id="view-heading-accounts" tabIndex={-1} className="text-xl font-bold text-foreground">
        {sectionTitle('accounts')}
      </h2>
      <p className="text-sm text-muted-foreground mt-1">
        Administra tus cuentas bancarias y tarjetas de crédito
      </p>
    </div>
    <div className="flex w-full sm:w-auto flex-wrap items-center gap-2">
      {hasCreditCards && (
        <>
          <button
            type="button"
            onClick={onOpenOptimizer}
            className="flex flex-1 sm:flex-none items-center justify-center gap-2 rounded-lg border border-border bg-card px-3.5 py-2 text-sm font-medium text-foreground transition-colors hover:bg-muted hover:border-border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary min-h-[44px]"
          >
            <Sparkles size={16} className="text-primary-on-surface shrink-0" aria-hidden="true" />
            <span>Próxima compra</span>
          </button>
          <button
            type="button"
            onClick={onOpenStatements}
            className="flex flex-1 sm:flex-none items-center justify-center gap-2 rounded-lg border border-border bg-card px-3.5 py-2 text-sm font-medium text-foreground transition-colors hover:bg-muted hover:border-border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary min-h-[44px]"
          >
            <Receipt size={16} className="text-muted-foreground shrink-0" aria-hidden="true" />
            <span>Extractos</span>
          </button>
        </>
      )}
      <button
        type="button"
        onClick={onCreateAccount}
        disabled={accountsLoading}
        className="btn-primary order-first w-full sm:order-none sm:w-auto"
      >
        <NewIcon size={18} aria-hidden="true" />
        {UI_TEXT.titles.newAccount}
      </button>
    </div>
  </div>
);

function usePaymentInstrumentsModal(userId: string | null) {
  const [selection, setSelection] = useState<{ ownerId: string; accountId: string } | null>(null);
  const accountId = selection?.ownerId === userId ? selection.accountId : null;

  useEffect(() => {
    if (selection && selection.ownerId !== userId) setSelection(null);
  }, [selection, userId]);

  return {
    accountId,
    open: (id: string) => { if (userId) setSelection({ ownerId: userId, accountId: id }); },
    close: () => setSelection(null),
  };
}

/**
 * Vista de Cuentas — contenedor orquestador que coordina estado, modales y
 * layouts móvil/escritorio.
 */
export const AccountsView: React.FC<AccountsViewProps> = ({ userId = null }) => {
  const {
    accounts, addAccount, updateAccount, deleteAccount,
    archiveAccount, unarchiveAccount, mergeCreditCards: mergeCreditCardsDomain,
    setDefaultAccount, getAccountBalance, getCreditUsed,
    getTransactionCountForAccount, balancesReady, accountsLoading,
  } = useAccountDomain();
  const { balanceTransactions } = useTransactionDomain();
  const { recurringPayments } = useRecurringDomain();
  const { debts } = useDebtsDomain();
  const formatCurrency = useFormatCurrency();
  const { hideBalances } = useUIPreferences();

  const [showStatements, setShowStatements] = useState(false);
  const [showOptimizer, setShowOptimizer] = useState(false);
  const instrumentsModal = usePaymentInstrumentsModal(userId);

  const paymentSchedule = useCardPaymentSchedule(accounts, balanceTransactions, recurringPayments);
  const viewState = useAccountsViewState({
    accounts, balanceTransactions, accountsLoading, balancesReady,
    getAccountBalance, getCreditUsed, updateAccount,
  });
  const dragDrop = useDragAndDrop({ accounts, updateAccount });
  const accountForm = useAccountForm({ addAccount, updateAccount, balancesReady });
  const actions = useAccountsActions({
    accounts, creditCards: viewState.creditCards, getCreditUsed,
    getTransactionCountForAccount, deleteAccount, archiveAccount,
    unarchiveAccount, mergeCreditCardsDomain,
  });

  const displayAnchor = (amount: number) => (hideBalances ? '••••••' : formatCurrency(amount));
  const sharedLayoutProps = {
    accounts,
    availableAccounts: viewState.availableAccounts,
    creditMainAccounts: viewState.creditMainAccounts,
    creditCards: viewState.creditCards,
    availableSubtotal: viewState.availableSubtotal,
    creditDebtTotal: viewState.creditDebtTotal,
    netWorth: viewState.netWorth,
    creditCardSummary: viewState.creditCardSummary,
    balancesReady,
    userId,
    formatCurrency,
    displayAnchor,
    getAccountBalance,
    getCreditUsed,
    onEditAccount: accountForm.openEditForm,
    onManagePaymentInstruments: instrumentsModal.open,
    onArchiveAccount: actions.handleArchiveAccount,
    onSetDefaultAccount: setDefaultAccount,
    onDeleteAccount: actions.openDeleteConfirm,
    onMergeAccount: actions.openMergeCreditCardsModal,
  };

  return (
    <div className="card animate-in fade-in slide-in-from-bottom-2 duration-500">
      <AccountsHeader
        hasCreditCards={viewState.creditCards.length > 0}
        accountsLoading={accountsLoading}
        onOpenOptimizer={() => setShowOptimizer(true)}
        onOpenStatements={() => setShowStatements(true)}
        onCreateAccount={() => { if (!accountsLoading) accountForm.openCreateForm(); }}
      />

      {viewState.mainAccounts.length === 0 ? (
        <EmptyAccountsState />
      ) : (
        <>
          <AccountsMobileLayout
            {...sharedLayoutProps}
            distributionSegments={viewState.distributionSegments}
            hideBalances={hideBalances}
            onMoveAccount={dragDrop.moveAccount}
          />
          <AccountsDesktopLayout {...sharedLayoutProps} dragDrop={dragDrop} />
        </>
      )}

      <ArchivedAccountsSection
        archivedAccounts={viewState.archivedAccounts}
        formatCurrency={formatCurrency}
        getAccountBalance={getAccountBalance}
        getCreditUsed={getCreditUsed}
        onUnarchive={actions.handleUnarchiveAccount}
        onDelete={actions.openDeleteConfirm}
      />

      <AccountsModalsStack
        userId={userId}
        accounts={accounts}
        savingsAccounts={viewState.savingsAccounts}
        creditCards={viewState.creditCards}
        recurringPayments={recurringPayments}
        debts={debts}
        accountForm={accountForm}
        actions={actions}
        showOptimizer={showOptimizer}
        onCloseOptimizer={() => setShowOptimizer(false)}
        cardUsagePlans={viewState.cardUsagePlans}
        showStatements={showStatements}
        onCloseStatements={() => setShowStatements(false)}
        paymentSchedule={paymentSchedule}
        usedCreditByCard={viewState.usedCreditByCard}
        cardsNeedingStatementConfig={viewState.cardsNeedingStatementConfig}
        paymentInstrumentsAccountId={instrumentsModal.accountId}
        onClosePaymentInstruments={instrumentsModal.close}
        formatCurrency={formatCurrency}
        getAccountBalance={getAccountBalance}
        getCreditUsed={getCreditUsed}
        getTransactionCountForAccount={getTransactionCountForAccount}
      />
    </div>
  );
};
