import { useMemo } from 'react';
import type { Transaction, Account, Debt } from '../../../../types/finance';
import { transactionAccountIs, getAccountReferenceIds } from '../../../../utils/accountTransactions';
import { calculateMonthlyInterestCharge } from '../../../../../functions/src/shared/debtMonthlyInterest';

interface CreditCardInterest {
  id: string;
  name: string;
  interestRate: number;
  monthlyInterest: number;
  yearlyInterest: number;
  totalInterest: number;
  pendingInterest: number;
  transactionCount: number;
}

interface InterestTotals {
  monthly: number;
  yearly: number;
  total: number;
  pending: number;
}

interface UseCreditCardInterestsReturn {
  creditCardInterests: CreditCardInterest[];
  totals: InterestTotals;
  hasData: boolean;
}

/**
 * Hook para calcular intereses de tarjetas de crédito
 * Extrae la lógica de negocio del componente de UI
 * 
 * Calcula:
 * - Intereses mensuales, anuales y totales por tarjeta
 * - Cuotas pendientes
 * - Totales agregados
 */
export function useCreditCardInterests(
  accounts: Account[],
  transactions: Transaction[],
  debts: readonly Debt[] = [],
): UseCreditCardInterestsReturn {

  const creditCardInterests = useMemo(() => {
    // Solo tarjetas de crédito activas: las archivadas no entran en ningún cálculo vigente.
    const creditCards = accounts.filter(a => a.type === 'credit' && !a.archived);

    const now = new Date();
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();

    return creditCards
      .map(card => {
        // Transacciones de esta tarjeta con intereses
        const cardTransactions = transactions.filter(
          t => transactionAccountIs(t, card) &&
            t.type === 'expense' &&
            t.totalInterestAmount &&
            t.totalInterestAmount > 0
        );

        // Préstamos con interés mensual sobre la tarjeta: el interés no vive en la
        // transacción (se agrega cada corte a la deuda), así que se toma de la deuda.
        const refIds = getAccountReferenceIds(card);
        const cardDebts = debts.filter(d =>
          d.interestMode === 'card' && d.interestAccrual === 'monthly' &&
          d.accountId !== undefined && refIds.includes(d.accountId) &&
          (d.totalInterestAmount ?? 0) > 0
        );

        // Si no tiene intereses registrados, no incluir
        if (cardTransactions.length === 0 && cardDebts.length === 0) return null;

        // Calcular métricas
        const sumInterests = (txs: Transaction[]) =>
          txs.reduce((sum, t) => sum + (t.totalInterestAmount || 0), 0);

        let monthlyInterest = 0;
        let yearlyInterest = 0;
        const totalInterest = sumInterests(cardTransactions);

        // Iterar transacciones para calcular flujo de intereses
        cardTransactions.forEach(t => {
          if (!t.totalInterestAmount || !t.installments || t.installments <= 0) return;

          const interestPerInstallment = t.totalInterestAmount / t.installments;
          const txDate = new Date(t.date);

          // Primera cuota se cobra el mes SIGUIENTE a la compra (ciclo de facturación)
          const monthsSinceFirstInstallment = (currentYear - txDate.getFullYear()) * 12 + (currentMonth - txDate.getMonth()) - 1;

          // 1. Cálculo Mensual: ¿Está activa la deuda este mes?
          if (monthsSinceFirstInstallment >= 0 && monthsSinceFirstInstallment < t.installments) {
            monthlyInterest += interestPerInstallment;
          }

          // 2. Cálculo Anual: ¿Cuántas cuotas caen en este año?
          let installmentsInYear = 0;
          for (let month = 0; month < 12; month++) {
            const monthsDiff = (currentYear - txDate.getFullYear()) * 12 + (month - txDate.getMonth()) - 1;
            if (monthsDiff >= 0 && monthsDiff < t.installments) {
              installmentsInYear++;
            }
          }
          yearlyInterest += (installmentsInYear * interestPerInstallment);
        });

        // Intereses de préstamos mensuales: total acumulado; mensual = un cargo (solo
        // si sigue abierta); anual = lo acumulado este año (aprox. por fecha del préstamo).
        let debtTotal = 0;
        cardDebts.forEach(d => {
          const accrued = d.totalInterestAmount ?? 0;
          const charge = d.interestRate !== undefined
            ? calculateMonthlyInterestCharge(d.originalAmount, 'card', d.interestRate)
            : 0;
          debtTotal += accrued;
          if (!d.isSettled) monthlyInterest += charge;
          const lent = d.lentDate ? new Date(d.lentDate) : null;
          const sameYear = !lent || lent.getFullYear() === currentYear;
          yearlyInterest += sameYear ? accrued : Math.min(accrued, charge * (currentMonth + 1));
        });

        // Calcular intereses pendientes (proporcional a cuotas restantes)
        const pendingInterest = cardTransactions.reduce((sum, t) => {
          if (t.installments && t.totalInterestAmount) {
            const txDate = new Date(t.date);
            // Primera cuota es el mes siguiente a la compra
            const monthsPassed =
              (currentYear - txDate.getFullYear()) * 12 +
              (currentMonth - txDate.getMonth()) - 1;
            // "Pendiente" = interés que AÚN NO se ha pagado. La cuota del ciclo en
            // curso (la que se factura este mes, monthsPassed) todavía no está
            // pagada → cuenta como pendiente. Solo se descuentan las cuotas de
            // ciclos ANTERIORES (monthsPassed, no monthsPassed+1). (#stats-2)
            const paidInstallments = Math.min(Math.max(0, monthsPassed), t.installments);
            const remainingInstallments = t.installments - paidInstallments;
            const interestPerInstallment = t.totalInterestAmount / t.installments;
            return sum + (remainingInstallments * interestPerInstallment);
          }
          return sum;
        }, 0);

        return {
          id: card.id!,
          name: card.name,
          interestRate: card.interestRate || 0,
          monthlyInterest,
          yearlyInterest,
          totalInterest: totalInterest + debtTotal,
          pendingInterest,
          transactionCount: cardTransactions.length + cardDebts.length,
        };
      })
      .filter((card): card is CreditCardInterest => card !== null);
  }, [accounts, transactions, debts]);

  // Calcular totales agregados
  const totals = useMemo<InterestTotals>(() => ({
    monthly: creditCardInterests.reduce((sum, c) => sum + c.monthlyInterest, 0),
    yearly: creditCardInterests.reduce((sum, c) => sum + c.yearlyInterest, 0),
    total: creditCardInterests.reduce((sum, c) => sum + c.totalInterest, 0),
    pending: creditCardInterests.reduce((sum, c) => sum + c.pendingInterest, 0),
  }), [creditCardInterests]);

  return {
    creditCardInterests,
    totals,
    hasData: creditCardInterests.length > 0,
  };
}
