'use client';

import React from 'react';
import { CreditCard, Wallet } from 'lucide-react';
import type { Account } from '../../../../types/finance';
import { AccountRow } from './AccountRow';
import { AvailableDistributionRing } from './AvailableDistributionRing';
import { CreditCardsConsolidatedSummary } from './CreditCardsConsolidatedSummary';
import { WalletCreditCard } from './WalletCreditCard';
import {
  getNextCutoffDate,
  getNextPaymentDate,
  type CreditCardSummaryState,
} from '../hooks/useAccountsViewState';

export interface AccountsMobileLayoutProps {
  accounts: Account[];
  availableAccounts: Account[];
  creditMainAccounts: Account[];
  creditCards: Account[];
  availableSubtotal: number;
  creditDebtTotal: number;
  netWorth: number;
  distributionSegments: Array<{ id: string; name: string; value: number }>;
  creditCardSummary: CreditCardSummaryState;
  balancesReady: boolean;
  hideBalances: boolean;
  userId: string | null;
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
  onMoveAccount: (accountId: string, direction: 'up' | 'down') => void;
}

const MobileWalletCardItem: React.FC<{
  account: Account;
  groupIndex: number;
  groupLength: number;
  props: AccountsMobileLayoutProps;
}> = ({ account, groupIndex, groupLength, props }) => {
  const associatedCards = props.accounts
    .filter((acc) => acc.type === 'credit' && acc.bankAccountId === account.id && !acc.archived)
    .sort((a, b) => (a.order || 0) - (b.order || 0));

  const buildWalletProps = (card: Account, idx: number, len: number, parentName?: string) => {
    const canMerge = Boolean(card.bankAccountId)
      && props.creditCards.some((c) => c.id !== card.id && c.bankAccountId === card.bankAccountId);
    return {
      account: card,
      creditUsed: props.getCreditUsed(card.id!),
      nextCutoff: getNextCutoffDate(card),
      nextPayment: getNextPaymentDate(card),
      parentAccountName: parentName,
      formatCurrency: props.formatCurrency,
      onEdit: () => props.onEditAccount(card),
      onManagePaymentInstruments: props.userId
        ? () => props.onManagePaymentInstruments(card.id!)
        : undefined,
      onMerge: canMerge ? () => props.onMergeAccount(card) : undefined,
      onArchive: () => props.onArchiveAccount(card),
      onSetDefault: () => props.onSetDefaultAccount(card.id!),
      onDelete: () => props.onDeleteAccount(card),
      onMoveUp: () => props.onMoveAccount(card.id!, 'up'),
      onMoveDown: () => props.onMoveAccount(card.id!, 'down'),
      canMoveUp: idx > 0,
      canMoveDown: idx < len - 1,
    };
  };

  return (
    <div>
      <WalletCreditCard {...buildWalletProps(account, groupIndex, groupLength)} />
      {associatedCards.length > 0 && (
        <div className="ml-4 mt-3 space-y-3 border-l-2 border-border-accent pl-3">
          {associatedCards.map((card, cardIndex) => (
            <WalletCreditCard
              key={card.id}
              {...buildWalletProps(card, cardIndex, associatedCards.length, account.name)}
            />
          ))}
        </div>
      )}
    </div>
  );
};

export const AccountsMobileLayout: React.FC<AccountsMobileLayoutProps> = (props) => {
  const {
    availableAccounts,
    creditMainAccounts,
    availableSubtotal,
    creditDebtTotal,
    netWorth,
    distributionSegments,
    creditCardSummary,
    balancesReady,
    hideBalances,
    userId,
    formatCurrency,
    displayAnchor,
  } = props;

  return (
    <div className="lg:hidden">
      {availableAccounts.length > 0 && (
        <div className="mb-6">
          <AvailableDistributionRing
            segments={distributionSegments}
            total={availableSubtotal}
            formatCurrency={formatCurrency}
            hideBalances={hideBalances}
          />
        </div>
      )}

      {creditMainAccounts.length > 0 && (
        <p className="mb-6 text-center text-sm text-muted-foreground">
          Patrimonio neto{' '}
          <span className={`font-mono font-semibold ${netWorth < 0 ? 'text-destructive' : 'text-foreground'}`}>
            {displayAnchor(netWorth)}
          </span>
        </p>
      )}

      {availableAccounts.length > 0 && (
        <section aria-labelledby="accounts-mobile-available" className="mb-8">
          <header className="mb-2 flex items-end justify-between gap-3 border-b border-border pb-2">
            <div className="flex items-center gap-2">
              <Wallet size={18} className="text-primary" aria-hidden="true" />
              <h3 id="accounts-mobile-available" className="text-base font-bold text-foreground">
                Disponible
              </h3>
              <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground">
                {availableAccounts.length}
              </span>
            </div>
            <div className="text-right">
              <p className="text-xs font-medium text-muted-foreground">Saldo disponible</p>
              <p className="font-mono text-lg font-bold text-success">{displayAnchor(availableSubtotal)}</p>
            </div>
          </header>
          <div className="divide-y divide-border">
            {availableAccounts.map((account, index) => (
              <AccountRow
                key={account.id}
                account={account}
                balance={props.getAccountBalance(account.id!)}
                balanceSettling={!balancesReady}
                formatCurrency={formatCurrency}
                onEdit={() => props.onEditAccount(account)}
                onManagePaymentInstruments={userId
                  ? () => props.onManagePaymentInstruments(account.id!)
                  : undefined}
                onArchive={() => props.onArchiveAccount(account)}
                onSetDefault={() => props.onSetDefaultAccount(account.id!)}
                onDelete={() => props.onDeleteAccount(account)}
                onMoveUp={() => props.onMoveAccount(account.id!, 'up')}
                onMoveDown={() => props.onMoveAccount(account.id!, 'down')}
                canMoveUp={index > 0}
                canMoveDown={index < availableAccounts.length - 1}
              />
            ))}
          </div>
        </section>
      )}

      {creditMainAccounts.length > 0 && (
        <section aria-labelledby="accounts-mobile-credit">
          <header className="mb-4 flex items-end justify-between gap-3 border-b border-border pb-2">
            <div className="flex items-center gap-2">
              <CreditCard size={18} className="text-primary" aria-hidden="true" />
              <h3 id="accounts-mobile-credit" className="text-base font-bold text-foreground">
                Crédito
              </h3>
              <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground">
                {creditMainAccounts.length}
              </span>
            </div>
            <div className="text-right">
              <p className="text-xs font-medium text-muted-foreground">Deuda total</p>
              <p className="font-mono text-lg font-bold text-destructive">{displayAnchor(creditDebtTotal)}</p>
            </div>
          </header>

          <CreditCardsConsolidatedSummary
            variant="compact"
            cards={creditCardSummary.cards}
            totalLimit={creditCardSummary.totalLimit}
            totalUsed={creditCardSummary.totalUsed}
            totalAvailable={creditCardSummary.totalAvailable}
            usagePercentage={creditCardSummary.usagePercentage}
            formatCurrency={formatCurrency}
          />

          <div className="divide-y divide-border">
            {creditMainAccounts.map((account, index) => (
              <MobileWalletCardItem
                key={account.id}
                account={account}
                groupIndex={index}
                groupLength={creditMainAccounts.length}
                props={props}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
