import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useSubscriptionState } from '../../hooks/firestore/subscriptions/useSubscriptionState';
import { useAccounts } from '../../hooks/useAccounts';
import type { Account, Transaction } from '../../types/finance';

const firestoreMockState = {
  accounts: [
    {
      id: 'acc-1',
      name: 'Principal',
      type: 'savings',
      initialBalance: 100_000,
      isDefault: true,
    } as Account,
    {
      id: 'acc-2',
      name: 'Secundaria',
      type: 'savings',
      initialBalance: 50_000,
      isDefault: false,
    } as Account,
  ],
  loading: false,
  addAccount: vi.fn().mockResolvedValue('acc-new'),
  updateAccount: vi.fn().mockResolvedValue(undefined),
};

const guestMockState = {
  accounts: [] as Account[],
  mutate: vi.fn().mockResolvedValue(undefined),
};

vi.mock('../../contexts/FirestoreContext', () => ({
  useFirestoreData: () => firestoreMockState,
}));

vi.mock('../../hooks/useGuestLedger', () => ({
  useGuestLedger: () => guestMockState,
}));

describe('H2 — estabilidad referencial en useSubscriptionState y useAccounts', () => {
  it('useSubscriptionState mantiene estables retryLoad y resetLifecycleFlags ante cambios de snapshots', () => {
    const { result } = renderHook(() => useSubscriptionState('user-1'));
    const initialRetryLoad = result.current.retryLoad;
    const initialResetLifecycleFlags = result.current.resetLifecycleFlags;

    act(() => {
      result.current.markNotificationSource('budgets', 'user-1');
      result.current.setBudgets([
        { id: 'b-1', category: 'Alimentación', monthlyLimit: 500_000, isActive: true },
      ]);
    });

    expect(result.current.retryLoad).toBe(initialRetryLoad);
    expect(result.current.resetLifecycleFlags).toBe(initialResetLifecycleFlags);
  });

  it('useAccounts conserva identidad estable de los 7 handlers CRUD y lee cuentas frescas sin stale closures', async () => {
    const deleteTx = vi.fn().mockResolvedValue(undefined);
    const tx1: Transaction[] = [];
    const tx2: Transaction[] = [
      {
        id: 'tx-1',
        type: 'expense',
        amount: 10_000,
        category: 'Alimentación',
        description: 'Café',
        date: new Date('2026-12-01T12:00:00'),
        paid: true,
        accountId: 'acc-1',
      },
    ];

    const { result, rerender } = renderHook(
      ({ txs }) => useAccounts('user-1', txs, deleteTx, true),
      { initialProps: { txs: tx1 } },
    );

    const initialHandlers = {
      addAccount: result.current.addAccount,
      updateAccount: result.current.updateAccount,
      archiveAccount: result.current.archiveAccount,
      unarchiveAccount: result.current.unarchiveAccount,
      deleteAccount: result.current.deleteAccount,
      mergeCreditCards: result.current.mergeCreditCards,
      setDefaultAccount: result.current.setDefaultAccount,
    };

    // Cambio en transacciones y cuentas no debe regenerar los handlers
    firestoreMockState.accounts = [
      ...firestoreMockState.accounts,
      {
        id: 'acc-3',
        name: 'Ahorro Extra',
        type: 'savings',
        initialBalance: 0,
        isDefault: false,
      } as Account,
    ];
    rerender({ txs: tx2 });

    expect(result.current.addAccount).toBe(initialHandlers.addAccount);
    expect(result.current.updateAccount).toBe(initialHandlers.updateAccount);
    expect(result.current.archiveAccount).toBe(initialHandlers.archiveAccount);
    expect(result.current.unarchiveAccount).toBe(initialHandlers.unarchiveAccount);
    expect(result.current.deleteAccount).toBe(initialHandlers.deleteAccount);
    expect(result.current.mergeCreditCards).toBe(initialHandlers.mergeCreditCards);
    expect(result.current.setDefaultAccount).toBe(initialHandlers.setDefaultAccount);

    // Invocar con la referencia original debe ver la cuenta recién añadida (`acc-3`)
    await act(async () => {
      await initialHandlers.archiveAccount('acc-3');
    });
    expect(firestoreMockState.updateAccount).toHaveBeenCalledWith(
      'acc-3',
      expect.objectContaining({ archived: true }),
    );
  });
});
