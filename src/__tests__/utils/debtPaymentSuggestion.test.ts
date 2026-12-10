import { describe, it, expect } from 'vitest';
import { getFutureMonthlyInterest, suggestRecurringPayment } from '../../utils/debtPaymentSuggestion';

const garces = {
  originalAmount: 1_592_400, remainingAmount: 1_025_835.86, isSettled: false,
  interestAccrual: 'monthly' as const, interestMode: 'card' as const, interestRate: 28.32,
};

describe('cuota sugerida de préstamos', () => {
  it('interés mensual simple sobre el capital original (no compuesto)', () => {
    expect(getFutureMonthlyInterest(garces)).toBeCloseTo(33_435.86, 2);
  });

  it('suma el interés futuro de cada mes al saldo actual', () => {
    // (1.025.835,86 + 33.435,86 × 6) / 6 = 204.408,50 → 204.409
    expect(suggestRecurringPayment(garces, 6)).toBe(204_409);
  });

  it('sin interés mensual divide el saldo entre los meses (redondeo hacia arriba)', () => {
    const plain = { originalAmount: 100_000, remainingAmount: 100_000, isSettled: false };
    expect(getFutureMonthlyInterest(plain)).toBe(0);
    expect(suggestRecurringPayment(plain, 3)).toBe(33_334);
  });

  it('una deuda saldada o con meses fuera de rango no sugiere cuota', () => {
    expect(getFutureMonthlyInterest({ ...garces, isSettled: true })).toBe(0);
    expect(suggestRecurringPayment({ ...garces, remainingAmount: 0 }, 6)).toBeNull();
    expect(suggestRecurringPayment(garces, 0)).toBeNull();
    expect(suggestRecurringPayment(garces, 37)).toBeNull();
    expect(suggestRecurringPayment(garces, 2.5)).toBeNull();
  });
});