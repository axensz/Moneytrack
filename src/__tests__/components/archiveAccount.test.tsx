import React, { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { Account, NewTransaction } from '@/types/finance';

// ──────────────────────────────────────────────────────────────────────────
// Suite 1: el selector de cuenta del formulario de transacciones EXCLUYE las
// cuentas archivadas al crear, pero conserva la que ya está seleccionada.
// ──────────────────────────────────────────────────────────────────────────

const txMocks = vi.hoisted(() => ({
  accounts: [] as Account[],
  defaultAccount: null as Account | null,
}));

vi.mock('@/hooks/useFinanceSelectors', () => ({
  useAccountDomain: () => ({
    accounts: txMocks.accounts,
    defaultAccount: txMocks.defaultAccount,
  }),
  useTransactionDomain: () => ({ transactions: [], balanceTransactions: [] }),
  useCategoryDomain: () => ({
    categories: { expense: ['Alimentación'], income: ['Salario'] },
  }),
  useBeneficiaryDomain: () => ({ beneficiaries: [] }),
  useRecurringDomain: () => ({ recurringPayments: [] }),
}));

import { TransactionForm } from '@/components/shared/TransactionForm';
import { DebtAccountDialog } from '@/components/views/debts/components/DebtAccountDialog';
import { PaymentFormModal } from '@/components/views/recurring/components/PaymentFormModal';
import { MarkPaidModal } from '@/components/views/recurring/components/MarkPaidModal';
import type { Debt, RecurringPayment } from '@/types/finance';

const activeAccount: Account = {
  id: 'activa',
  name: 'Bancolombia',
  type: 'savings',
  initialBalance: 0,
  isDefault: true,
};

const archivedAccount: Account = {
  id: 'gold',
  name: 'Gold',
  type: 'credit',
  initialBalance: 0,
  isDefault: false,
  creditLimit: 1_000_000,
  usedCredit: 0,
  archived: true,
  archivedAt: new Date('2026-01-01'),
};

const baseTransaction: NewTransaction = {
  type: 'expense',
  amount: '',
  category: '',
  description: '',
  date: '2026-07-09',
  paid: true,
  accountId: 'activa',
  toAccountId: '',
  beneficiary: '',
  hasInterest: false,
  installments: 1,
  currency: 'COP',
  exchangeRate: '',
};

function TxHarness({ accountId = 'activa' }: { accountId?: string }) {
  const [newTransaction, setNewTransaction] = useState<NewTransaction>({
    ...baseTransaction,
    accountId,
  });
  return (
    <TransactionForm
      isOpen
      newTransaction={newTransaction}
      setNewTransaction={setNewTransaction}
      onSubmit={() => {}}
      onCancel={() => {}}
    />
  );
}

describe('TransactionForm — las cuentas archivadas no son seleccionables al crear', () => {
  beforeEach(() => {
    txMocks.accounts = [activeAccount, archivedAccount];
    txMocks.defaultAccount = activeAccount;
  });

  it('el selector de cuenta omite la cuenta archivada', () => {
    render(<TxHarness />);
    const select = screen.getByLabelText('Cuenta') as HTMLSelectElement;
    const options = within(select).getAllByRole('option').map(o => o.textContent?.trim());
    expect(options.some(label => label?.includes('Bancolombia'))).toBe(true);
    expect(options.some(label => label?.includes('Gold'))).toBe(false);
  });

  it('conserva la cuenta archivada si la transacción ya apunta a ella (edición histórica)', () => {
    render(<TxHarness accountId="gold" />);
    const select = screen.getByLabelText('Cuenta') as HTMLSelectElement;
    const options = within(select).getAllByRole('option').map(o => o.textContent?.trim());
    // Al estar seleccionada, la cuenta archivada sigue visible para no romper el movimiento.
    expect(options.some(label => label?.includes('Gold'))).toBe(true);
  });
});

describe('Selectores secundarios — omiten cuentas archivadas', () => {
  const sampleDebt: Debt = {
    id: 'debt-1',
    personName: 'Isabella',
    type: 'lent',
    originalAmount: 500_000,
    remainingAmount: 500_000,
    accountId: 'activa',
    isSettled: false,
    createdAt: new Date('2026-06-01'),
  };

  const sampleRecurring: RecurringPayment = {
    id: 'rp-1',
    name: 'Gym',
    amount: 85_000,
    category: 'Salud',
    accountId: 'activa',
    dueDay: 15,
    frequency: 'monthly',
    isActive: true,
    createdAt: new Date('2026-06-01'),
  };

  it('DebtAccountDialog omite cuentas archivadas no asignadas', () => {
    render(
      <DebtAccountDialog
        isOpen
        debt={sampleDebt}
        accounts={[activeAccount, archivedAccount]}
        onClose={() => {}}
        onSubmit={async () => {}}
      />,
    );
    const select = screen.getByLabelText('Cuenta asociada') as HTMLSelectElement;
    const labels = within(select).getAllByRole('option').map(o => o.textContent?.trim());
    expect(labels.some(l => l?.includes('Bancolombia'))).toBe(true);
    expect(labels.some(l => l?.includes('Gold'))).toBe(false);
  });

  it('PaymentFormModal omite cuentas archivadas al crear un pago periódico', () => {
    render(
      <PaymentFormModal
        isOpen
        editingPayment={null}
        accounts={[activeAccount, archivedAccount]}
        categories={['Salud', 'Servicios']}
        onClose={() => {}}
        onSubmit={async () => {}}
      />,
    );
    const select = screen.getByLabelText('Cuenta preferida (opcional)') as HTMLSelectElement;
    const labels = within(select).getAllByRole('option').map(o => o.textContent?.trim());
    expect(labels.some(l => l?.includes('Bancolombia'))).toBe(true);
    expect(labels.some(l => l?.includes('Gold'))).toBe(false);
  });

  it('MarkPaidModal solo muestra cuentas activas al registrar un pago periódico', () => {
    render(
      <MarkPaidModal
        isOpen
        payment={{ ...sampleRecurring, accountId: 'gold' }}
        accounts={[activeAccount, archivedAccount]}
        transactions={[]}
        defaultAccountId="activa"
        formatCurrency={n => `$${n}`}
        onClose={() => {}}
        onRegister={async () => {}}
        onLinkExisting={async () => {}}
      />,
    );
    fireEvent.click(screen.getByText('Registrar pago ahora'));
    const select = screen.getByLabelText('¿Desde qué cuenta pagaste?') as HTMLSelectElement;
    const labels = within(select).getAllByRole('option').map(o => o.textContent?.trim());
    expect(labels.some(l => l?.includes('Bancolombia'))).toBe(true);
    expect(labels.some(l => l?.includes('Gold'))).toBe(false);
    expect(select.value).toBe('activa');
    expect(
      screen.getByText(/La cuenta preferida anterior está archivada/i),
    ).toBeInTheDocument();
  });
});
