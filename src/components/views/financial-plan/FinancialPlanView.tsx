'use client';

import React from 'react';
import { sectionTitle } from '../../../config/ui';
import { isGeminiConfigured } from '../../../lib/gemini';
import { ConfirmDialog } from '../../modals/ConfirmDialog';
import { PlanSkeleton } from './PlanSkeleton';
import { FinancialPlanAI } from './components/FinancialPlanAI';
import { PlanDistributionCard } from './components/PlanDistributionCard';
import { PlanHeroSpendingPanel } from './components/PlanHeroSpendingPanel';
import { PlanHeroSummary } from './components/PlanHeroSummary';
import { PlanIncomeEditor } from './components/PlanIncomeEditor';
import {
  PlanAccountInsightsCard,
  PlanRecurringForecastCard,
} from './components/PlanInsightsSections';
import {
  PlanMonthlyHistoryCard,
  PlanSavingsProjectionCard,
} from './components/PlanProjectionAndHistory';
import { ScoreBreakdownCard } from './components/PlanScoreCard';
import { PlanSectionTabs } from './components/PlanSectionTabs';
import { PlanInsufficientDataCard, PlanSetupCard } from './components/PlanSetupCard';
import { SalarySpendingPlanCard } from './components/SalarySpendingPlanCard';
import { useFinancialPlanViewState } from './hooks/useFinancialPlanViewState';

interface FinancialPlanViewProps {
  onUseBudgetSuggestion?: (category: string, suggestedLimit: number) => void;
}

type PlanState = ReturnType<typeof useFinancialPlanViewState>;

const MonthTabPanel: React.FC<{ state: PlanState }> = ({ state }) => {
  const { plan, planConfig } = state;
  if (!plan || !planConfig) return null;

  const hasForecast = plan.recurringForecast.items.length > 0;

  return (
    <div
      id="financial-plan-panel-month"
      role="tabpanel"
      aria-labelledby="financial-plan-tab-month"
      className="space-y-4"
    >
      <PlanHeroSpendingPanel
        plan={plan}
        displayAmount={state.displayAmount}
        onJumpToDiagnostics={() => state.setActiveSectionTab('diagnostics')}
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className={hasForecast ? 'lg:col-span-7' : 'lg:col-span-12'}>
          <SalarySpendingPlanCard
            variant="operational"
            salaryPlan={plan.salaryPlan}
            autoSyncBudgets={Boolean(planConfig.autoSyncBudgets)}
            syncDiff={state.budgetSyncDiff}
            isSyncing={state.isSyncingBudgets}
            isSavingAutoSync={state.isSavingAutoSync}
            displayAmount={state.displayAmount}
            onToggleAutoSync={nextEnabled => { void state.handleToggleAutoSyncBudgets(nextEnabled); }}
            onSyncNow={() => { void state.syncBudgetsNow(); }}
          />
        </div>

        {hasForecast && (
          <div className="lg:col-span-5">
            <PlanRecurringForecastCard
              forecast={plan.recurringForecast}
              displayAmount={state.displayAmount}
            />
          </div>
        )}
      </div>
    </div>
  );
};

const DiagnosticsTabPanel: React.FC<{ state: PlanState }> = ({ state }) => {
  const { plan, planConfig } = state;
  if (!plan || !planConfig) return null;

  const { liquidityRisks, topWantsLeakAccount, priorityCreditCard } = plan.accountInsights;
  const hasAccountInsights =
    liquidityRisks.length > 0
    || Boolean(topWantsLeakAccount)
    || Boolean(priorityCreditCard);

  return (
    <div
      id="financial-plan-panel-diagnostics"
      role="tabpanel"
      aria-labelledby="financial-plan-tab-diagnostics"
      className="space-y-4"
    >
      <div className={hasAccountInsights ? 'grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch' : ''}>
        <PlanDistributionCard
          plan={plan}
          declaredIncome={planConfig.declaredIncome}
          showIncomeEditor={state.showIncomeEditor}
          displayAmount={state.displayAmount}
          onApplyDetectedIncome={detected => { void state.handleApplyDetectedIncome(detected); }}
        />
        {hasAccountInsights && (
          <PlanAccountInsightsCard
            insights={plan.accountInsights}
            displayAmount={state.displayAmount}
          />
        )}
      </div>

      <ScoreBreakdownCard plan={plan} />
    </div>
  );
};

const ProjectionTabPanel: React.FC<{ state: PlanState }> = ({ state }) => {
  const { plan, planConfig } = state;
  if (!plan || !planConfig) return null;

  const showAI = isGeminiConfigured();
  const hasHistory = plan.months.length > 1;

  if (!showAI) {
    return (
      <div
        id="financial-plan-panel-projection"
        role="tabpanel"
        aria-labelledby="financial-plan-tab-projection"
        className={hasHistory ? 'grid grid-cols-1 lg:grid-cols-12 gap-4 items-start' : ''}
      >
        <div className={hasHistory ? 'lg:col-span-7' : ''}>
          <PlanSavingsProjectionCard
            plan={plan}
            displayAmount={state.displayAmount}
          />
        </div>
        {hasHistory && (
          <div className="lg:col-span-5">
            <PlanMonthlyHistoryCard
              months={plan.months}
              avgMonthlySavings={plan.avgMonthlySavings}
              displayAmount={state.displayAmount}
            />
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      id="financial-plan-panel-projection"
      role="tabpanel"
      aria-labelledby="financial-plan-tab-projection"
      className="space-y-4"
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <div className="lg:col-span-7 flex flex-col">
          <PlanSavingsProjectionCard
            plan={plan}
            displayAmount={state.displayAmount}
          />
        </div>
        <div className="lg:col-span-5 flex flex-col">
          <FinancialPlanAI plan={plan} config={planConfig} />
        </div>
      </div>

      {hasHistory && (
        <PlanMonthlyHistoryCard
          months={plan.months}
          avgMonthlySavings={plan.avgMonthlySavings}
          displayAmount={state.displayAmount}
        />
      )}
    </div>
  );
};

export const FinancialPlanView: React.FC<FinancialPlanViewProps> = () => {
  const state = useFinancialPlanViewState();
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
    <div className="space-y-4 animate-in fade-in slide-in-from-bottom-2 duration-300">
      <h2 id="view-heading-financial-plan" tabIndex={-1} className="sr-only">
        {sectionTitle('financial-plan')}
      </h2>

      {(state.planLoading || !state.balancesReady) ? (
        <PlanSkeleton />
      ) : (
        <div className="space-y-4">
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
              <PlanHeroSummary
                plan={plan}
                planMinimized={state.planMinimized}
                incomeEditor={incomeEditor}
                onToggleMinimized={() => state.setPlanMinimized(prev => !prev)}
                onOpenIncomeEditor={state.handleOpenIncomeEditor}
                onRequestClose={() => state.setShowCloseConfirm(true)}
                onJumpToDiagnostics={() => state.setActiveSectionTab('diagnostics')}
              />

              {!state.planMinimized && (
                <>
                  <PlanSectionTabs
                    activeTab={state.activeSectionTab}
                    onSelectTab={state.setActiveSectionTab}
                    diagnosticsAlertCount={state.diagnosticsAlertCount}
                    hasLiquidityRisk={state.hasLiquidityRisk}
                  />

                  {state.activeSectionTab === 'month' && <MonthTabPanel state={state} />}
                  {state.activeSectionTab === 'diagnostics' && <DiagnosticsTabPanel state={state} />}
                  {state.activeSectionTab === 'projection' && <ProjectionTabPanel state={state} />}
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
