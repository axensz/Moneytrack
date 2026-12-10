import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DeviceStatusCard } from '../../components/notifications/preferences/DeviceStatusCard';
import { BaseModal } from '../../components/modals/BaseModal';
import { PlanSetupCard } from '../../components/views/financial-plan/components/PlanSetupCard';
import { TransactionTypeSelector } from '../../components/shared/transactionForm/TransactionTypeAndTargetFields';
import { TokenBadge } from '../../components/chat/components/ChatMarkdown';
import { AccountReconciliationCard } from '../../components/modals/reconciliation/ReconciliationSections';
import { RepairPlanPreviewSection } from '../../components/modals/reconciliation/RepairPlanPreviewSection';
import { createGuestLedgerFallbackLock } from '../../utils/guestLedgerCore/guestLedgerLock';
import type { GuestLedgerStorage } from '../../utils/guestLedger';
import type { NewTransaction } from '../../types/finance';
import type {
  LedgerAccountReconciliation,
  LedgerReconciliationReport,
} from '../../utils/ledgerReconciliation';
import type { LedgerRepairPlan } from '../../utils/ledgerRepairPlans';

describe('M5 — defectos en módulos extraídos', () => {
  it('DeviceStatusCard muestra result.message en success de disable/time-zone en vez de texto fijo de push', () => {
    render(
      <DeviceStatusCard
        state={{ kind: 'active', accountScope: 'u1', timeZone: 'America/Bogota' }}
        pendingAction={null}
        result={{ kind: 'success', action: 'disable', message: 'Notificaciones desactivadas en este dispositivo.' }}
        storedTimeZone="America/Bogota"
        onActivate={vi.fn()}
        onDisable={vi.fn()}
        onSendTest={vi.fn()}
        onUpdateTimeZone={vi.fn()}
        onReconcile={vi.fn()}
      />,
    );

    expect(screen.getByText('Notificaciones desactivadas en este dispositivo.')).toBeInTheDocument();
    expect(screen.queryByText(/Aceptada por el servicio push/i)).toBeNull();
  });

  it('guestLedgerLock limpia el registro choosing:true si storage.setItem lanza QuotaExceededError', async () => {
    const store = new Map<string, string>();
    let setCalls = 0;
    const storage: GuestLedgerStorage = {
      get length() { return store.size; },
      key: (idx) => Array.from(store.keys())[idx] ?? null,
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => {
        setCalls += 1;
        if (setCalls === 2) throw new Error('QuotaExceededError');
        store.set(k, v);
      },
      removeItem: (k) => { store.delete(k); },
    };

    const lock = createGuestLedgerFallbackLock(storage, { leaseMs: 30_000 });
    await expect(lock(async () => 'never')).rejects.toThrow('QuotaExceededError');
    expect(store.size).toBe(0);
  });
});

describe('M6 — accesibilidad WCAG 2.1 AA, semántica HTML y contraste', () => {
  it('PlanSetupCard asocia labels htmlFor/id con sus inputs', () => {
    render(
      <PlanSetupCard
        showSetup
        setupForm={{ startMonth: '2026-06', income: '3000000' }}
        onShowSetup={vi.fn()}
        onCancelSetup={vi.fn()}
        onChangeSetupForm={vi.fn()}
        onSubmitSetup={vi.fn()}
      />,
    );

    expect(screen.getByLabelText('Analizar desde')).toHaveValue('2026-06');
    expect(screen.getByLabelText('Ingreso mensual')).toBeInTheDocument();
  });

  it('TransactionTypeSelector expone aria-pressed en cada botón de tipo', () => {
    const tx: NewTransaction = {
      type: 'expense',
      amount: '',
      category: '',
      description: '',
      date: '2026-06-01',
      paid: true,
      accountId: 'acc-1',
      toAccountId: '',
      hasInterest: false,
      installments: 1,
    };
    render(
      <TransactionTypeSelector
        newTransaction={tx}
        setNewTransaction={vi.fn()}
        isCreditCard={false}
      />,
    );

    const buttons = screen.getAllByRole('button');
    expect(buttons[0]).toHaveAttribute('aria-pressed', 'true');
    expect(buttons[1]).toHaveAttribute('aria-pressed', 'false');
    expect(buttons[2]).toHaveAttribute('aria-pressed', 'false');
  });

  it('TokenBadge declara type="button" y alterna aria-expanded', () => {
    render(
      <TokenBadge tokenUsage={{ promptTokens: 100, responseTokens: 50, totalTokens: 150 }} />,
    );

    const btn = screen.getByRole('button', { name: /Ver uso de tokens/i });
    expect(btn).toHaveAttribute('type', 'button');
    expect(btn).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(btn);
    expect(btn).toHaveAttribute('aria-expanded', 'true');
  });

  it('AccountReconciliationCard envuelve <dt>/<dd> en <dl> y RepairPlanPreviewSection usa bg-primary-solid', () => {
    const accountReport: LedgerAccountReconciliation = {
      accountId: 'acc-1',
      accountName: 'Bancolombia',
      accountType: 'savings',
      status: 'ok',
      initialBalance: 100_000,
      paidIncome: 50_000,
      paidExpense: 20_000,
      incomingTransfers: 0,
      outgoingTransfers: 0,
      calculatedBalance: 130_000,
      movements: [],
      pendingRows: [],
      crossingZeroTransactionIds: [],
      issueIds: [],
      creditAuthority: undefined,
    };
    const report = {
      fingerprint: 'fp-1',
      authorityReady: true,
      validTransactionCount: 0,
      invalidTransactionCount: 0,
      accounts: [accountReport],
      issues: [],
      hasActionableIssues: false,
      summary: { totalAccounts: 1, okAccounts: 1, issueCount: 0 },
    } as unknown as LedgerReconciliationReport;

    const { container } = render(
      <AccountReconciliationCard
        accountReport={accountReport}
        report={report}
        amount={v => `$${v}`}
        canBuildPlans={false}
        onPreparePlan={vi.fn()}
      />,
    );

    const dtElements = container.querySelectorAll('dt');
    expect(dtElements.length).toBeGreaterThan(0);
    dtElements.forEach(dt => {
      expect(dt.closest('dl')).not.toBeNull();
    });

    const selectedPlan = {
      kind: 'asset-adjustment',
      title: 'Ajuste de saldo',
      confirmationPhrase: 'CONFIRMAR',
      riskSummary: 'Resumen de prueba',
      before: { balance: 0 },
      after: { balance: 100 },
    } as unknown as LedgerRepairPlan;

    render(
      <RepairPlanPreviewSection
        selectedPlan={selectedPlan}
        hideBalances={false}
        confirmation="CONFIRMAR"
        canApply
        executing={false}
        onConfirmationChange={vi.fn()}
        onCancel={vi.fn()}
        onApply={vi.fn()}
      />,
    );

    const applyBtn = screen.getByRole('button', { name: /Aplicar plan confirmado/i });
    expect(applyBtn.className).toContain('bg-primary-solid');
  });

  it('BaseModal montado persistentemente (isOpen false -> true) mueve el foco al diálogo al abrirse', async () => {
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => {
      cb(0);
      return 0;
    });

    try {
      const trigger = document.createElement('button');
      trigger.textContent = 'Abrir modal';
      document.body.appendChild(trigger);
      trigger.focus();

      const { rerender } = render(
        <BaseModal isOpen={false} onClose={vi.fn()} title="Modal persistente">
          <button type="button">Acción interna</button>
        </BaseModal>,
      );

      rerender(
        <BaseModal isOpen onClose={vi.fn()} title="Modal persistente">
          <button type="button">Acción interna</button>
        </BaseModal>,
      );

      const dialog = screen.getByRole('dialog', { name: 'Modal persistente' });
      expect(dialog.contains(document.activeElement)).toBe(true);
      trigger.remove();
    } finally {
      rafSpy.mockRestore();
    }
  });
});
