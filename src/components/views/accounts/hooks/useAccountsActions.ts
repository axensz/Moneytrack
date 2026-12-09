import { useRef, useState } from 'react';
import type { MergeCreditCardsParams } from '../../../../hooks/useAccounts';
import type { Account } from '../../../../types/finance';
import { parseCurrency } from '../../../../utils/formatters';
import { showToast } from '../../../../utils/toastHelpers';

export interface DeleteAccountConfirmState {
  accountId: string;
  name: string;
  confirmName: string;
  confirmTransactions: boolean;
}

export interface UseAccountsActionsParams {
  accounts: Account[];
  creditCards: Account[];
  getCreditUsed: (accountId: string) => number;
  getTransactionCountForAccount: (accountId: string) => number;
  deleteAccount: (id: string) => Promise<void>;
  archiveAccount: (id: string) => Promise<void>;
  unarchiveAccount: (id: string) => Promise<void>;
  mergeCreditCardsDomain: (params: MergeCreditCardsParams) => Promise<void>;
}

const resolveMergeBaselineDebt = (
  card: Account | null | undefined,
  getCreditUsed: (id: string) => number
): number => {
  if (!card?.id) return 0;
  return card.usedCredit != null ? Math.max(0, card.usedCredit) : getCreditUsed(card.id);
};

function parseMergeInputs(limitInput: string, desiredDebtInput: string): {
  newCreditLimit: number;
  desiredDebt: number | undefined;
} | null {
  const newCreditLimit = parseCurrency(limitInput);
  if (isNaN(newCreditLimit) || newCreditLimit <= 0) {
    showToast.error('El nuevo cupo debe ser mayor que cero');
    return null;
  }
  const desiredDebt = desiredDebtInput.trim() === ''
    ? undefined
    : parseCurrency(desiredDebtInput);
  if (desiredDebt !== undefined && (!Number.isFinite(desiredDebt) || desiredDebt < 0)) {
    showToast.error('Ingresa una deuda real deseada válida (debe ser mayor o igual a cero)');
    return null;
  }
  return { newCreditLimit, desiredDebt };
}

async function runCreditCardMerge(input: {
  sourceCard: Account;
  targetCard: Account;
  limitInput: string;
  desiredDebtInput: string;
  mergeCreditCardsDomain: (params: MergeCreditCardsParams) => Promise<void>;
}): Promise<boolean> {
  const { sourceCard, targetCard, limitInput, desiredDebtInput, mergeCreditCardsDomain } = input;
  const parsed = parseMergeInputs(limitInput, desiredDebtInput);
  if (!parsed) return false;
  await mergeCreditCardsDomain({
    sourceAccountIds: [sourceCard.id!],
    destination: {
      id: targetCard.id!,
      name: targetCard.name,
      creditLimit: parsed.newCreditLimit,
      isDefault: sourceCard.isDefault || targetCard.isDefault,
    },
    desiredDebt: parsed.desiredDebt,
  });
  showToast.success(`Tarjetas unificadas en ${targetCard.name}`);
  return true;
}

function useMergeCreditCardsState(input: {
  creditCards: Account[];
  getCreditUsed: (id: string) => number;
  mergeCreditCardsDomain: (params: MergeCreditCardsParams) => Promise<void>;
}) {
  const { creditCards, getCreditUsed, mergeCreditCardsDomain } = input;
  const [mergeSourceCard, setMergeSourceCard] = useState<Account | null>(null);
  const [mergeTargetCardId, setMergeTargetCardId] = useState('');
  const [mergeCreditLimitInput, setMergeCreditLimitInput] = useState('');
  const [mergeDesiredDebtInput, setMergeDesiredDebtInput] = useState('');
  const [isMergingCreditCards, setIsMergingCreditCards] = useState(false);

  const mergeTargetCard = creditCards.find((card) => card.id === mergeTargetCardId) || null;
  const mergeCombinedCreditLimit = (mergeSourceCard?.creditLimit || 0) + (mergeTargetCard?.creditLimit || 0);
  const mergeCombinedUsedDebt = resolveMergeBaselineDebt(mergeSourceCard, getCreditUsed)
    + resolveMergeBaselineDebt(mergeTargetCard, getCreditUsed);
  const mergeCombinedAvailableCredit = Math.max(0, mergeCombinedCreditLimit - mergeCombinedUsedDebt);

  const resetMergeModal = () => {
    setMergeSourceCard(null);
    setMergeTargetCardId('');
    setMergeCreditLimitInput('');
    setMergeDesiredDebtInput('');
  };

  const openMergeCreditCardsModal = (sourceCard: Account) => {
    const defaultTargetCard = creditCards.find((card) => (
      card.id !== sourceCard.id
      && sourceCard.bankAccountId != null
      && card.bankAccountId === sourceCard.bankAccountId
    ));
    if (!defaultTargetCard) {
      showToast.error('Necesitas al menos dos tarjetas de crédito del mismo banco para unificar');
      return;
    }
    setMergeSourceCard(sourceCard);
    setMergeTargetCardId(defaultTargetCard.id!);
    setMergeCreditLimitInput(((sourceCard.creditLimit || 0) + (defaultTargetCard.creditLimit || 0)).toString());
    setMergeDesiredDebtInput('');
  };

  const closeMergeCreditCardsModal = () => {
    if (!isMergingCreditCards) resetMergeModal();
  };

  const handleMergeTargetChange = (targetCardId: string) => {
    const nextTargetCard = creditCards.find((card) => card.id === targetCardId);
    setMergeTargetCardId(targetCardId);
    setMergeCreditLimitInput(((mergeSourceCard?.creditLimit || 0) + (nextTargetCard?.creditLimit || 0)).toString());
    setMergeDesiredDebtInput('');
  };

  const mergeCreditCards = async () => {
    if (!mergeSourceCard?.id || !mergeTargetCard?.id) return;
    try {
      setIsMergingCreditCards(true);
      const ok = await runCreditCardMerge({
        sourceCard: mergeSourceCard,
        targetCard: mergeTargetCard,
        limitInput: mergeCreditLimitInput,
        desiredDebtInput: mergeDesiredDebtInput,
        mergeCreditCardsDomain,
      });
      if (ok) resetMergeModal();
    } catch (error) {
      showToast.error(`Error unificando tarjetas: ${(error as Error).message || 'Error desconocido'}`);
    } finally {
      setIsMergingCreditCards(false);
    }
  };

  return {
    mergeSourceCard, mergeTargetCardId, mergeCreditLimitInput, mergeDesiredDebtInput,
    isMergingCreditCards, mergeCombinedCreditLimit, mergeCombinedUsedDebt,
    mergeCombinedAvailableCredit, setMergeCreditLimitInput, setMergeDesiredDebtInput,
    openMergeCreditCardsModal, closeMergeCreditCardsModal, handleMergeTargetChange, mergeCreditCards,
  };
}

function validateDeleteConfirmation(
  deleteConfirm: DeleteAccountConfirmState,
  account: Account,
  transactionCount: number
): boolean {
  if (deleteConfirm.confirmName.trim() !== account.name) {
    showToast.error('El nombre ingresado no coincide con el nombre de la cuenta');
    return false;
  }
  if (transactionCount > 0 && !deleteConfirm.confirmTransactions) {
    showToast.error('Debes confirmar que deseas eliminar las transacciones asociadas');
    return false;
  }
  return true;
}

export function useAccountsActions(params: UseAccountsActionsParams) {
  const {
    accounts, creditCards, getCreditUsed, getTransactionCountForAccount,
    deleteAccount, archiveAccount, unarchiveAccount, mergeCreditCardsDomain,
  } = params;
  const [deleteConfirm, setDeleteConfirm] = useState<DeleteAccountConfirmState | null>(null);
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);
  const isDeletingAccountRef = useRef(false);

  const merge = useMergeCreditCardsState({ creditCards, getCreditUsed, mergeCreditCardsDomain });

  const openDeleteConfirm = (account: Account) => {
    setDeleteConfirm({
      accountId: account.id!,
      name: account.name,
      confirmName: '',
      confirmTransactions: false,
    });
  };

  const handleDeleteAccount = async () => {
    if (!deleteConfirm || isDeletingAccountRef.current) return;
    const account = accounts.find((a) => a.id === deleteConfirm.accountId);
    if (!account) return;
    const transactionCount = getTransactionCountForAccount(deleteConfirm.accountId);
    if (!validateDeleteConfirmation(deleteConfirm, account, transactionCount)) return;

    isDeletingAccountRef.current = true;
    setIsDeletingAccount(true);
    try {
      await deleteAccount(deleteConfirm.accountId);
      setDeleteConfirm(null);
      const message = transactionCount > 0
        ? `Cuenta "${account.name}" eliminada junto con ${transactionCount} transacción${transactionCount !== 1 ? 'es' : ''}`
        : `Cuenta "${account.name}" eliminada correctamente`;
      showToast.success(message);
    } catch (error) {
      showToast.error(`Error: ${(error as Error).message || 'Error desconocido'}`);
    } finally {
      isDeletingAccountRef.current = false;
      setIsDeletingAccount(false);
    }
  };

  const handleArchiveAccount = async (account: Account) => {
    try {
      await archiveAccount(account.id!);
      showToast.success(`Cuenta "${account.name}" archivada`);
    } catch (error) {
      showToast.error(`Error: ${(error as Error).message || 'Error desconocido'}`);
    }
  };

  const handleUnarchiveAccount = async (account: Account) => {
    try {
      await unarchiveAccount(account.id!);
      showToast.success(`Cuenta "${account.name}" desarchivada`);
    } catch (error) {
      showToast.error(`Error: ${(error as Error).message || 'Error desconocido'}`);
    }
  };

  return {
    ...merge, deleteConfirm, setDeleteConfirm, isDeletingAccount,
    openDeleteConfirm, handleDeleteAccount, handleArchiveAccount, handleUnarchiveAccount,
  };
}
