import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useAutoBudgetSync } from '../../hooks/useAutoBudgetSync';
import { deterministicBudgetId } from '../../hooks/useBudgets';
import type { BudgetSyncDiff } from '../../utils/salarySpendingPlan';

const makeDiff = (overrides: Partial<BudgetSyncDiff> = {}): BudgetSyncDiff => ({
  toCreate: [
    { category: 'Alimentación', monthlyLimit: 500_000 },
    { category: 'Transporte', monthlyLimit: 240_000 },
  ],
  toUpdate: [],
  unchangedCount: 0,
  skippedInactiveCount: 0,
  fingerprint: 'c:alimentacion=500000|c:transporte=240000',
  hasChanges: true,
  ...overrides,
});

describe('useAutoBudgetSync — SPEC-1 & SPEC-2 (INV-1, INV-2, INV-3)', () => {
  it('INV-1: bloquea escrituras automáticas mientras ready es false', async () => {
    const addBudget = vi.fn().mockResolvedValue(undefined);
    const updateBudget = vi.fn().mockResolvedValue(undefined);

    renderHook(() =>
      useAutoBudgetSync({
        enabled: true,
        ready: false,
        sessionKey: 'user-a',
        diff: makeDiff(),
        addBudget,
        updateBudget,
      }),
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(addBudget).not.toHaveBeenCalled();
    expect(updateBudget).not.toHaveBeenCalled();
  });

  it('no entra en bucle infinito tras fallo de red y permite reintento manual vía syncNow', async () => {
    const addBudget = vi.fn().mockRejectedValue(new Error('Sin conexión'));
    const updateBudget = vi.fn().mockResolvedValue(undefined);
    const onError = vi.fn();

    const diff = makeDiff({
      toCreate: [{ category: 'Alimentación', monthlyLimit: 500_000 }],
      fingerprint: 'c:alimentacion=500000',
    });

    const { result, rerender } = renderHook(
      ({ currentDiff }) =>
        useAutoBudgetSync({
          enabled: true,
          ready: true,
          sessionKey: 'user-a',
          diff: currentDiff,
          addBudget,
          updateBudget,
          onError,
        }),
      { initialProps: { currentDiff: diff } },
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(addBudget).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledTimes(1);

    // Rerender con el mismo fingerprint no debe reintentar en bucle
    rerender({ currentDiff: { ...diff } });
    await act(async () => {
      await Promise.resolve();
    });
    expect(addBudget).toHaveBeenCalledTimes(1);

    // Reintento manual explícito sí ejecuta
    addBudget.mockResolvedValueOnce(undefined);
    await act(async () => {
      await result.current.syncNow();
    });
    expect(addBudget).toHaveBeenCalledTimes(2);
  });

  it('INV-3: reporta fallo parcial sin silenciarlo como éxito completo', async () => {
    const addBudget = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('Fallo de red'));
    const updateBudget = vi.fn().mockResolvedValue(undefined);
    const onSynced = vi.fn();
    const onError = vi.fn();

    renderHook(() =>
      useAutoBudgetSync({
        enabled: true,
        ready: true,
        sessionKey: 'user-a',
        diff: makeDiff(),
        addBudget,
        updateBudget,
        onSynced,
        onError,
      }),
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(onSynced).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith(
      expect.any(Error),
      'auto',
      { created: 1, updated: 0, failed: 1 },
    );
  });

  it('INV-2: aborta iteraciones pendientes si cambia sessionKey durante la sincronización', async () => {
    let releaseFirst!: () => void;
    const addBudget = vi
      .fn()
      .mockReturnValueOnce(new Promise<void>(resolve => { releaseFirst = resolve; }))
      .mockResolvedValue(undefined);
    const updateBudget = vi.fn().mockResolvedValue(undefined);
    const onSynced = vi.fn();

    const { rerender } = renderHook(
      ({ sessionKey, enabled }) =>
        useAutoBudgetSync({
          enabled,
          ready: true,
          sessionKey,
          diff: makeDiff(),
          addBudget,
          updateBudget,
          onSynced,
        }),
      { initialProps: { sessionKey: 'user-a', enabled: true } },
    );

    expect(addBudget).toHaveBeenCalledTimes(1);

    // Cambia la sesión antes de resolver el primer presupuesto
    rerender({ sessionKey: 'user-b', enabled: false });

    await act(async () => {
      releaseFirst();
      await Promise.resolve();
      await Promise.resolve();
    });

    // No debe crear el segundo presupuesto ni disparar onSynced de la sesión anterior
    expect(addBudget).toHaveBeenCalledTimes(1);
    expect(onSynced).not.toHaveBeenCalled();
  });

  it('H3: re-ejecuta automáticamente si diff cambia mientras una sincronización está en vuelo', async () => {
    let releaseFirst!: () => void;
    const addBudget = vi
      .fn()
      .mockReturnValueOnce(new Promise<void>(resolve => { releaseFirst = resolve; }))
      .mockResolvedValue(undefined);
    const updateBudget = vi.fn().mockResolvedValue(undefined);

    const diff1 = makeDiff({
      toCreate: [{ category: 'Alimentación', monthlyLimit: 500_000 }],
      fingerprint: 'c:alimentacion=500000',
    });
    const diff2 = makeDiff({
      toCreate: [{ category: 'Salud', monthlyLimit: 180_000 }],
      fingerprint: 'c:salud=180000',
    });

    const { rerender } = renderHook(
      ({ currentDiff }) =>
        useAutoBudgetSync({
          enabled: true,
          ready: true,
          sessionKey: 'user-a',
          diff: currentDiff,
          addBudget,
          updateBudget,
        }),
      { initialProps: { currentDiff: diff1 } },
    );

    expect(addBudget).toHaveBeenCalledTimes(1);
    expect(addBudget).toHaveBeenLastCalledWith({
      category: 'Alimentación',
      monthlyLimit: 500_000,
      isActive: true,
    });

    // Llega un nuevo diff mientras el primero sigue en vuelo
    rerender({ currentDiff: diff2 });
    expect(addBudget).toHaveBeenCalledTimes(1);

    // Al terminar el primero, debe converger automáticamente al segundo sin acción manual
    await act(async () => {
      releaseFirst();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(addBudget).toHaveBeenCalledTimes(2);
    expect(addBudget).toHaveBeenLastCalledWith({
      category: 'Salud',
      monthlyLimit: 180_000,
      isActive: true,
    });
  });

  it('H3: no duplica creación cuando onSnapshot tarda en reflejar el último presupuesto creado', async () => {
    const addBudget = vi.fn().mockResolvedValue(undefined);
    const updateBudget = vi.fn().mockResolvedValue(undefined);

    const initialDiff = makeDiff({
      toCreate: [
        { category: 'Alimentación', monthlyLimit: 500_000 },
        { category: 'Transporte', monthlyLimit: 240_000 },
      ],
      fingerprint: 'c:alimentacion=500000|c:transporte=240000',
    });

    const { rerender } = renderHook(
      ({ currentDiff }) =>
        useAutoBudgetSync({
          enabled: true,
          ready: true,
          sessionKey: 'user-a',
          diff: currentDiff,
          addBudget,
          updateBudget,
        }),
      { initialProps: { currentDiff: initialDiff } },
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(addBudget).toHaveBeenCalledTimes(2);

    // onSnapshot ya reflejó Alimentación pero todavía no refleja Transporte → fingerprint distinto
    rerender({
      currentDiff: makeDiff({
        toCreate: [{ category: 'Transporte', monthlyLimit: 240_000 }],
        fingerprint: 'c:transporte=240000',
      }),
    });

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    // Transporte ya fue confirmado en el lote previo: NO debe volver a crearse
    expect(addBudget).toHaveBeenCalledTimes(2);
  });

  it('H3: deterministicBudgetId genera IDs idempotentes por categoría normalizada y libres de colisiones simples', () => {
    expect(deterministicBudgetId('Alimentación')).toBe(deterministicBudgetId('  alimentacion  '));
    expect(deterministicBudgetId('Alimentación')).not.toBe(deterministicBudgetId('Transporte'));
    expect(deterministicBudgetId('Alimentación')).toMatch(/^cat_[a-z0-9-]+_[a-z0-9]+$/);
  });
});
