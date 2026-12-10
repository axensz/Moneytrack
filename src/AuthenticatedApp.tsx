'use client';

import React, { lazy, Suspense, useCallback, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { AppModalsHost } from './components/appShell/AppModalsHost';
import { useAppShellController } from './components/appShell/useAppShellController';
import { AssistantLauncher } from './components/chat/AssistantLauncher';
import { FinanceNotificationBridge } from './components/layout/FinanceNotificationBridge';
import { FinanceViewRouter } from './components/layout/FinanceViewRouter';
import { FirestoreErrorBanner } from './components/layout/FirestoreErrorBanner';
import { Header } from './components/layout/Header';
import { LoadingScreen } from './components/layout/LoadingScreen';
import { MobileNavigation } from './components/layout/MobileNavigation';
import { TabNavigation } from './components/layout/TabNavigation';
import { OnboardingChecklist } from './components/onboarding/OnboardingChecklist';
import { InstallPrompt } from './components/pwa/InstallPrompt';
import { OfflineIndicator } from './components/pwa/OfflineIndicator';
import { TransactionForm } from './components/shared';
import { TransactionsView } from './components/views/transactions';
import { FinanceProvider } from './contexts/FinanceContext';
import { FirestoreProvider } from './contexts/FirestoreContext';
import { GeminiKeyProvider, useGeminiKey } from './contexts/GeminiKeyContext';
import { NotificationProvider } from './contexts/NotificationContext';
import { UIPreferencesProvider } from './contexts/UIPreferencesContext';
import { useViewTransitionFocus } from './hooks/useViewTransitionFocus';
import type { ViewType } from './types/finance';

const AIChatBot = lazy(() =>
  import('./components/chat/AIChatBot').then(m => ({ default: m.AIChatBot })),
);

export const AuthenticatedApp = ({
  user,
  isOnline,
  onDataReady,
  hidden,
}: {
  user: User | null;
  isOnline: boolean;
  onDataReady: (ready: boolean) => void;
  hidden: boolean;
}) => (
  <div style={{ display: hidden ? 'none' : undefined }}>
    <FirestoreProvider userId={user?.uid || null}>
      <UIPreferencesProvider>
        <GeminiKeyProvider userId={user?.uid || null}>
          <FinanceProvider userId={user?.uid || null}>
            <NotificationProvider userId={user?.uid || null}>
              <FinanceTrackerContent user={user} isOnline={isOnline} onDataReady={onDataReady} />
            </NotificationProvider>
          </FinanceProvider>
        </GeminiKeyProvider>
      </UIPreferencesProvider>
    </FirestoreProvider>
  </div>
);

function AppMainWorkspace({
  userId,
  isOnline,
  shell,
  onViewMounted,
}: {
  userId: string | null;
  isOnline: boolean;
  shell: ReturnType<typeof useAppShellController>;
  onViewMounted: (mountedView: ViewType) => void;
}) {
  return (
    <div className="w-full px-3 sm:px-4 md:px-6 lg:px-8 py-3 sm:py-4 md:py-5 pb-24 sm:pb-6">
      <div className="max-w-7xl mx-auto">
        <OnboardingChecklist
          hasAccounts={shell.accounts.length > 0}
          hasTransactions={shell.transactions.length > 0}
          onGoToAccounts={() => shell.setView('accounts')}
          onAddTransaction={() => { shell.setView('transactions'); shell.setShowForm(true); }}
        />
        {shell.firestoreError && (
          <FirestoreErrorBanner error={shell.firestoreError} onRetry={shell.retryLoad} isOnline={isOnline} />
        )}

        <TabNavigation view={shell.view} setView={shell.setView} />

        <FinanceViewRouter
          view={shell.view}
          userId={userId}
          transactionsPanel={(
            <>
              <TransactionForm
                isOpen={shell.showForm}
                newTransaction={shell.newTransaction}
                setNewTransaction={shell.setNewTransaction}
                onSubmit={shell.handleSubmit}
                onSubmitAndContinue={shell.handleSubmitAndContinue}
                onCancel={shell.handleCloseForm}
                batchCount={shell.batchCount}
              />
              <TransactionsView
                userId={userId}
                isOnline={isOnline}
                showForm={shell.showForm}
                setShowForm={shell.setShowForm}
                filterCategory={shell.filterCategory}
                setFilterCategory={shell.setFilterCategory}
                filterAccount={shell.filterAccount}
                setFilterAccount={shell.setFilterAccount}
                dateRangePreset={shell.dateRangePreset}
                setDateRangePreset={shell.setDateRangePreset}
                customStartDate={shell.customStartDate}
                setCustomStartDate={shell.setCustomStartDate}
                customEndDate={shell.customEndDate}
                setCustomEndDate={shell.setCustomEndDate}
                loading={shell.transactionsLoading || shell.accountsLoading}
                onRestore={shell.handleRestoreTransaction}
                onGoToAccounts={() => shell.setView('accounts')}
              />
            </>
          )}
          pendingBudgetDraft={shell.pendingBudgetDraft}
          onBudgetDraftApplied={shell.handleBudgetDraftApplied}
          onGoToTransactions={() => shell.setView('transactions')}
          onOpenFinancialPlan={() => shell.setView('financial-plan')}
          onUseBudgetSuggestion={shell.handleUseBudgetSuggestion}
          onViewMounted={onViewMounted}
        />
      </div>
    </div>
  );
}

const FinanceTrackerContent = ({
  user,
  isOnline,
  onDataReady,
}: {
  user: User | null;
  isOnline: boolean;
  onDataReady: (ready: boolean) => void;
}) => {
  const { isConfigured: aiKeyConfigured, hasConsent: aiHasConsent } = useGeminiKey();
  const aiReady = Boolean(user && aiKeyConfigured && aiHasConsent);
  const aiAuthPending = aiKeyConfigured && !aiHasConsent;
  const userId = user?.uid ?? null;

  const { scrollContainerRef, handleViewChange, handleViewMounted, focusMainContent } =
    useViewTransitionFocus();

  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [showAISettingsModal, setShowAISettingsModal] = useState(false);
  const [isAssistantOpen, setIsAssistantOpen] = useState(false);
  const [hasMountedAssistant, setHasMountedAssistant] = useState(false);
  const assistantTriggerRef = useRef<HTMLButtonElement | null>(null);

  const handleOpenAssistant = useCallback((returnFocusTo: HTMLButtonElement) => {
    assistantTriggerRef.current = returnFocusTo;
    setHasMountedAssistant(true);
    setIsAssistantOpen(true);
  }, []);

  const assistantLabel = !user
    ? 'Inicia sesión para usar el asistente IA'
    : aiReady ? 'Abrir asistente IA' : 'Activar asistente IA';

  const activateAssistant = useCallback((trigger: HTMLButtonElement) => {
    if (!user) setIsAuthModalOpen(true);
    else if (!aiReady) setShowAISettingsModal(true);
    else handleOpenAssistant(trigger);
  }, [aiReady, handleOpenAssistant, user]);

  const shell = useAppShellController({
    user, isOnline, onDataReady, onViewChange: handleViewChange, setIsAuthModalOpen,
  });

  if (shell.isLoggingOut) {
    return <LoadingScreen message="Cerrando sesión..." variant="logout" />;
  }

  return (
    <div className="flex flex-col h-dvh w-full min-w-0 overflow-x-hidden bg-background bg-gradient-to-br from-violet-50/30 via-purple-50/20 to-fuchsia-50/10 dark:from-gray-900 dark:via-gray-800 dark:to-gray-900">
      <OfflineIndicator />
      <InstallPrompt variant="banner" />
      <FinanceNotificationBridge userId={userId} />
      <MobileNavigation view={shell.view} setView={shell.setView} scrollContainerRef={scrollContainerRef} />

      <AppModalsHost
        user={user}
        isAuthModalOpen={isAuthModalOpen}
        onCloseAuthModal={() => setIsAuthModalOpen(false)}
        guestMigration={shell.guestMigration}
        showWelcomeModal={shell.showWelcomeModal}
        onDismissWelcomeModal={shell.handleDismissWelcomeModal}
        onGoToAccounts={shell.handleGoToAccounts}
        showHelpModal={shell.showHelpModal}
        onCloseHelpModal={() => shell.setShowHelpModal(false)}
        showCategoriesModal={shell.showCategoriesModal}
        onCloseCategoriesModal={() => shell.setShowCategoriesModal(false)}
        categories={shell.categories}
        addCategory={shell.addCategory}
        deleteCategory={shell.deleteCategory}
        beneficiaries={shell.transactionBeneficiaries}
        addBeneficiary={shell.addTransactionBeneficiary}
        deleteBeneficiary={shell.deleteTransactionBeneficiary}
        showNotificationPreferences={shell.showNotificationPreferences}
        onCloseNotificationPreferences={() => shell.setShowNotificationPreferences(false)}
        showLedgerReconciliation={shell.showLedgerReconciliation}
        onCloseLedgerReconciliation={() => shell.setShowLedgerReconciliation(false)}
        showAISettingsModal={showAISettingsModal}
        onCloseAISettingsModal={() => setShowAISettingsModal(false)}
      />

      <a
        className="skip-link"
        href="#main-content"
        onClick={event => {
          event.preventDefault();
          focusMainContent();
        }}
      >
        Saltar al contenido principal
      </a>

      <Header
        user={user}
        setIsAuthModalOpen={setIsAuthModalOpen}
        showSettingsMenu={shell.showSettingsMenu}
        setShowSettingsMenu={shell.setShowSettingsMenu}
        showNotifications={shell.showNotifications}
        setShowNotifications={shell.setShowNotifications}
        onOpenHelp={() => shell.setShowHelpModal(true)}
        onOpenCategories={() => shell.setShowCategoriesModal(true)}
        onOpenNotificationPreferences={() => shell.setShowNotificationPreferences(true)}
        onOpenLedgerReconciliation={() => shell.setShowLedgerReconciliation(true)}
        onOpenAISettings={() => setShowAISettingsModal(true)}
        onGoToTransactions={() => shell.setView('transactions')}
        onLogout={shell.handleLogout}
      />

      <div className="relative flex flex-col flex-1 min-h-0 min-w-0">
        <main id="main-content" ref={scrollContainerRef} tabIndex={-1} className="flex-1 min-h-0 overflow-auto">
          <AppMainWorkspace userId={userId} isOnline={isOnline} shell={shell} onViewMounted={handleViewMounted} />
        </main>

        <AssistantLauncher
          label={assistantLabel}
          isOpen={isAssistantOpen}
          isPending={aiAuthPending}
          onActivate={activateAssistant}
        />

        {hasMountedAssistant && aiReady && (
          <Suspense fallback={null}>
            <AIChatBot
              isOpen={isAssistantOpen}
              userId={userId}
              onClose={() => setIsAssistantOpen(false)}
              returnFocusRef={assistantTriggerRef}
            />
          </Suspense>
        )}
      </div>
    </div>
  );
};
