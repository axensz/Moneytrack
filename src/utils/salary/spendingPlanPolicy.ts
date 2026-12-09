/**
 * Política y constantes nombradas del plan salarial mensual automático.
 * Centraliza todos los umbrales y coeficientes de negocio para evitar
 * números mágicos dispersos (SPEC-6 / INV-8).
 */

import { SPECIAL_CATEGORIES } from '../../config/constants';
import type { Transaction } from '../../types/finance';
import { normalizeBudgetCategory } from '../budgetPlanning';

export const SPENDING_PLAN_POLICY = {
  /** Meses cerrados recientes analizados para inferir cadencia salarial. */
  payrollLookbackMonths: 6,
  /** Día por defecto si no existe historial salarial. */
  defaultPayday: 25,
  /** Días por defecto cuando se detecta nómina quincenal. */
  defaultBiweeklyPaydays: [15, 30] as readonly [number, number],
  /** Distancia mínima entre dos pagos salariales del mismo mes para considerar quincena. */
  biweeklyMinDayGap: 10,
  /** Rango de proporción del primer pago para reconocer nómina quincenal. */
  biweeklyShareMin: 0.3,
  biweeklyShareMax: 0.7,
  /** Fracción mínima de meses quincenales observados para clasificar cadencia quincenal. */
  biweeklyMonthRatioThreshold: 0.5,
  /** Umbrales de detección de prima legal colombiana (junio / diciembre). */
  primaMonths: [5, 11] as readonly number[],
  primaMinTypicalPayday: 20,
  primaMinDaysBeforePayday: 10,
  primaMaxRatioOfBaseSalary: 0.78,
  /** Tolerancia por redondeos de centavos para dar el salario del mes por completado. */
  salaryCompletedTolerance: 1_000,
  /** Mes apretado cuando los compromisos fijos alcanzan el 90% del salario base. */
  tightMonthFixedRatio: 0.9,
  /** Umbrales de deuda de tarjeta de crédito frente al salario mensual. */
  debtRatioHigh: 1.0,
  debtRatioModerate: 0.3,
  healthyCreditUtilization: 0.3,
  /** Participación del remanente post-fijos destinada a abono TC según presión de deuda. */
  creditPaydownShareHigh: 0.4,
  creditPaydownShareModerate: 0.3,
  creditPaydownShareLow: 0.25,
  /** Meta de ahorro sobre el salario base según presión de deuda. */
  savingsRateHighDebt: 0.07,
  savingsRateModerateDebt: 0.1,
  savingsRateLowDebt: 0.15,
  savingsRateDebtFree: 0.2,
  /** Topes protectores para que siempre quede margen de gasto variable. */
  maxSavingsShareWithDebt: 0.15,
  maxCombinedReserveShare: 0.55,
  maxSavingsShareDebtFree: 0.4,
  /** Reparto del excedente del salario restante por llegar (80% TC / 20% ahorro). */
  remainingSurplusCreditShare: 0.8,
  /** Promedio de semanas por mes calendario (365 / 12 / 7). */
  weeksPerMonth: 4.33,
  /** Ponderación de categorías variables: 65% EWMA histórico + 35% referencia saludable. */
  historicalWeightShare: 0.65,
  referenceWeightShare: 0.35,
  defaultUnknownReferenceWeight: 0.08,
  /** Ligera prioridad para necesidades variables (Alimentación, Transporte). */
  variableNeedWeightBoost: 1.12,
  /** Si el pago periódico mensual cubre >= 85% del gasto histórico, se trata como fijo puro. */
  recurringDominanceRatio: 0.85,
  /** Máximo de categorías variables sincronizadas automáticamente. */
  maxSyncCategories: 5,
  /** Redondeos y pisos de límites por categoría (COP). */
  largeCapThreshold: 400_000,
  largeCapRoundStep: 10_000,
  smallCapRoundStep: 1_000,
  minCategoryCapThreshold: 200_000,
  minCategoryCapLarge: 20_000,
  minCategoryCapSmall: 5_000,
  /** Umbrales de sincronización segura en Presupuestos. */
  minSyncableBudgetLimit: 10_000,
  budgetSyncMinDelta: 5_000,
  /** Umbrales de estado visual de presupuesto (%). */
  budgetWarningPct: 80,
  budgetExceededPct: 100,
} as const;

export const PAYROLL_ADVANCE_REGEX =
  /\b(pexto|payflow|adelanto\s*(?:de\s*)?(?:nomina|salario|sueldo)|anticipo\s*(?:de\s*)?(?:nomina|salario|sueldo))\b/i;

export const EXPLICIT_BONUS_REGEX =
  /\b(prima|bono|bonificacion|aguinaldo|cesantias|intereses\s+de\s+cesantias|liquidacion|vacaciones)\b/i;

export const SALARY_CATEGORIES = new Set(['salario', 'nomina', 'sueldo']);

export const EXCLUDED_ALLOCATION_CATEGORIES = new Set([
  'otros',
  'transferencia',
  'prestamos',
  'inversiones',
  'pago tarjeta',
  'ajuste de saldo',
]);

export const DEFAULT_VARIABLE_WEIGHTS: ReadonlyArray<{
  category: string;
  normalized: string;
  weight: number;
}> = [
  { category: 'Alimentación', normalized: 'alimentacion', weight: 0.44 },
  { category: 'Transporte', normalized: 'transporte', weight: 0.22 },
  { category: 'Compras Personales', normalized: 'compras personales', weight: 0.20 },
  { category: 'Entretenimiento', normalized: 'entretenimiento', weight: 0.14 },
];

export const REFERENCE_WEIGHT_BY_KEY = new Map(
  DEFAULT_VARIABLE_WEIGHTS.map(entry => [entry.normalized, entry.weight]),
);

export function roundToStep(value: number, step: number): number {
  if (value <= 0) return 0;
  return Math.round(value / step) * step;
}

export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

export function isEligibleIncome(tx: Transaction): boolean {
  return (
    tx.paid &&
    tx.type === 'income' &&
    !SPECIAL_CATEGORIES.adjustmentCategories.includes(tx.category)
  );
}

export function resolveCanonicalCategory(
  rawCategory: string,
  expenseCategories?: readonly string[],
): string {
  if (!expenseCategories || expenseCategories.length === 0) return rawCategory;
  if (expenseCategories.includes(rawCategory)) return rawCategory;
  const normalized = normalizeBudgetCategory(rawCategory);
  return (
    expenseCategories.find(c => normalizeBudgetCategory(c) === normalized) ?? rawCategory
  );
}
