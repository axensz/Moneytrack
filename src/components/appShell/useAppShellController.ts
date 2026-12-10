import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import toast from 'react-hot-toast';
import { createInitialTransaction } from '../../config/constants';
import { UI_TEXT, VIEW_SHORTCUTS } from '../../config/ui';
import { useNotificationContext } from '../../contexts/NotificationContext';
import { useAddTransaction } from '../../hooks/useAddTransaction';
import {
  useAccountDomain,
  useBeneficiaryDomain,
  useCategoryDomain,
  useFinanceStatus,
  useRecurringDomain,
  useTransactionDomain,
} from '../../hooks/useFinanceSelectors';
import { useGuestMigration } from '../../hooks/useGuestMigration';
import { useKeyboardShortcuts } from '../../hooks/useKeyboardShortcuts';
import { useViewRouting } from '../../hooks/useViewRouting';
import { useWelcomeModal } from '../../hooks/useWelcomeModal';
import { logoutFirebase } from '../../lib/firebase';
import { clearFirestorePersistence } from '../../lib/firebaseDb';
import type {
  DateRangePreset,
  FilterValue,
  NewTransaction,
  Transaction,
  ViewType,
} from '../../types/finance';
import { hasGuestData, readGuestData } from '../../utils/guestMigration';
import { clearGuestFinanceData } from '../../utils/localData';
import { logger } from '../../utils/logger';
import type { BudgetDraft } from '../views/budgets/BudgetsView';

function useAppLogout() {
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const { prepareForSignOut } = useNotificationContext();

  const handleLogout = useCallback(async () => {
    if (hasGuestData(readGuestData())) {
      const confirmed = window.confirm(
        'Tienes datos locales que aún no se han guardado en tu cuenta. '
        + 'Si cierras sesión se borrarán de este dispositivo y no podrás recuperarlos. '
        + '¿Quieres cerrar sesión de todos modos?',
      );
      if (!confirmed) return;
    }

    try {
      setIsLoggingOut(true);
      await prepareForSignOut();
      await logoutFirebase();
      clearGuestFinanceData();
      toast.success('Sesión cerrada correctamente');
      await new Promise(resolve => setTimeout(resolve, 800));
      await clearFirestorePersistence();
      window.location.reload();
    } catch (error) {
      logger.error('Error al cerrar sesión', error);
      toast.error('Error al cerrar sesión');
      setIsLoggingOut(false);
    }
  }, [prepareForSignOut]);

  return { isLoggingOut, handleLogout };
}

function useAppShellShortcuts(params: {
  accountsCount: number;
  setShowForm: (open: boolean) => void;
  setView: (view: ViewType) => void;
  setShowHelpModal: (open: boolean) => void;
  setShowCategoriesModal: (open: boolean) => void;
  setShowLedgerReconciliation: (open: boolean) => void;
  setIsAuthModalOpen: (open: boolean) => void;
  handleCloseForm: () => void;
}) {
  const {
    accountsCount,
    setShowForm,
    setView,
    setShowHelpModal,
    setShowCategoriesModal,
    setShowLedgerReconciliation,
    setIsAuthModalOpen,
    handleCloseForm,
  } = params;

  const shortcuts = useMemo(() => [
    {
      key: 'n',
      description: UI_TEXT.titles.newTransaction,
      action: () => {
        if (accountsCount > 0) {
          setShowForm(true);
          setView('transactions');
        }
      },
    },
    ...VIEW_SHORTCUTS.map(({ key, view: targetView, description }) => ({
      key,
      description,
      action: () => setView(targetView),
    })),
    { key: 'h', description: 'Abrir ayuda', action: () => setShowHelpModal(true) },
    {
      key: 'Escape',
      description: 'Cerrar modal',
      action: () => {
        handleCloseForm();
        setShowHelpModal(false);
        setShowCategoriesModal(false);
        setShowLedgerReconciliation(false);
        setIsAuthModalOpen(false);
      },
      preventDefault: false,
    },
  ], [
    accountsCount,
    handleCloseForm,
    setIsAuthModalOpen,
    setShowCategoriesModal,
    setShowForm,
    setShowHelpModal,
    setShowLedgerReconciliation,
    setView,
  ]);

  useKeyboardShortcuts(shortcuts, { enabled: true, announceShortcuts: true });
}

function useTransactionFormShell(params: {
  setShowWelcomeModal: (open: boolean) => void;
}) {
  const { setShowWelcomeModal } = params;
  const txDomain = useTransactionDomain();
  const { accounts, defaultAccount } = useAccountDomain();
  const { recurringPayments } = useRecurringDomain();

  const [showForm, setShowForm] = useState(false);
  const [batchCount, setBatchCount] = useState(0);
  const [filterCategory, setFilterCategory] = useState<FilterValue>('all');
  const [filterAccount, setFilterAccount] = useState<FilterValue>('all');
  const [dateRangePreset, setDateRangePreset] = useState<DateRangePreset>('this-month');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [newTransaction, setNewTransaction] = useState<NewTransaction>({
    ...createInitialTransaction(),
  });
  const newTransactionRef = useRef<NewTransaction>({ ...createInitialTransaction() });
  useEffect(() => { newTransactionRef.current = newTransaction; }, [newTransaction]);

  const handleCloseForm = useCallback(() => {
    setBatchCount(0);
    setNewTransaction({ ...createInitialTransaction(), accountId: defaultAccount?.id || '' });
    setShowForm(false);
  }, [defaultAccount?.id]);

  const { handleAddTransaction, handleAddAndContinue } = useAddTransaction({
    accounts,
    transactions: txDomain.balanceTransactions,
    balancesReady: txDomain.balancesReady,
    recurringPayments,
    defaultAccount: defaultAccount || null,
    addTransaction: txDomain.addTransaction,
    addCreditPaymentAtomic: txDomain.addCreditPaymentAtomic,
    addRecurringTransactionAtomic: txDomain.addRecurringTransactionAtomic,
    setNewTransaction,
    setShowForm,
    setShowWelcomeModal,
  });

  const handleSubmit = useCallback(() => {
    setBatchCount(0);
    handleAddTransaction(newTransactionRef.current);
  }, [handleAddTransaction]);

  const handleSubmitAndContinue = useCallback(async () => {
    const success = await handleAddAndContinue(newTransactionRef.current);
    if (success) setBatchCount(prev => prev + 1);
  }, [handleAddAndContinue]);

  const { restoreTransaction } = txDomain;
  const handleRestoreTransaction = useCallback(
    (transaction: Transaction) => restoreTransaction(transaction),
    [restoreTransaction],
  );

  return {
    transactions: txDomain.transactions,
    accounts,
    showForm,
    setShowForm,
    batchCount,
    filterCategory,
    setFilterCategory,
    filterAccount,
    setFilterAccount,
    dateRangePreset,
    setDateRangePreset,
    customStartDate,
    setCustomStartDate,
    customEndDate,
    setCustomEndDate,
    newTransaction,
    setNewTransaction,
    handleCloseForm,
    handleSubmit,
    handleSubmitAndContinue,
    handleRestoreTransaction,
  };
}

function useAppModalFlags() {
  const [showHelpModal, setShowHelpModal] = useState(false);
  const [showCategoriesModal, setShowCategoriesModal] = useState(false);
  const [showNotificationPreferences, setShowNotificationPreferences] = useState(false);
  const [showLedgerReconciliation, setShowLedgerReconciliation] = useState(false);
  const [showSettingsMenu, setShowSettingsMenu] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [pendingBudgetDraft, setPendingBudgetDraft] = useState<BudgetDraft | null>(null);

  return {
    showHelpModal, setShowHelpModal,
    showCategoriesModal, setShowCategoriesModal,
    showNotificationPreferences, setShowNotificationPreferences,
    showLedgerReconciliation, setShowLedgerReconciliation,
    showSettingsMenu, setShowSettingsMenu,
    showNotifications, setShowNotifications,
    pendingBudgetDraft, setPendingBudgetDraft,
  };
}

interface UseAppShellControllerParams {
  user: User | null;
  isOnline: boolean;
  onDataReady: (ready: boolean) => void;
  onViewChange: (view: ViewType) => void;
  setIsAuthModalOpen: (open: boolean) => void;
}

export function useAppShellController({
  user,
  isOnline,
  onDataReady,
  onViewChange,
  setIsAuthModalOpen,
}: UseAppShellControllerParams) {
  const { accounts } = useAccountDomain();
  const { categories, addCategory, deleteCategory } = useCategoryDomain();
  const {
    beneficiaries: transactionBeneficiaries,
    addBeneficiary: addTransactionBeneficiary,
    deleteBeneficiary: deleteTransactionBeneficiary,
  } = useBeneficiaryDomain();
  const { transactionsLoading, accountsLoading, firestoreError, retryLoad } = useFinanceStatus();
  const modals = useAppModalFlags();

  const { view, setView } = useViewRouting({ onViewChange });
  const { showWelcomeModal, handleDismissWelcomeModal, setShowWelcomeModal } = useWelcomeModal({
    mounted: true,
    authLoading: false,
    accountsLoading,
    accountsCount: accounts.length,
  });

  const formShell = useTransactionFormShell({ setShowWelcomeModal });
  const guestMigration = useGuestMigration(user?.uid ?? null);
  const { isLoggingOut, handleLogout } = useAppLogout();

  const wasOnlineRef = useRef(isOnline);
  useEffect(() => {
    if (!wasOnlineRef.current && isOnline) {
      toast.success('Conexión restablecida — ya puedes guardar cambios');
    }
    wasOnlineRef.current = isOnline;
  }, [isOnline]);

  useAppShellShortcuts({
    accountsCount: accounts.length,
    setShowForm: formShell.setShowForm,
    setView,
    setShowHelpModal: modals.setShowHelpModal,
    setShowCategoriesModal: modals.setShowCategoriesModal,
    setShowLedgerReconciliation: modals.setShowLedgerReconciliation,
    setIsAuthModalOpen,
    handleCloseForm: formShell.handleCloseForm,
  });

  const { setPendingBudgetDraft } = modals;
  const handleUseBudgetSuggestion = useCallback((category: string, suggestedLimit: number) => {
    setPendingBudgetDraft({ category, suggestedLimit });
    setView('budgets');
  }, [setPendingBudgetDraft, setView]);

  const handleBudgetDraftApplied = useCallback(
    () => setPendingBudgetDraft(null),
    [setPendingBudgetDraft],
  );
  const handleGoToAccounts = useCallback(() => {
    handleDismissWelcomeModal();
    setView('accounts');
  }, [handleDismissWelcomeModal, setView]);

  const isDataLoading = Boolean(user && (accountsLoading || transactionsLoading));
  useEffect(() => {
    onDataReady(!isDataLoading);
  }, [isDataLoading, onDataReady]);

  return {
    ...formShell,
    ...modals,
    categories, addCategory, deleteCategory,
    transactionBeneficiaries, addTransactionBeneficiary, deleteTransactionBeneficiary,
    transactionsLoading, accountsLoading, firestoreError, retryLoad,
    view, setView,
    showWelcomeModal, handleDismissWelcomeModal, handleGoToAccounts,
    handleUseBudgetSuggestion, handleBudgetDraftApplied,
    guestMigration, isLoggingOut, handleLogout,
  };
}
