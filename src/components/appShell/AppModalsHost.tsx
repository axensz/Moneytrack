import type { User } from 'firebase/auth';
import { Toaster } from 'react-hot-toast';
import { TOAST_CONFIG } from '../../config/constants';
import type { UseGuestMigrationResult } from '../../hooks/useGuestMigration';
import type { Categories } from '../../types/finance';
import { AuthModal } from '../modals/AuthModal';
import { CategoriesModal } from '../modals/CategoriesModal';
import { GeminiKeyModal } from '../modals/GeminiKeyModal';
import { GuestMigrationModal } from '../modals/GuestMigrationModal';
import { HelpModal } from '../modals/HelpModal';
import { LedgerReconciliationModal } from '../modals/LedgerReconciliationModal';
import { NotificationPreferencesModal } from '../modals/NotificationPreferencesModal';
import { WelcomeModal } from '../modals/WelcomeModal';

interface AppModalsHostProps {
  user: User | null;
  isAuthModalOpen: boolean;
  onCloseAuthModal: () => void;
  guestMigration: UseGuestMigrationResult;
  showWelcomeModal: boolean;
  onDismissWelcomeModal: () => void;
  onGoToAccounts: () => void;
  showHelpModal: boolean;
  onCloseHelpModal: () => void;
  showCategoriesModal: boolean;
  onCloseCategoriesModal: () => void;
  categories: Categories;
  addCategory: (type: 'expense' | 'income', name: string) => Promise<void>;
  deleteCategory: (type: 'expense' | 'income', name: string) => Promise<void>;
  beneficiaries: string[];
  addBeneficiary: (name: string) => Promise<void>;
  deleteBeneficiary: (name: string) => Promise<void>;
  showNotificationPreferences: boolean;
  onCloseNotificationPreferences: () => void;
  showLedgerReconciliation: boolean;
  onCloseLedgerReconciliation: () => void;
  showAISettingsModal: boolean;
  onCloseAISettingsModal: () => void;
}

export function AppModalsHost({
  user,
  isAuthModalOpen,
  onCloseAuthModal,
  guestMigration,
  showWelcomeModal,
  onDismissWelcomeModal,
  onGoToAccounts,
  showHelpModal,
  onCloseHelpModal,
  showCategoriesModal,
  onCloseCategoriesModal,
  categories,
  addCategory,
  deleteCategory,
  beneficiaries,
  addBeneficiary,
  deleteBeneficiary,
  showNotificationPreferences,
  onCloseNotificationPreferences,
  showLedgerReconciliation,
  onCloseLedgerReconciliation,
  showAISettingsModal,
  onCloseAISettingsModal,
}: AppModalsHostProps) {
  return (
    <>
      <Toaster
        position={TOAST_CONFIG.position}
        containerClassName="moneytrack-toast-host"
        containerStyle={TOAST_CONFIG.containerStyle}
        toastOptions={{
          duration: TOAST_CONFIG.duration,
          style: TOAST_CONFIG.style,
          success: TOAST_CONFIG.success,
          error: TOAST_CONFIG.error,
        }}
      />

      {isAuthModalOpen && <AuthModal isOpen={isAuthModalOpen} onClose={onCloseAuthModal} />}

      {guestMigration.showPrompt && (
        <GuestMigrationModal
          isOpen={guestMigration.showPrompt}
          counts={guestMigration.counts}
          isMigrating={guestMigration.isMigrating}
          hasError={guestMigration.hasError}
          onImport={guestMigration.runMigration}
          onDismiss={guestMigration.dismiss}
          onDiscard={guestMigration.discard}
        />
      )}

      {showWelcomeModal && !guestMigration.showPrompt && (
        <WelcomeModal
          isOpen={showWelcomeModal}
          onClose={onDismissWelcomeModal}
          onGoToAccounts={onGoToAccounts}
        />
      )}

      {showHelpModal && <HelpModal isOpen={showHelpModal} onClose={onCloseHelpModal} />}

      {showCategoriesModal && (
        <CategoriesModal
          isOpen={showCategoriesModal}
          onClose={onCloseCategoriesModal}
          categories={categories}
          addCategory={addCategory}
          deleteCategory={deleteCategory}
          beneficiaries={beneficiaries}
          addBeneficiary={addBeneficiary}
          deleteBeneficiary={deleteBeneficiary}
        />
      )}

      {showNotificationPreferences && (
        <NotificationPreferencesModal
          isOpen={showNotificationPreferences}
          onClose={onCloseNotificationPreferences}
        />
      )}

      {showLedgerReconciliation && (
        <LedgerReconciliationModal
          isOpen={showLedgerReconciliation}
          onClose={onCloseLedgerReconciliation}
          userId={user?.uid ?? null}
        />
      )}

      {showAISettingsModal && (
        <GeminiKeyModal isOpen={showAISettingsModal} onClose={onCloseAISettingsModal} />
      )}
    </>
  );
}
