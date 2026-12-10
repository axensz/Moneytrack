/**
 * useCreditCardInterests — el interés "Pendiente" incluye la cuota del ciclo en
 * curso (aún no pagada). Antes restaba monthsPassed+1 (trataba la cuota que se
 * factura ESTE mes como ya pagada) → subestimaba en 1 cuota por compra. (#stats-2)
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { Account, Debt, Transaction } from '../../types/finance';
import { useCreditCardInterests } from '../../components/views/stats/hooks/useCreditCardInterests';

const card: Account = {
  id: 'tc', name: 'Visa', type: 'credit', isDefault: false,
  initialBalance: 0, creditLimit: 5_000_000, interestRate: 24,
};

// Compra de $1.200.000 a 12 cuotas, interés total $120.000 → $10.000/cuota.
const purchase = (overrides: Partial<Transaction> = {}): Transaction => ({
  id: 'p1', type: 'expense', amount: 1_200_000, category: 'Compras', description: '',
  date: new Date(2026, 4, 10), paid: false, accountId: 'tc',
  installments: 12, hasInterest: true, totalInterestAmount: 120_000,
  ...overrides,
} as Transaction);

describe('useCreditCardInterests — interés pendiente (#stats-2)', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 5, 15)); }); // 15 jun 2026
  afterEach(() => vi.useRealTimers());

  it('pendiente incluye la cuota del ciclo en curso (compra de mayo, cuota 1 en junio)', () => {
    const { result } = renderHook(() => useCreditCardInterests([card], [purchase()]));
    expect(result.current.totals.monthly).toBe(10_000); // la cuota de este mes
    expect(result.current.totals.pending).toBe(120_000); // 12 cuotas (incluye la del ciclo en curso)
  });

  it('solo descuenta cuotas de ciclos ANTERIORES (compra de febrero → 3 pagadas, 9 pendientes)', () => {
    const { result } = renderHook(() => useCreditCardInterests([card], [purchase({ date: new Date(2026, 1, 10) })]));
    expect(result.current.totals.pending).toBe(90_000); // 9 * 10.000
  });
});

describe('useCreditCardInterests — archivadas y préstamos con interés mensual', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 10)); }); // 10 dic 2026
  afterEach(() => vi.useRealTimers());

  const platino: Account = {
    id: 'platino', name: 'Platino', type: 'credit', isDefault: false,
    initialBalance: 0, creditLimit: 5_000_000, interestRate: 28.32,
  };
  // Préstamo de 1.592.400 sobre la tarjeta, un corte ya acumulado (33.435,86).
  const loan = (overrides: Partial<Debt> = {}): Debt => ({
    id: 'd1', personName: 'Garces', type: 'lent', originalAmount: 1_592_400, remainingAmount: 1_025_835.86,
    totalInterestAmount: 33_435.86, interestMode: 'card', interestAccrual: 'monthly', interestRate: 28.32,
    interestCutoffDay: 30, installments: 12, accountId: 'platino', isSettled: false,
    lentDate: new Date(2026, 10, 9),
    ...overrides,
  } as Debt);

  it('excluye las tarjetas archivadas aunque tengan intereses', () => {
    const archived: Account = { ...card, archived: true };
    const { result } = renderHook(() => useCreditCardInterests([archived], [purchase()]));
    expect(result.current.creditCardInterests).toEqual([]);
    expect(result.current.totals.total).toBe(0);
  });

  it('muestra la tarjeta cuando solo tiene un préstamo con interés mensual (caso Platino)', () => {
    const { result } = renderHook(() => useCreditCardInterests([platino], [], [loan()]));
    const row = result.current.creditCardInterests.find(c => c.id === 'platino');
    expect(row).toBeDefined();
    expect(row!.totalInterest).toBeCloseTo(33_435.86, 2);
    expect(row!.monthlyInterest).toBeCloseTo(33_435.86, 2);
    expect(row!.yearlyInterest).toBeCloseTo(33_435.86, 2);
  });

  it('un préstamo saldado suma al total pero ya no genera interés mensual', () => {
    const { result } = renderHook(() => useCreditCardInterests([platino], [], [loan({ isSettled: true, remainingAmount: 0 })]));
    expect(result.current.totals.total).toBeCloseTo(33_435.86, 2);
    expect(result.current.totals.monthly).toBe(0);
  });

  it('ignora préstamos de una tarjeta archivada y préstamos sin interés acumulado', () => {
    const archived: Account = { ...platino, archived: true };
    const noInterest = loan({ totalInterestAmount: 0 });
    expect(renderHook(() => useCreditCardInterests([archived], [], [loan()])).result.current.creditCardInterests).toEqual([]);
    expect(renderHook(() => useCreditCardInterests([platino], [], [noInterest])).result.current.creditCardInterests).toEqual([]);
  });

  it('suma el interés de compras en cuotas y del préstamo en la misma tarjeta', () => {
    const tx = purchase({ accountId: 'platino', date: new Date(2026, 10, 10) });
    const { result } = renderHook(() => useCreditCardInterests([platino], [tx], [loan()]));
    expect(result.current.totals.total).toBeCloseTo(120_000 + 33_435.86, 2);
    expect(result.current.creditCardInterests[0].transactionCount).toBe(2);
  });
});