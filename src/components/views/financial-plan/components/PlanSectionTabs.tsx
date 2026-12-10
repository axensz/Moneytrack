'use client';

import React, { useRef } from 'react';

export type FinancialPlanSectionTab = 'month' | 'diagnostics' | 'projection';

interface PlanSectionTabsProps {
  activeTab: FinancialPlanSectionTab;
  onSelectTab: (tab: FinancialPlanSectionTab) => void;
  diagnosticsAlertCount: number;
  hasLiquidityRisk: boolean;
}

const TAB_ITEMS: ReadonlyArray<{
  key: FinancialPlanSectionTab;
  label: string;
  mobileLabel: string;
}> = [
  { key: 'month', label: 'Plan del mes', mobileLabel: 'Mes' },
  { key: 'diagnostics', label: 'Diagnóstico', mobileLabel: 'Diagnóstico' },
  { key: 'projection', label: 'Proyección e IA', mobileLabel: 'Proyección' },
];

export const PlanSectionTabs: React.FC<PlanSectionTabsProps> = ({
  activeTab,
  onSelectTab,
  diagnosticsAlertCount,
  hasLiquidityRisk,
}) => {
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    const { key } = event;
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(key)) return;

    event.preventDefault();
    const nextIndex = key === 'Home'
      ? 0
      : key === 'End'
        ? TAB_ITEMS.length - 1
        : (index + (key === 'ArrowRight' ? 1 : -1) + TAB_ITEMS.length) % TAB_ITEMS.length;
    onSelectTab(TAB_ITEMS[nextIndex].key);
    requestAnimationFrame(() => tabRefs.current[nextIndex]?.focus());
  };

  return (
    <div
      role="tablist"
      aria-label="Secciones del plan financiero"
      className="flex items-center gap-1 sm:gap-6 border-b border-border"
    >
      {TAB_ITEMS.map((item, index) => {
        const isActive = activeTab === item.key;
        const showBadge = item.key === 'diagnostics' && diagnosticsAlertCount > 0;
        const badgeTone = hasLiquidityRisk
          ? 'bg-destructive-muted text-destructive'
          : 'bg-muted text-muted-foreground';

        return (
          <button
            key={item.key}
            ref={el => { tabRefs.current[index] = el; }}
            id={`financial-plan-tab-${item.key}`}
            type="button"
            role="tab"
            aria-selected={isActive}
            aria-controls={`financial-plan-panel-${item.key}`}
            tabIndex={isActive ? 0 : -1}
            onClick={() => onSelectTab(item.key)}
            onKeyDown={event => handleKeyDown(event, index)}
            className={`min-h-11 flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-2 sm:px-1 py-2.5 text-xs sm:text-sm font-semibold border-b-2 -mb-px transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
              isActive
                ? 'border-primary text-primary-on-surface'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            <span className="sm:hidden">{item.mobileLabel}</span>
            <span className="hidden sm:inline">{item.label}</span>
            {showBadge && (
              <span
                className={`inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] font-bold font-mono tabular-nums ${badgeTone}`}
              >
                {diagnosticsAlertCount}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
};
