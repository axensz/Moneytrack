/**
 * macroAllocation — Reparto macro del salario mensual (fijos, abono TC,
 * ahorro y cupo variable) y distribución del restante salarial por llegar.
 */

import { roundMoney } from '../formatters';
import { roundToStep, SPENDING_PLAN_POLICY } from './spendingPlanPolicy';

export interface MacroAllocation {
  recommendedCreditPaydown: number;
  recommendedSavings: number;
  variableSpendingCap: number;
  isTightMonth: boolean;
}

export interface RemainingSalaryBreakdown {
  incomingAmount: number;
  forPendingFixed: number;
  forVariableRemaining: number;
  forCreditPaydown: number;
  forSavings: number;
}

function resolveDebtAllocation(input: {
  monthlySalaryBase: number;
  disposableAfterFixed: number;
  creditCardDebtTotal: number;
  creditUtilizationRatio: number;
}): { creditPaydown: number; savings: number } {
  const {
    monthlySalaryBase,
    disposableAfterFixed,
    creditCardDebtTotal,
    creditUtilizationRatio,
  } = input;

  const debtRatio = monthlySalaryBase > 0 ? creditCardDebtTotal / monthlySalaryBase : 1;
  const isHighDebt =
    debtRatio >= SPENDING_PLAN_POLICY.debtRatioHigh ||
    creditUtilizationRatio > SPENDING_PLAN_POLICY.healthyCreditUtilization;
  const isModerateDebt = debtRatio >= SPENDING_PLAN_POLICY.debtRatioModerate;

  const creditShare = isHighDebt
    ? SPENDING_PLAN_POLICY.creditPaydownShareHigh
    : isModerateDebt
      ? SPENDING_PLAN_POLICY.creditPaydownShareModerate
      : SPENDING_PLAN_POLICY.creditPaydownShareLow;

  const savingsPct =
    debtRatio >= SPENDING_PLAN_POLICY.debtRatioHigh
      ? SPENDING_PLAN_POLICY.savingsRateHighDebt
      : isModerateDebt
        ? SPENDING_PLAN_POLICY.savingsRateModerateDebt
        : SPENDING_PLAN_POLICY.savingsRateLowDebt;

  const rawCredit = Math.min(creditCardDebtTotal, disposableAfterFixed * creditShare);
  const rawSavings = Math.min(
    monthlySalaryBase * savingsPct,
    disposableAfterFixed * SPENDING_PLAN_POLICY.maxSavingsShareWithDebt,
  );
  const maxCombined = disposableAfterFixed * SPENDING_PLAN_POLICY.maxCombinedReserveShare;
  const combined = rawCredit + rawSavings;
  const scale = combined > maxCombined && combined > 0 ? maxCombined / combined : 1;

  return {
    creditPaydown: roundToStep(rawCredit * scale, SPENDING_PLAN_POLICY.smallCapRoundStep),
    savings: roundToStep(rawSavings * scale, SPENDING_PLAN_POLICY.smallCapRoundStep),
  };
}

export function computeMacroAllocation(input: {
  monthlySalaryBase: number;
  fixedCommitmentsTotal: number;
  creditCardDebtTotal: number;
  creditUtilizationRatio: number;
}): MacroAllocation {
  const {
    monthlySalaryBase,
    fixedCommitmentsTotal,
    creditCardDebtTotal,
    creditUtilizationRatio,
  } = input;

  const disposableAfterFixed = Math.max(0, roundMoney(monthlySalaryBase - fixedCommitmentsTotal));
  const isTightMonth =
    monthlySalaryBase > 0 &&
    fixedCommitmentsTotal >= monthlySalaryBase * SPENDING_PLAN_POLICY.tightMonthFixedRatio;

  let recommendedCreditPaydown = 0;
  let recommendedSavings = 0;

  if (disposableAfterFixed > 0) {
    if (creditCardDebtTotal > 0) {
      const debtAlloc = resolveDebtAllocation({
        monthlySalaryBase,
        disposableAfterFixed,
        creditCardDebtTotal,
        creditUtilizationRatio,
      });
      recommendedCreditPaydown = debtAlloc.creditPaydown;
      recommendedSavings = debtAlloc.savings;
    } else {
      recommendedSavings = roundToStep(
        Math.min(
          monthlySalaryBase * SPENDING_PLAN_POLICY.savingsRateDebtFree,
          disposableAfterFixed * SPENDING_PLAN_POLICY.maxSavingsShareDebtFree,
        ),
        SPENDING_PLAN_POLICY.smallCapRoundStep,
      );
    }
  }

  return {
    recommendedCreditPaydown,
    recommendedSavings,
    variableSpendingCap: Math.max(
      0,
      roundMoney(disposableAfterFixed - recommendedCreditPaydown - recommendedSavings),
    ),
    isTightMonth,
  };
}

export function computeRemainingSalaryBreakdown(input: {
  remainingSalaryThisMonth: number;
  fixedPendingThisMonth: number;
  variableRemainingThisMonth: number;
  creditCardDebtTotal: number;
}): RemainingSalaryBreakdown | null {
  const {
    remainingSalaryThisMonth,
    fixedPendingThisMonth,
    variableRemainingThisMonth,
    creditCardDebtTotal,
  } = input;

  if (remainingSalaryThisMonth <= 0) return null;

  const forPendingFixed = Math.min(remainingSalaryThisMonth, fixedPendingThisMonth);
  const afterFixed = Math.max(0, roundMoney(remainingSalaryThisMonth - forPendingFixed));
  const forVariableRemaining = Math.min(afterFixed, variableRemainingThisMonth);
  const surplus = Math.max(0, roundMoney(afterFixed - forVariableRemaining));

  let forCreditPaydown = 0;
  let forSavings = 0;
  if (surplus > 0) {
    if (creditCardDebtTotal > 0) {
      const targetCredit = Math.min(
        creditCardDebtTotal,
        roundToStep(
          surplus * SPENDING_PLAN_POLICY.remainingSurplusCreditShare,
          SPENDING_PLAN_POLICY.smallCapRoundStep,
        ),
      );
      forCreditPaydown = Math.min(surplus, targetCredit);
      forSavings = Math.max(0, roundMoney(surplus - forCreditPaydown));
    } else {
      forSavings = surplus;
    }
  }

  return {
    incomingAmount: remainingSalaryThisMonth,
    forPendingFixed: roundMoney(forPendingFixed),
    forVariableRemaining: roundMoney(forVariableRemaining),
    forCreditPaydown: roundMoney(forCreditPaydown),
    forSavings: roundMoney(forSavings),
  };
}
