import { useEffect, useMemo, useRef } from 'react';
import type { Account, Transaction } from '../../../../types/finance';
import { buildCreditCardUsagePlans } from '../../../../utils/creditCardOptimizer';

export interface CreditCardSummaryItem {
  id: string;
  name: string;
  creditLimit: number;
  used: number;
  available: number;
  usagePercentage: number;
}

export interface CreditCardSummaryState {
  cards: CreditCardSummaryItem[];
  totalLimit: number;
  totalUsed: number;
  totalAvailable: number;
  usagePercentage: number;
}

export function getNextMonthlyDay(day: number | undefined): Date | null {
  if (!day) return null;
  const today = new Date();
  let month = today.getMonth();
  let year = today.getFullYear();
  if (today.getDate() > day) {
    month++;
    if (month > 11) {
      month = 0;
      year++;
    }
  }
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  return new Date(year, month, Math.min(day, daysInMonth));
}

export const getNextCutoffDate = (account: Account): Date | null =>
  account.type === 'credit' ? getNextMonthlyDay(account.cutoffDay) : null;

export const getNextPaymentDate = (account: Account): Date | null =>
  account.type === 'credit' ? getNextMonthlyDay(account.paymentDay) : null;

function computeCreditCardSummary(
  accounts: readonly Account[],
  creditUsedMap: ReadonlyMap<string, number>
): CreditCardSummaryState {
  const cards = accounts
    .filter((account) => account.type === 'credit' && account.id && !account.archived)
    .map((account) => {
      const creditLimit = account.creditLimit || 0;
      const used = creditUsedMap.get(account.id!) ?? 0;
      const available = Math.max(0, creditLimit - used);
      const usagePercentage = creditLimit > 0 ? Math.min((used / creditLimit) * 100, 100) : 0;
      return { id: account.id!, name: account.name, creditLimit, used, available, usagePercentage };
    });

  const totalLimit = cards.reduce((sum, card) => sum + card.creditLimit, 0);
  const totalUsed = cards.reduce((sum, card) => sum + card.used, 0);
  const totalAvailable = cards.reduce((sum, card) => sum + card.available, 0);
  const usagePercentage = totalLimit > 0 ? Math.min((totalUsed / totalLimit) * 100, 100) : 0;

  return { cards, totalLimit, totalUsed, totalAvailable, usagePercentage };
}

function useInitializeAccountOrders(input: {
  accounts: Account[];
  accountsLoading: boolean;
  balancesReady: boolean;
  updateAccount: (id: string, updates: Partial<Account>) => Promise<void>;
}) {
  const { accounts, accountsLoading, balancesReady, updateAccount } = input;
  const orderInitializedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (accountsLoading || !balancesReady) return;
    accounts.forEach((account, index) => {
      if (!account.id || account.order !== undefined) return;
      if (orderInitializedRef.current.has(account.id)) return;
      if (
        account.type === 'credit'
        && (typeof account.usedCredit !== 'number'
          || !Number.isFinite(account.usedCredit)
          || account.usedCredit < 0)
      ) {
        return;
      }
      orderInitializedRef.current.add(account.id);
      void updateAccount(account.id, { order: index }).catch(() => {
        orderInitializedRef.current.delete(account.id!);
      });
    });
  }, [accounts, accountsLoading, balancesReady, updateAccount]);
}

function deriveAccountGroups(
  accounts: Account[],
  creditUsedMap: ReadonlyMap<string, number>,
  creditCardSummary: CreditCardSummaryState,
  getAccountBalance: (accountId: string) => number
) {
  const savingsAccounts = accounts.filter((acc) => acc.type === 'savings' && !acc.archived);
  const creditCards = accounts.filter((acc) => acc.type === 'credit' && acc.id && !acc.archived);
  const cardsNeedingStatementConfig = creditCards
    .filter((card) => !card.cutoffDay || !card.paymentDay)
    .map((card) => ({ id: card.id!, name: card.name, usedCredit: creditUsedMap.get(card.id!) ?? 0 }));

  const mainAccounts = accounts
    .filter((account) => !account.archived)
    .filter((account) => (
      account.type !== 'credit'
      || !account.bankAccountId
      || !accounts.some((a) => a.id === account.bankAccountId)
    ))
    .sort((a, b) => (a.order || 0) - (b.order || 0));

  const availableAccounts = mainAccounts.filter((a) => a.type === 'savings' || a.type === 'cash');
  const creditMainAccounts = mainAccounts.filter((a) => a.type === 'credit');
  const availableSubtotal = availableAccounts.reduce(
    (sum, account) => sum + getAccountBalance(account.id!),
    0
  );
  const creditDebtTotal = creditCardSummary.totalUsed;
  const netWorth = availableSubtotal - creditDebtTotal;
  const distributionSegments = availableAccounts.map((account) => ({
    id: account.id!,
    name: account.name,
    value: getAccountBalance(account.id!),
  }));
  const archivedAccounts = accounts
    .filter((account) => account.archived)
    .sort((a, b) => (a.order || 0) - (b.order || 0));

  return {
    savingsAccounts, creditCards, cardsNeedingStatementConfig,
    mainAccounts, availableAccounts, creditMainAccounts,
    availableSubtotal, creditDebtTotal, netWorth,
    distributionSegments, archivedAccounts,
  };
}

export interface UseAccountsViewStateParams {
  accounts: Account[];
  balanceTransactions: Transaction[];
  accountsLoading: boolean;
  balancesReady: boolean;
  getAccountBalance: (accountId: string) => number;
  getCreditUsed: (accountId: string) => number;
  updateAccount: (id: string, updates: Partial<Account>) => Promise<void>;
}

export function useAccountsViewState({
  accounts,
  balanceTransactions,
  accountsLoading,
  balancesReady,
  getAccountBalance,
  getCreditUsed,
  updateAccount,
}: UseAccountsViewStateParams) {
  useInitializeAccountOrders({ accounts, accountsLoading, balancesReady, updateAccount });

  const creditUsedMap = useMemo(() => {
    const map = new Map<string, number>();
    accounts.forEach((a) => {
      if (a.type === 'credit' && a.id) map.set(a.id, getCreditUsed(a.id));
    });
    return map;
  }, [accounts, getCreditUsed]);

  const usedCreditByCard = useMemo(() => {
    const map: Record<string, number> = {};
    creditUsedMap.forEach((used, cardId) => {
      map[cardId] = used;
    });
    return map;
  }, [creditUsedMap]);

  const cardUsagePlans = useMemo(
    () => buildCreditCardUsagePlans(accounts, balanceTransactions, { usedCreditByCard }),
    [accounts, balanceTransactions, usedCreditByCard]
  );

  const creditCardSummary = useMemo(
    () => computeCreditCardSummary(accounts, creditUsedMap),
    [accounts, creditUsedMap]
  );

  const groups = deriveAccountGroups(accounts, creditUsedMap, creditCardSummary, getAccountBalance);

  return {
    usedCreditByCard,
    cardUsagePlans,
    creditCardSummary,
    ...groups,
  };
}
