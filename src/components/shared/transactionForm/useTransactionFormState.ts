import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  useAccountDomain,
  useBeneficiaryDomain,
  useCategoryDomain,
  useRecurringDomain,
  useTransactionDomain,
} from '@/hooks/useFinanceSelectors';
import type { Account, NewTransaction, Transaction } from '@/types/finance';
import { getCreditCardUsedCredit } from '@/utils/accountStrategies';
import { detectDuplicates, type DuplicateMatch } from '@/utils/duplicateDetector';
import { formatCurrency, parseCurrency, unformatNumber } from '@/utils/formatters';
import { calculateInterest } from '@/utils/interestCalculator';

export type InstallmentPreview = ReturnType<typeof calculateInterest> & {
  installments: number;
  wantsInterest: boolean;
  missingRate: boolean;
};

function formatDetailsDateLabel(dateStr: string): string {
  const [year, month, day] = dateStr.split('-').map(Number);
  if (!year || !month || !day) return 'Sin fecha';

  const today = new Date();
  if (
    year === today.getFullYear()
    && month === today.getMonth() + 1
    && day === today.getDate()
  ) {
    return 'Hoy';
  }

  return new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'short' })
    .format(new Date(year, month - 1, day));
}

function computeInstallmentPreview(params: {
  isCreditCard: boolean;
  newTransaction: NewTransaction;
  selectedAccount: Account | undefined | null;
  convertedAmount: number | null;
}): InstallmentPreview | null {
  const { isCreditCard, newTransaction, selectedAccount, convertedAmount } = params;
  if (!isCreditCard || newTransaction.type !== 'expense') return null;
  const installments = Number(newTransaction.installments) || 1;
  if (installments <= 1) return null;

  const principal = convertedAmount ?? parseCurrency(String(newTransaction.amount));
  if (!principal || principal <= 0) return null;

  const annualRate = selectedAccount?.interestRate || 0;
  const hasRate = annualRate > 0;
  const wantsInterest = Boolean(newTransaction.hasInterest);
  const missingRate = wantsInterest && !hasRate;

  try {
    const result = calculateInterest(principal, annualRate, installments, wantsInterest && hasRate);
    return { ...result, installments, wantsInterest: wantsInterest && hasRate, missingRate };
  } catch {
    return null;
  }
}

async function fetchOfficialTrmRate(url: string, signal: AbortSignal): Promise<number> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error('TRM request failed');
  const data = await response.json() as Array<{ valor?: string }>;
  const rate = Number(data[0]?.valor);
  if (!Number.isFinite(rate) || rate <= 0) throw new Error('Invalid TRM response');
  return rate;
}

function buildTrmStatusText(
  officialTrmError: string,
  convertedAmount: number | null,
  officialTrmApplied: boolean,
): string {
  if (officialTrmError) return officialTrmError;
  if (convertedAmount) {
    return `${officialTrmApplied ? 'TRM oficial aplicada. ' : ''}Se registra en COP: ${formatCurrency(convertedAmount)}`;
  }
  return officialTrmApplied
    ? 'TRM oficial aplicada'
    : 'Convierte el gasto a COP para cupo y reportes';
}

function useTrmController(params: {
  newTransaction: NewTransaction;
  setNewTransaction: React.Dispatch<React.SetStateAction<NewTransaction>>;
  supportsForeignCurrency: boolean;
  selectedCurrency: 'COP' | 'USD';
  convertedAmount: number | null;
  officialTrmUrl: string;
}) {
  const {
    newTransaction, setNewTransaction, supportsForeignCurrency,
    selectedCurrency, convertedAmount, officialTrmUrl,
  } = params;
  const [isFetchingTrm, setIsFetchingTrm] = useState(false);
  const [officialTrmError, setOfficialTrmError] = useState('');
  const [officialTrmApplied, setOfficialTrmApplied] = useState(false);

  useEffect(() => {
    if (!supportsForeignCurrency || selectedCurrency !== 'USD') {
      setOfficialTrmError('');
      setOfficialTrmApplied(false);
    }
  }, [supportsForeignCurrency, selectedCurrency]);

  const handleCurrencyChange = useCallback((currency: 'COP' | 'USD') => {
    setOfficialTrmError('');
    setOfficialTrmApplied(false);
    setNewTransaction(prev => ({
      ...prev,
      currency,
      exchangeRate: currency === 'COP' ? '' : prev.exchangeRate,
    }));
  }, [setNewTransaction]);

  const handleExchangeRateChange = useCallback((value: string) => {
    setOfficialTrmError('');
    setOfficialTrmApplied(false);
    setNewTransaction(prev => ({ ...prev, exchangeRate: unformatNumber(value) }));
  }, [setNewTransaction]);

  const trmAbortRef = useRef<AbortController | null>(null);

  useEffect(() => () => {
    trmAbortRef.current?.abort();
  }, []);

  const handleUseOfficialTrm = useCallback(async () => {
    trmAbortRef.current?.abort();
    const controller = new AbortController();
    trmAbortRef.current = controller;

    setIsFetchingTrm(true);
    setOfficialTrmError('');
    setOfficialTrmApplied(false);
    try {
      const rate = await fetchOfficialTrmRate(officialTrmUrl, controller.signal);
      if (controller.signal.aborted) return;
      setNewTransaction(prev => ({ ...prev, exchangeRate: rate.toString() }));
      setOfficialTrmApplied(true);
    } catch (error) {
      if (controller.signal.aborted || (error instanceof DOMException && error.name === 'AbortError')) {
        return;
      }
      const hasManualRate = parseCurrency(String(newTransaction.exchangeRate || '')) > 0;
      setOfficialTrmError(hasManualRate
        ? 'No se pudo consultar la TRM oficial. La tasa actual queda manual.'
        : 'No se pudo consultar la TRM oficial. Ingresa la tasa manualmente.');
    } finally {
      if (!controller.signal.aborted) setIsFetchingTrm(false);
    }
  }, [newTransaction.exchangeRate, officialTrmUrl, setNewTransaction]);

  const trmStatusText = buildTrmStatusText(officialTrmError, convertedAmount, officialTrmApplied);

  return {
    isFetchingTrm,
    officialTrmError,
    trmStatusText,
    handleCurrencyChange,
    handleExchangeRateChange,
    handleUseOfficialTrm,
  };
}

function useDuplicateCheck(params: {
  newTransaction: NewTransaction;
  transactions: Transaction[];
  balanceTransactions: Transaction[];
  onSubmit: () => void;
  onSubmitAndContinue?: () => void;
}) {
  const { newTransaction, transactions, balanceTransactions, onSubmit, onSubmitAndContinue } = params;
  const [pendingDuplicates, setPendingDuplicates] = useState<DuplicateMatch[]>([]);
  const [pendingAction, setPendingAction] = useState<'submit' | 'continue' | null>(null);

  useEffect(() => {
    setPendingDuplicates([]);
    setPendingAction(null);
  }, [
    newTransaction.type,
    newTransaction.amount,
    newTransaction.currency,
    newTransaction.exchangeRate,
    newTransaction.category,
    newTransaction.description,
    newTransaction.date,
    newTransaction.accountId,
    newTransaction.toAccountId,
  ]);

  const checkDuplicatesAndSubmit = useCallback((action: 'submit' | 'continue') => {
    const historyToCheck = balanceTransactions.length > 0 ? balanceTransactions : transactions;
    const matches = detectDuplicates(newTransaction, historyToCheck);
    if (matches.length > 0) {
      setPendingDuplicates(matches);
      setPendingAction(action);
      return;
    }
    if (action === 'submit') onSubmit();
    else onSubmitAndContinue?.();
  }, [newTransaction, balanceTransactions, transactions, onSubmit, onSubmitAndContinue]);

  const handleConfirmDuplicate = useCallback(() => {
    setPendingDuplicates([]);
    if (pendingAction === 'submit') onSubmit();
    else onSubmitAndContinue?.();
    setPendingAction(null);
  }, [pendingAction, onSubmit, onSubmitAndContinue]);

  const handleCancelDuplicate = useCallback(() => {
    setPendingDuplicates([]);
    setPendingAction(null);
  }, []);

  return {
    pendingDuplicates,
    checkDuplicatesAndSubmit,
    handleConfirmDuplicate,
    handleCancelDuplicate,
  };
}

function useTransactionSyncEffects(params: {
  newTransaction: NewTransaction;
  setNewTransaction: React.Dispatch<React.SetStateAction<NewTransaction>>;
  defaultAccountId: string | undefined;
  isCreditCard: boolean;
  supportsForeignCurrency: boolean;
  selectedCurrency: 'COP' | 'USD';
  setIsDetailsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setIsInstallmentOpen: React.Dispatch<React.SetStateAction<boolean>>;
}) {
  const {
    newTransaction,
    setNewTransaction,
    defaultAccountId,
    isCreditCard,
    supportsForeignCurrency,
    selectedCurrency,
    setIsDetailsOpen,
    setIsInstallmentOpen,
  } = params;

  useEffect(() => {
    if (!newTransaction.accountId && defaultAccountId) {
      setNewTransaction(prev => ({ ...prev, accountId: defaultAccountId }));
    }
  }, [newTransaction.accountId, defaultAccountId, setNewTransaction]);

  useEffect(() => {
    if (isCreditCard && newTransaction.type === 'transfer') {
      setNewTransaction(prev => ({ ...prev, type: 'expense', toAccountId: '' }));
    }
  }, [isCreditCard, newTransaction.type, setNewTransaction]);

  useEffect(() => {
    if (!supportsForeignCurrency && selectedCurrency !== 'COP') {
      setNewTransaction(prev => ({ ...prev, currency: 'COP', exchangeRate: '' }));
    }
  }, [supportsForeignCurrency, selectedCurrency, setNewTransaction]);

  const hasAdditionalDetails = Boolean(
    newTransaction.beneficiary || newTransaction.recurringPaymentId,
  );
  useEffect(() => {
    if (hasAdditionalDetails) setIsDetailsOpen(true);
  }, [hasAdditionalDetails, setIsDetailsOpen]);

  useEffect(() => {
    if (newTransaction.installments > 1 || newTransaction.hasInterest) setIsInstallmentOpen(true);
  }, [newTransaction.hasInterest, newTransaction.installments, setIsInstallmentOpen]);
}

interface UseTransactionFormStateParams {
  newTransaction: NewTransaction;
  setNewTransaction: React.Dispatch<React.SetStateAction<NewTransaction>>;
  onSubmit: () => void;
  onSubmitAndContinue?: () => void;
  officialTrmUrl: string;
}

export function useTransactionFormState({
  newTransaction,
  setNewTransaction,
  onSubmit,
  onSubmitAndContinue,
  officialTrmUrl,
}: UseTransactionFormStateParams) {
  const { accounts, defaultAccount } = useAccountDomain();
  const { transactions, balanceTransactions } = useTransactionDomain();
  const { categories } = useCategoryDomain();
  const { beneficiaries } = useBeneficiaryDomain();
  const { recurringPayments } = useRecurringDomain();

  const selectedAccount = accounts.find(acc => acc.id === newTransaction.accountId) || defaultAccount;
  const isCreditCard = selectedAccount?.type === 'credit';
  const selectableAccounts = useMemo(() => {
    const keepIds = new Set([newTransaction.accountId, newTransaction.toAccountId].filter(Boolean));
    return accounts.filter(acc => !acc.archived || (acc.id && keepIds.has(acc.id)));
  }, [accounts, newTransaction.accountId, newTransaction.toAccountId]);

  const supportsForeignCurrency = isCreditCard && newTransaction.type === 'expense';
  const selectedCurrency: 'COP' | 'USD' = newTransaction.currency || 'COP';
  const typedAmount = parseCurrency(String(newTransaction.amount || ''));
  const exchangeRate = parseCurrency(String(newTransaction.exchangeRate || ''));
  const convertedAmount = selectedCurrency === 'USD'
    && Number.isFinite(typedAmount)
    && Number.isFinite(exchangeRate)
    && exchangeRate > 0
    ? typedAmount * exchangeRate
    : null;

  const creditUsed = useMemo(() => (
    isCreditCard && newTransaction.type === 'income' && selectedAccount
      ? getCreditCardUsedCredit(selectedAccount, balanceTransactions)
      : 0
  ), [isCreditCard, newTransaction.type, selectedAccount, balanceTransactions]);

  const installmentPreview = useMemo(
    () => computeInstallmentPreview({ isCreditCard, newTransaction, selectedAccount, convertedAmount }),
    [isCreditCard, newTransaction, selectedAccount, convertedAmount],
  );

  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
  const [isInstallmentOpen, setIsInstallmentOpen] = useState(false);
  const detailsDateLabel = useMemo(() => formatDetailsDateLabel(newTransaction.date), [newTransaction.date]);

  useTransactionSyncEffects({
    newTransaction,
    setNewTransaction,
    defaultAccountId: defaultAccount?.id,
    isCreditCard,
    supportsForeignCurrency,
    selectedCurrency,
    setIsDetailsOpen,
    setIsInstallmentOpen,
  });

  const trm = useTrmController({
    newTransaction,
    setNewTransaction,
    supportsForeignCurrency,
    selectedCurrency,
    convertedAmount,
    officialTrmUrl,
  });
  const duplicates = useDuplicateCheck({
    newTransaction, transactions, balanceTransactions, onSubmit, onSubmitAndContinue,
  });

  return {
    categories, beneficiaries, recurringPayments, selectedAccount, isCreditCard,
    selectableAccounts, supportsForeignCurrency, selectedCurrency, creditUsed,
    installmentPreview, isDetailsOpen, setIsDetailsOpen, isInstallmentOpen,
    setIsInstallmentOpen, detailsDateLabel, ...trm, ...duplicates,
  };
}
