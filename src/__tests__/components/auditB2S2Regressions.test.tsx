import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useNotificationPreferencesForm } from '../../components/notifications/preferences/useNotificationPreferencesForm';
import { ToastQueueController } from '../../services/notifications/ToastQueueController';
import { buildFinancialContext } from '../../lib/gemini';
import { DEFAULT_NOTIFICATION_PREFERENCES, type Account, type Categories } from '../../types/finance';

vi.mock('react-hot-toast', () => ({
  default: Object.assign(vi.fn(), {
    error: vi.fn(),
    success: vi.fn(),
  }),
}));

import toast from 'react-hot-toast';

describe('B2 y S2 — cancelación de efectos asíncronos, ToastQueueController y cuentas archivadas en IA', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('B2: useNotificationPreferencesForm cancela el setTimeout de onSave si se desmonta antes de 500ms', async () => {
    vi.useFakeTimers();
    const onSave = vi.fn();
    const updatePreferences = vi.fn().mockResolvedValue(undefined);

    const { result, unmount } = renderHook(() =>
      useNotificationPreferencesForm({
        preferences: DEFAULT_NOTIFICATION_PREFERENCES,
        updatePreferences,
        onSave,
      }),
    );

    await act(async () => {
      await result.current.handleSave();
    });

    unmount();
    vi.advanceTimersByTime(1_000);
    expect(onSave).not.toHaveBeenCalled();
  });

  it('B2: ToastQueueController no se bloquea por banners ajenos con role="status" y soporta cancel()', async () => {
    vi.mocked(toast.error).mockClear();
    // Monta 4 banners ajenos con role="status" fuera de .moneytrack-toast-host
    for (let i = 0; i < 4; i += 1) {
      const banner = document.createElement('div');
      banner.setAttribute('role', 'status');
      document.body.appendChild(banner);
    }

    const controller = new ToastQueueController();
    controller.enqueue({
      type: 'budget',
      title: 'Alerta',
      message: 'Presupuesto superado',
      severity: 'error',
      isRead: false,
    });

    await Promise.resolve();
    expect(toast.error).toHaveBeenCalledTimes(1);
    controller.cancel();
  });

  it('S2: buildFinancialContext excluye cuentas archivadas del resumen y del saldo total', () => {
    const accounts: Account[] = [
      { id: 'acc-active', name: 'Bancolombia Activa', type: 'savings', isDefault: true, initialBalance: 500_000 },
      { id: 'acc-archived', name: 'Cuenta Vieja Archivada', type: 'savings', isDefault: false, initialBalance: 9_000_000, archived: true },
    ];
    const categories: Categories = { expense: ['Otros'], income: ['Salario'] };

    const context = buildFinancialContext([], accounts, categories);

    expect(context).toContain('Bancolombia Activa');
    expect(context).not.toContain('Cuenta Vieja Archivada');
    expect(context).not.toContain('9.000.000');
  });
});
