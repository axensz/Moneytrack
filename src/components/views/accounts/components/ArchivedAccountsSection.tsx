'use client';

import React, { useState } from 'react';
import { Archive, ChevronDown, ChevronRight } from 'lucide-react';
import type { Account } from '../../../../types/finance';
import { ArchivedAccountRow } from './ArchivedAccountRow';

export interface ArchivedAccountsSectionProps {
  archivedAccounts: Account[];
  formatCurrency: (amount: number) => string;
  getAccountBalance: (accountId: string) => number;
  getCreditUsed: (accountId: string) => number;
  onUnarchive: (account: Account) => void;
  onDelete: (account: Account) => void;
}

export const ArchivedAccountsSection: React.FC<ArchivedAccountsSectionProps> = ({
  archivedAccounts,
  formatCurrency,
  getAccountBalance,
  getCreditUsed,
  onUnarchive,
  onDelete,
}) => {
  const [showArchived, setShowArchived] = useState(false);

  if (archivedAccounts.length === 0) return null;

  return (
    <div className="mt-8 border-t border-border pt-6">
      <button
        type="button"
        onClick={() => setShowArchived((prev) => !prev)}
        aria-expanded={showArchived}
        className="flex w-full items-center gap-2 rounded-lg px-1 py-2 text-left text-sm font-semibold text-foreground transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary min-h-[44px]"
      >
        {showArchived
          ? <ChevronDown size={18} className="text-muted-foreground" aria-hidden="true" />
          : <ChevronRight size={18} className="text-muted-foreground" aria-hidden="true" />}
        <Archive size={16} className="text-muted-foreground" aria-hidden="true" />
        Cuentas archivadas
        <span className="ml-1 rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
          {archivedAccounts.length}
        </span>
      </button>

      {showArchived && (
        <ul className="mt-1 divide-y divide-border">
          {archivedAccounts.map((account) => (
            <ArchivedAccountRow
              key={account.id}
              account={account}
              amount={
                account.type === 'credit'
                  ? getCreditUsed(account.id!)
                  : getAccountBalance(account.id!)
              }
              formatCurrency={formatCurrency}
              onUnarchive={() => onUnarchive(account)}
              onDelete={() => onDelete(account)}
            />
          ))}
        </ul>
      )}
    </div>
  );
};
