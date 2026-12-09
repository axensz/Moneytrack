'use client';

import React from 'react';
import { sectionTitle } from '../../../config/ui';
import { isGeminiConfigured } from '../../../lib/gemini';
import { ConfirmDialog } from '../../modals/ConfirmDialog';
import { PlanSkeleton } from './PlanSkeleton';
import { FinancialPlanAI } from './components/FinancialPlanAI';
import { PlanDistributionCard } from './components/PlanDistributionCard';
import { PlanIncomeEditor } from './components/PlanIncomeEditor';
import {
  PlanAccountInsightsCard,
  PlanDetectedSubscriptionsCard,
  PlanRecommendedActionsCard,
  PlanRecurringForecastCard,
} from './components/PlanInsightsSections';
import {
  PlanMonthlyHistoryCard,
  PlanSavingsProjectionCard,
} from './components/PlanProjectionAndHistory';
import { PlanScoreCard } from './components/PlanScoreCard';
import { PlanInsufficientDataCard, PlanSetupCard } from './components/PlanSetupCard';
import { SalarySpendingPlanCard } from './components/SalarySpendingPlanCard';
import { useFinancialPlanViewState } from './hooks/useFinancialPlanViewState';

interface FinancialPlanViewProps {
  onUseBudgetSuggestion?: (category: string, suggestedLimit: number) => void;
}

export const FinancialPlanView: React.FC<FinancialPlanViewProps> = ({ onUseBudgetSuggestion }) => {
  const state = useFinancialPlanViewState(onUseBudgetSuggestion);
  const { planConfig, plan } = state;

  const incomeEditor = state.showIncomeEditor && planConfig ? (
    <PlanIncomeEditor
      incomeEdit={state.incomeEdit}
      paydayEdit={state.paydayEdit}
      inferredPayday={plan?.salaryPlan.typicalPayday}
      onIncomeChange={state.setIncomeEdit}
      onPaydayChange={state.setPaydayEdit}
      onSubmit={() => { void state.handleIncomeUpdate(); }}
      onCancel={() => state.setShowIncomeEditor(false)}
    />
  ) : null;

  return (
    <div className="space-y-4 animate-in fade-in slide-in-from-bottom-2 duration-500">
      <h2 id="view-heading-financial-plan" tabIndex={-1} className="sr-only">
        {sectionTitle('financial-plan')}
      </h2>

      {(state.planLoading || !state.balancesReady) ? (
        <PlanSkeleton />
      ) : (
        <div className="space-y-4 animate-in fade-in duration-300">
          {!planConfig ? (
            <PlanSetupCard
              showSetup={state.showSetup}
              setupForm={state.setupForm}
              onShowSetup={() => state.setShowSetup(true)}
              onCancelSetup={() => state.setShowSetup(false)}
              onChangeSetupForm={state.setSetupForm}
              onSubmitSetup={() => { void state.handleSetupSubmit(); }}
            />
          ) : plan ? (
            <>
              <PlanScoreCard
                plan={plan}
                planMinimized={state.planMinimized}
                displayAmount={state.displayAmount}
                onToggleMinimized={() => state.setPlanMinimized(prev => !prev)}
                onRequestClose={() => state.setShowCloseConfirm(true)}
              />

              {!state.planMinimized && (
                <>
                  <SalarySpendingPlanCard
                    salaryPlan={plan.salaryPlan}
                    autoSyncBudgets={Boolean(planConfig.autoSyncBudgets)}
                    syncDiff={state.budgetSyncDiff}
                    isSyncing={state.isSyncingBudgets}
                    isSavingAutoSync={state.isSavingAutoSync}
                    displayAmount={state.displayAmount}
                    onToggleAutoSync={nextEnabled => { void state.handleToggleAutoSyncBudgets(nextEnabled); }}
                    onSyncNow={() => { void state.syncBudgetsNow(); }}
                  />

                  <PlanDistributionCard
                    plan={plan}
                    declaredIncome={planConfig.declaredIncome}
                    showIncomeEditor={state.showIncomeEditor}
                    incomeEditor={incomeEditor}
                    displayAmount={state.displayAmount}
                    onOpenIncomeEditor={state.handleOpenIncomeEditor}
                    onApplyDetectedIncome={detected => { void state.handleApplyDetectedIncome(detected); }}
                  />

                  <PlanRecurringForecastCard
                    forecast={plan.recurringForecast}
                    displayAmount={state.displayAmount}
                  />

                  <PlanAccountInsightsCard
                    insights={plan.accountInsights}
                    displayAmount={state.displayAmount}
                  />

                  <PlanDetectedSubscriptionsCard
                    subscriptions={plan.detectedSubscriptions}
                    displayAmount={state.displayAmount}
                  />

                  <PlanRecommendedActionsCard
                    salaryActions={state.salaryActions}
                    recommendations={state.visibleRecommendations}
                    displayAmount={state.displayAmount}
                    onUseRecommendation={state.handleUseRecommendation}
                  />

                  <PlanSavingsProjectionCard
                    plan={plan}
                    displayAmount={state.displayAmount}
                  />

                  <PlanMonthlyHistoryCard
                    months={plan.months}
                    avgMonthlySavings={plan.avgMonthlySavings}
                    displayAmount={state.displayAmount}
                  />

                  {isGeminiConfigured() && (
                    <FinancialPlanAI plan={plan} config={planConfig} />
                  )}
                </>
              )}
            </>
          ) : (
            <PlanInsufficientDataCard
              startMonth={planConfig.startMonth}
              planEmptyState={state.planEmptyState}
              incomeEditor={incomeEditor}
              onOpenIncomeEditor={state.handleOpenIncomeEditor}
              onRequestReconfigure={() => state.setShowCloseConfirm(true)}
            />
          )}
        </div>
      )}

      <ConfirmDialog
        isOpen={state.showCloseConfirm}
        title="¿Cerrar plan financiero?"
        message="Se eliminará tu configuración guardada. Podrás iniciar uno nuevo en cualquier momento."
        confirmLabel="Cerrar plan"
        onConfirm={() => { void state.handleClosePlan(); }}
        onClose={() => state.setShowCloseConfirm(false)}
      />
    </div>
  );
};
