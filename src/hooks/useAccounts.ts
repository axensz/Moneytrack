import { useCallback, useMemo, useRef } from 'react';
import { useFirestoreData } from '../contexts/FirestoreContext';
import type { Account, Transaction } from '../types/finance';
import { transactionUsesAccount } from '../utils/accountTransactions';
import { BalanceCalculator } from '../utils/balanceCalculator';
import {
  executeAddAccount,
  executeDeleteAccount,
  executeSetDefaultAccount,
  executeUpdateAccount,
} from './accounts/accountCrudActions';
import {
  executeMergeCreditCards,
  type AccountUpdateOptions,
  type MergeCreditCardsDestination,
  type MergeCreditCardsParams,
} from './accounts/accountMergeHelpers';
import { useGuestLedger } from './useGuestLedger';

export type {
  AccountUpdateOptions,
  MergeCreditCardsDestination,
  MergeCreditCardsParams,
};

function useAccountBalanceSelectors(accounts: Account[], transactions: Transaction[]) {
  const accountsById = useMemo(
    () => new Map(accounts.flatMap(account => (account.id ? [[account.id, account] as const] : []))),
    [accounts],
  );
  const balanceSnapshot = useMemo(
    () => BalanceCalculator.calculateBalanceSnapshot(accounts, transactions),
    [accounts, transactions],
  );

  const getAccountBalance = useCallback(
    (accountId: string): number => balanceSnapshot.balancesByAccountId.get(accountId) ?? 0,
    [balanceSnapshot],
  );

  const getTransactionCountForAccount = useCallback((accountId: string): number => {
    const account = accounts.find(a => a.id === accountId);
    if (!account) return 0;
    const direct = transactions.filter(t => transactionUsesAccount(t, account));
    const relatedIds = new Set(direct.flatMap(t => [t.id, t.linkedTransactionId]).filter(
      (value): value is string => Boolean(value),
    ));
    return transactions.filter(t => t.id && relatedIds.has(t.id)).length;
  }, [accounts, transactions]);

  const getCreditUsed = useCallback((accountId: string): number => {
    const account = accountsById.get(accountId);
    if (!account || account.type !== 'credit') return 0;
    return balanceSnapshot.creditUsedByAccountId.get(accountId) ?? 0;
  }, [accountsById, balanceSnapshot]);

  return {
    getAccountBalance,
    getTransactionCountForAccount,
    getCreditUsed,
    totalBalance: balanceSnapshot.totalBalance,
  };
}

function useAccountCrudHandlers(params: {
  userId: string | null;
  accounts: Account[];
  firestoreAddAccount: ReturnType<typeof useFirestoreData>['addAccount'];
  firestoreUpdateAccount: ReturnType<typeof useFirestoreData>['updateAccount'];
  mutateGuestLedger: ReturnType<typeof useGuestLedger>['mutate'];
}) {
  const { userId, accounts, firestoreAddAccount, firestoreUpdateAccount, mutateGuestLedger } = params;
  const accountsRef = useRef(accounts);
  accountsRef.current = accounts;

  const addAccount = useCallback(
    (newAcc: Omit<Account, 'id' | 'createdAt'>) => executeAddAccount({
      userId, accounts: accountsRef.current, newAcc, firestoreAddAccount, mutateGuestLedger,
    }),
    [userId, firestoreAddAccount, mutateGuestLedger],
  );

  const updateAccount = useCallback(
    (id: string, updates: Partial<Account>, options: AccountUpdateOptions = {}) => executeUpdateAccount({
      userId, id, updates, options, firestoreUpdateAccount, mutateGuestLedger,
    }),
    [userId, firestoreUpdateAccount, mutateGuestLedger],
  );

  const archiveAccount = useCallback(async (id: string) => {
    const account = accountsRef.current.find(a => a.id === id);
    if (!account) throw new Error('La cuenta ya no existe');
    if (account.isDefault) {
      throw new Error('No puedes archivar la cuenta por defecto. Marca otra cuenta como principal primero.');
    }
    await updateAccount(id, { archived: true, archivedAt: new Date() });
  }, [updateAccount]);

  const unarchiveAccount = useCallback(async (id: string) => {
    const account = accountsRef.current.find(a => a.id === id);
    if (!account) throw new Error('La cuenta ya no existe');
    await updateAccount(id, { archived: false });
  }, [updateAccount]);

  const deleteAccount = useCallback(
    (id: string, options: { preserveTransactions?: boolean; allowDefaultDelete?: boolean } = {}) =>
      executeDeleteAccount({ userId, accounts: accountsRef.current, id, options, mutateGuestLedger }),
    [userId, mutateGuestLedger],
  );

  const mergeCreditCards = useCallback(
    (mergeParams: MergeCreditCardsParams) => executeMergeCreditCards({
      userId, accounts: accountsRef.current, mergeParams, mutateGuestLedger,
    }),
    [userId, mutateGuestLedger],
  );

  const setDefaultAccount = useCallback(
    (id: string) => executeSetDefaultAccount({ userId, id, mutateGuestLedger }),
    [userId, mutateGuestLedger],
  );

  return {
    addAccount,
    updateAccount,
    deleteAccount,
    archiveAccount,
    unarchiveAccount,
    mergeCreditCards,
    setDefaultAccount,
  };
}

export function useAccounts(
  userId: string | null,
  transactions: Transaction[],
  deleteTransactionFn: (id: string) => Promise<unknown>,
  balancesReady: boolean = true,
) {
  void deleteTransactionFn;
  void balancesReady;
  const {
    accounts: firestoreAccounts,
    loading: firestoreLoading,
    addAccount: firestoreAddAccount,
    updateAccount: firestoreUpdateAccount,
  } = useFirestoreData();
  const { accounts: localAccounts, mutate: mutateGuestLedger } = useGuestLedger();

  const accounts = userId ? firestoreAccounts : localAccounts;
  const loading = userId ? firestoreLoading : false;
  const selectors = useAccountBalanceSelectors(accounts, transactions);
  const handlers = useAccountCrudHandlers({
    userId, accounts, firestoreAddAccount, firestoreUpdateAccount, mutateGuestLedger,
  });
  const defaultAccount = useMemo(() => accounts.find(a => a.isDefault), [accounts]);

  return {
    accounts,
    loading,
    ...handlers,
    ...selectors,
    defaultAccount,
  };
}
