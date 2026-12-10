import type { Debt } from '../types/finance';
import { calculateMonthlyInterestCharge } from '../../functions/src/shared/debtMonthlyInterest';
import { roundMoney } from './formatters';

export const SUGGESTED_MONTHS_MIN = 1;
export const SUGGESTED_MONTHS_MAX = 36;

/**
 * Cargo mensual de interés que seguirá sumándose al préstamo mientras esté abierto.
 * Solo aplica al interés mensual (sobre el capital original); el resto no crece.
 */
export function getFutureMonthlyInterest(debt: Pick<Debt, 'isSettled' | 'interestAccrual' | 'interestMode' | 'interestRate' | 'originalAmount'>): number {
  if (debt.isSettled || debt.interestAccrual !== 'monthly' || debt.interestRate === undefined) return 0;
  if (debt.interestMode !== 'card' && debt.interestMode !== 'percentage') return 0;
  return calculateMonthlyInterestCharge(debt.originalAmount, debt.interestMode, debt.interestRate);
}

/**
 * Cuota fija sugerida para saldar el préstamo en months pagos.
 * = (saldo actual + interés mensual futuro × meses) / meses, redondeada hacia arriba
 * al peso para no quedar corto. Devuelve null si los datos no permiten sugerir.
 */
export function suggestRecurringPayment(
  debt: Pick<Debt, 'remainingAmount' | 'isSettled' | 'interestAccrual' | 'interestMode' | 'interestRate' | 'originalAmount'>,
  months: number,
): number | null {
  if (!Number.isInteger(months) || months < SUGGESTED_MONTHS_MIN || months > SUGGESTED_MONTHS_MAX) return null;
  if (!Number.isFinite(debt.remainingAmount) || debt.remainingAmount <= 0) return null;
  const total = debt.remainingAmount + getFutureMonthlyInterest(debt) * months;
  return Math.ceil(roundMoney(total / months));
}