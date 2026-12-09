'use client';

import { ShieldCheck } from 'lucide-react';
import { useUIPreferences } from '../../contexts/UIPreferencesContext';
import { useLedgerReconciliation } from '../../hooks/useLedgerReconciliation';
import { formatCurrency } from '../../utils/formatters';
import { BaseModal } from './BaseModal';
import {
  AccountReconciliationCard,
  ReconciliationIssuesSection,
  ReconciliationStatusBanner,
} from './reconciliation/ReconciliationSections';
import {
  ReconciliationFeedbackAlerts,
  ReconciliationSourceSection,
  RepairPlanPreviewSection,
} from './reconciliation/RepairPlanPreviewSection';
import { useReconciliationPlanController } from './reconciliation/useReconciliationPlanController';

interface LedgerReconciliationModalProps {
  isOpen: boolean;
  onClose: () => void;
  userId: string | null;
}

export function LedgerReconciliationModal({
  isOpen,
  onClose,
  userId,
}: LedgerReconciliationModalProps) {
  const { hideBalances } = useUIPreferences();
  const {
    report,
    transactions,
    status,
    refreshing,
    executing,
    error,
    refresh,
    executePlan,
  } = useLedgerReconciliation({ userId, isOpen });

  const plan = useReconciliationPlanController({ report, transactions, executePlan });
  const amount = (value: number) => (hideBalances ? '••••••' : formatCurrency(value));
  const canBuildPlans = Boolean(userId && report?.complete && status === 'ready');
  const canApplySelectedPlan = Boolean(
    userId
    && report?.complete
    && !executing
    && plan.selectedPlan
    && plan.confirmation === plan.selectedPlan.confirmationPhrase,
  );

  return (
    <BaseModal
      isOpen={isOpen}
      onClose={onClose}
      title="Integridad del libro"
      titleIcon={<ShieldCheck size={22} className="text-primary" aria-hidden="true" />}
      maxWidth="max-w-5xl"
      className="h-[min(92dvh,960px)]"
      scrollAreaClassName="flex h-full min-h-0 flex-col overflow-hidden"
      contentClassName="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6"
    >
      <div className="space-y-5">
        <ReconciliationStatusBanner
          status={status}
          error={error}
          onRetry={() => void refresh()}
        />

        {report && (
          <>
            <ReconciliationSourceSection
              report={report}
              refreshing={refreshing}
              executing={executing}
              onRefresh={() => void refresh()}
            />

            <ReconciliationIssuesSection
              issues={report.issues}
              hideBalances={hideBalances}
              canBuildPlans={canBuildPlans}
              onPrepareLinkRepair={plan.prepareLinkRepair}
              onPrepareRecurringRepair={plan.prepareRecurringRepair}
            />

            <section aria-labelledby="ledger-accounts-title">
              <h4 id="ledger-accounts-title" className="mb-3 font-semibold text-foreground">
                Ecuación por cuenta
              </h4>
              <div data-testid="ledger-account-grid" className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                {report.accounts.map(accountReport => (
                  <AccountReconciliationCard
                    key={accountReport.accountId}
                    accountReport={accountReport}
                    report={report}
                    amount={amount}
                    canBuildPlans={canBuildPlans}
                    onPreparePlan={plan.preparePlan}
                  />
                ))}
              </div>
            </section>

            {plan.selectedPlan && (
              <RepairPlanPreviewSection
                selectedPlan={plan.selectedPlan}
                hideBalances={hideBalances}
                confirmation={plan.confirmation}
                onConfirmationChange={plan.setConfirmation}
                canApply={canApplySelectedPlan}
                executing={executing}
                onCancel={plan.cancelPlan}
                onApply={() => void plan.applyPlan()}
              />
            )}

            <ReconciliationFeedbackAlerts
              planError={plan.planError}
              error={error}
              status={status}
              successMessage={plan.successMessage}
            />
          </>
        )}
      </div>
    </BaseModal>
  );
}
