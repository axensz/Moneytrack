'use client';

import React from 'react';
import { CreditCard, Wallet } from 'lucide-react';
import type { Account } from '../../../../types/finance';
import { AccountCard } from './AccountCard';
import { AccountSection } from './AccountSection';
import { CreditCardsConsolidatedSummary } from './CreditCardsConsolidatedSummary';
import type { useDragAndDrop } from '../hooks/useDragAndDrop';
import {
  getNextCutoffDate,
  getNextPaymentDate,
  type CreditCardSummaryState,
} from '../hooks/useAccountsViewState';

export interface AccountsDesktopLayoutProps {
  accounts: Account[];
  availableAccounts: Account[];
  creditMainAccounts: Account[];
  creditCards: Account[];
  availableSubtotal: number;
  creditDebtTotal: number;
  netWorth: number;
  creditCardSummary: CreditCardSummaryState;
  balancesReady: boolean;
  userId: string | null;
  dragDrop: ReturnType<typeof useDragAndDrop>;
  formatCurrency: (amount: number) => string;
  displayAnchor: (amount: number) => string;
  getAccountBalance: (accountId: string) => number;
  getCreditUsed: (accountId: string) => number;
  onEditAccount: (account: Account) => void;
  onManagePaymentInstruments: (accountId: string) => void;
  onArchiveAccount: (account: Account) => void;
  onSetDefaultAccount: (accountId: string) => void;
  onDeleteAccount: (account: Account) => void;
  onMergeAccount: (account: Account) => void;
}

interface DraggableAccountCardProps {
  account: Account;
  index: number;
  groupLength: number;
  parentAccountName?: string;
  isAssociated?: boolean;
  props: AccountsDesktopLayoutProps;
}

const DraggableAccountCard: React.FC<DraggableAccountCardProps> = ({
  account,
  index,
  groupLength,
  parentAccountName,
  isAssociated,
  props,
}) => {
  const { dragDrop, creditCards, userId } = props;
  const canMerge = account.type === 'credit'
    && Boolean(account.bankAccountId)
    && creditCards.some(c => c.id !== account.id && c.bankAccountId === account.bankAccountId);
  const touchTransform = dragDrop.draggedAccountId === account.id
    && dragDrop.touchCurrentY
    && dragDrop.touchStartY
    ? `translateY(${dragDrop.touchCurrentY - dragDrop.touchStartY}px)`
    : undefined;

  return (
    <AccountCard
      account={account}
      balance={props.getAccountBalance(account.id!)}
      balanceSettling={!props.balancesReady}
      creditUsed={props.getCreditUsed(account.id!)}
      nextCutoff={getNextCutoffDate(account)}
      nextPayment={getNextPaymentDate(account)}
      parentAccountName={parentAccountName}
      isAssociated={isAssociated}
      isDragging={dragDrop.draggedAccountId === account.id}
      isDragOver={dragDrop.dragOverAccountId === account.id}
      touchTransform={touchTransform}
      formatCurrency={props.formatCurrency}
      onEdit={() => props.onEditAccount(account)}
      onManagePaymentInstruments={userId
        ? () => props.onManagePaymentInstruments(account.id!)
        : undefined}
      onArchive={() => props.onArchiveAccount(account)}
      onSetDefault={() => props.onSetDefaultAccount(account.id!)}
      onDelete={() => props.onDeleteAccount(account)}
      onMerge={canMerge ? () => props.onMergeAccount(account) : undefined}
      onMoveUp={() => dragDrop.moveAccount(account.id!, 'up')}
      onMoveDown={() => dragDrop.moveAccount(account.id!, 'down')}
      canMoveUp={index > 0}
      canMoveDown={index < groupLength - 1}
      onDragStart={(e) => dragDrop.handleDragStart(e, account.id!)}
      onDragOver={(e) => dragDrop.handleDragOver(e, account.id!)}
      onDragLeave={dragDrop.handleDragLeave}
      onDrop={(e) => dragDrop.handleDrop(e, account.id!)}
      onDragEnd={dragDrop.handleDragEnd}
      onTouchStart={(e) => dragDrop.handleTouchStart(e, account.id!)}
      onTouchMove={dragDrop.handleTouchMove}
      onTouchEnd={dragDrop.handleTouchEnd}
    />
  );
};

const DesktopAccountGroupItem: React.FC<{
  account: Account;
  groupIndex: number;
  groupLength: number;
  layoutProps: AccountsDesktopLayoutProps;
}> = ({ account, groupIndex, groupLength, layoutProps }) => {
  const associatedCards = layoutProps.accounts
    .filter((acc) => acc.type === 'credit' && acc.bankAccountId === account.id && !acc.archived)
    .sort((a, b) => (a.order || 0) - (b.order || 0));

  return (
    <div>
      <DraggableAccountCard
        account={account}
        index={groupIndex}
        groupLength={groupLength}
        props={layoutProps}
      />
      {associatedCards.length > 0 && (
        <div
          className={`ml-4 sm:ml-8 mt-3 space-y-3 border-l-2 border-border-accent pl-4 transition-opacity duration-200 ${layoutProps.dragDrop.draggedAccountId === account.id ? 'opacity-50' : ''}`}
        >
          {associatedCards.map((card, cardIndex) => (
            <DraggableAccountCard
              key={card.id}
              account={card}
              index={cardIndex}
              groupLength={associatedCards.length}
              parentAccountName={account.name}
              isAssociated
              props={layoutProps}
            />
          ))}
        </div>
      )}
    </div>
  );
};

export const AccountsDesktopLayout: React.FC<AccountsDesktopLayoutProps> = (props) => {
  const {
    availableAccounts,
    creditMainAccounts,
    availableSubtotal,
    creditDebtTotal,
    netWorth,
    creditCardSummary,
    formatCurrency,
    displayAnchor,
  } = props;

  return (
    <>
      <div className="mb-6 hidden flex-wrap items-end justify-between gap-x-6 gap-y-2 lg:flex">
        <div>
          <p className="text-sm font-medium text-muted-foreground">Dinero disponible</p>
          <p className="mt-0.5 font-mono text-3xl font-bold text-success sm:text-4xl">
            {displayAnchor(availableSubtotal)}
          </p>
        </div>
        {creditMainAccounts.length > 0 && (
          <p className="text-sm text-muted-foreground">
            Patrimonio neto{' '}
            <span className={`font-mono font-semibold ${netWorth < 0 ? 'text-destructive' : 'text-foreground'}`}>
              {displayAnchor(netWorth)}
            </span>
          </p>
        )}
      </div>

      <div
        className={`hidden grid-cols-1 gap-x-8 gap-y-10 lg:grid ${
          availableAccounts.length > 0 && creditMainAccounts.length > 0 ? 'lg:grid-cols-2' : ''
        }`}
      >
        {availableAccounts.length > 0 && (
          <AccountSection
            icon={Wallet}
            title="Disponible"
            subtotalLabel="Saldo disponible"
            subtotalValue={displayAnchor(availableSubtotal)}
            tone="success"
            count={availableAccounts.length}
            headingId="accounts-section-available"
          >
            {availableAccounts.map((account, index) => (
              <DesktopAccountGroupItem
                key={account.id}
                account={account}
                groupIndex={index}
                groupLength={availableAccounts.length}
                layoutProps={props}
              />
            ))}
          </AccountSection>
        )}

        {creditMainAccounts.length > 0 && (
          <AccountSection
            icon={CreditCard}
            title="Crédito"
            subtotalLabel="Deuda total"
            subtotalValue={displayAnchor(creditDebtTotal)}
            tone="destructive"
            count={creditMainAccounts.length}
            headingId="accounts-section-credit"
            summarySlot={
              <CreditCardsConsolidatedSummary
                cards={creditCardSummary.cards}
                totalLimit={creditCardSummary.totalLimit}
                totalUsed={creditCardSummary.totalUsed}
                totalAvailable={creditCardSummary.totalAvailable}
                usagePercentage={creditCardSummary.usagePercentage}
                formatCurrency={formatCurrency}
              />
            }
          >
            {creditMainAccounts.map((account, index) => (
              <DesktopAccountGroupItem
                key={account.id}
                account={account}
                groupIndex={index}
                groupLength={creditMainAccounts.length}
                layoutProps={props}
              />
            ))}
          </AccountSection>
        )}
      </div>
    </>
  );
};
