/**
 * Utilidades PURAS de fechas para pagos periódicos (recurring).
 *
 * Sin React, sin Firebase: lógica reutilizable compartida entre el hook
 * `useRecurringUtils` (vista) y el `PaymentMonitor` (notificaciones), para que
 * ambos queden en paridad respecto a:
 *  - Fin de mes: el día de vencimiento se acota al último día real del mes
 *    objetivo (ej. dueDay 31 en febrero → 28/29).
 *  - Pagos anuales: el mes de vencimiento se ancla al mes en que se configuró
 *    el pago (payment.createdAt), no a enero fijo.
 *  - Ciclo de facturación: la ventana [inicio, fin) del período actual.
 */

import type { RecurringPayment, Transaction } from '../types/finance';

export interface ZonedDateTimeParts {
  year: number;
  /** Zero-based, like Date#getMonth and the persisted cycleKey contract. */
  month: number;
  day: number;
  hour: number;
  minute: number;
}

/** Calendar fields of an instant in an explicit IANA zone. */
export const getZonedDateTimeParts = (
  date: Date,
  timeZone: string
): ZonedDateTimeParts => {
  const values = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date).reduce<Record<string, string>>((parts, part) => {
    parts[part.type] = part.value;
    return parts;
  }, {});

  return {
    year: Number(values.year),
    month: Number(values.month) - 1,
    day: Number(values.day),
    hour: Number(values.hour),
    minute: Number(values.minute),
  };
};

export const localDateKeyFromParts = (
  parts: Pick<ZonedDateTimeParts, 'year' | 'month' | 'day'>
): string => `${parts.year}-${String(parts.month + 1).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;

export const localDateKeyInTimeZone = (date: Date, timeZone: string): string =>
  localDateKeyFromParts(getZonedDateTimeParts(date, timeZone));

const calendarOrdinal = (
  parts: Pick<ZonedDateTimeParts, 'year' | 'month' | 'day'>
): number => Date.UTC(parts.year, parts.month, parts.day) / 86_400_000;

/** Calendar-day difference in the requested zone; elapsed milliseconds are irrelevant. */
export const calendarDayDifferenceInTimeZone = (
  from: Date,
  to: Date,
  timeZone: string
): number => calendarOrdinal(getZonedDateTimeParts(to, timeZone))
  - calendarOrdinal(getZonedDateTimeParts(from, timeZone));

export const calendarDateDifference = (fromLocalDate: string, toLocalDate: string): number => {
  const parse = (value: string): ZonedDateTimeParts => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) throw new Error(`Invalid local date: ${value}`);
    const parts = {
      year: Number(match[1]), month: Number(match[2]) - 1, day: Number(match[3]), hour: 0, minute: 0,
    };
    const date = new Date(Date.UTC(parts.year, parts.month, parts.day));
    if (
      date.getUTCFullYear() !== parts.year
      || date.getUTCMonth() !== parts.month
      || date.getUTCDate() !== parts.day
    ) throw new Error(`Invalid local date: ${value}`);
    return parts;
  };
  return calendarOrdinal(parse(toLocalDate)) - calendarOrdinal(parse(fromLocalDate));
};

export const addLocalCalendarDays = (localDate: string, days: number): string => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(localDate);
  if (!match) throw new Error(`Invalid local date: ${localDate}`);
  const source = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (
    source.getUTCFullYear() !== Number(match[1])
    || source.getUTCMonth() !== Number(match[2]) - 1
    || source.getUTCDate() !== Number(match[3])
  ) throw new Error(`Invalid local date: ${localDate}`);
  const date = new Date(Date.UTC(source.getUTCFullYear(), source.getUTCMonth(), source.getUTCDate() + days));
  return localDateKeyFromParts({
    year: date.getUTCFullYear(), month: date.getUTCMonth(), day: date.getUTCDate(),
  });
};

/**
 * Centinela para "último día del mes". Se guarda como dueDay y, al acotarse con
 * `effectiveDueDay` (Math.min con el último día real), siempre resuelve al último
 * día de cualquier mes —28/29/30/31— sin lógica extra en las fechas.
 */
export const LAST_DAY_OF_MONTH = 99;

/** ¿Este dueDay representa "último día del mes"? */
export const isLastDayOfMonth = (dueDay: number): boolean => dueDay >= LAST_DAY_OF_MONTH;

/** Último día real del mes objetivo (m: 0-11). Maneja meses cortos y bisiestos. */
export const lastDayOfMonth = (y: number, m: number): number =>
  new Date(y, m + 1, 0).getDate();

/**
 * Día de vencimiento efectivo para un mes/año dados: el día configurado,
 * acotado al último día real de ese mes (ej. dueDay 31 en febrero → 28/29).
 */
export const effectiveDueDay = (dueDay: number, y: number, m: number): number =>
  Math.min(dueDay, lastDayOfMonth(y, m));

/** Normaliza una fecha al día local para comparaciones de calendario. */
export const localCalendarDay = (date: Date): Date =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate());

/** Fecha programada del período actual (puede quedar en pasado si está vencido). */
export const getScheduledDueDate = (
  payment: RecurringPayment,
  refDate: Date = new Date()
): Date => {
  const reference = localCalendarDay(refDate);
  const year = reference.getFullYear();
  const month = payment.frequency === 'yearly'
    ? getYearlyAnchorMonth(payment, reference.getMonth())
    : reference.getMonth();
  return new Date(year, month, effectiveDueDay(payment.dueDay, year, month));
};

/** Diferencia de días calendario, inmune a la hora del día y a DST. */
export const calendarDayDifference = (from: Date, to: Date): number => {
  const fromDay = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const toDay = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((toDay - fromDay) / (1000 * 60 * 60 * 24));
};

/**
 * Mes ancla de vencimiento para pagos anuales: el mes en que se configuró
 * (payment.createdAt). Si no hay createdAt, fallback al mes de referencia.
 */
export const getYearlyAnchorMonth = (
  payment: RecurringPayment,
  fallbackMonth: number
): number =>
  payment.createdAt ? new Date(payment.createdAt).getMonth() : fallbackMonth;

/**
 * Calcular próxima fecha de vencimiento (inclusiva del día de hoy: si el día
 * de vencimiento es hoy, devuelve hoy).
 *
 * - yearly: mes anclado en createdAt (#8); si no hay createdAt, se ancla al mes
 *   de la fecha de referencia. Día acotado al último día real del mes (#7).
 * - monthly: este mes si aún no pasó el día; si no, el mes siguiente. Día
 *   acotado al último día real del mes objetivo (#7).
 *
 * @param refDate Fecha de referencia (default: hoy). Permite tests deterministas.
 */
export const getNextDueDate = (
  payment: RecurringPayment,
  refDate: Date = new Date()
): Date => {
  const reference = localCalendarDay(refDate);
  const currentMonth = reference.getMonth();
  const currentYear = reference.getFullYear();

  if (payment.frequency === 'yearly') {
    // #8: anclar el mes de vencimiento al mes en que se configuró el pago.
    const anchorMonth = getYearlyAnchorMonth(payment, currentMonth);
    // #7: acotar al último día real del mes objetivo.
    const dueThisYear = new Date(
      currentYear,
      anchorMonth,
      effectiveDueDay(payment.dueDay, currentYear, anchorMonth)
    );
    if (reference <= dueThisYear) return dueThisYear;
    const nextYear = currentYear + 1;
    return new Date(
      nextYear,
      anchorMonth,
      effectiveDueDay(payment.dueDay, nextYear, anchorMonth)
    );
  }

  // monthly — #7: acotar al último día real del mes objetivo en cada rama.
  const dueThisMonth = new Date(
    currentYear,
    currentMonth,
    effectiveDueDay(payment.dueDay, currentYear, currentMonth)
  );
  if (reference <= dueThisMonth) return dueThisMonth;
  return new Date(
    currentYear,
    currentMonth + 1,
    effectiveDueDay(payment.dueDay, currentYear, currentMonth + 1)
  );
};

/**
 * Ventana del ciclo de facturación que contiene la fecha de referencia.
 * Devuelve [inicio, fin) donde:
 *  - fin = próximo vencimiento (exclusivo)
 *  - inicio = vencimiento del ciclo anterior (inclusivo)
 * Para 'monthly' el periodo es 1 mes; para 'yearly' el mes de vencimiento
 * se ancla en payment.createdAt (#8) y el periodo es 1 año.
 * El día se acota al último día real de cada mes (#7).
 *
 * @param refDate Fecha de referencia (default: hoy). Permite tests deterministas.
 */
export const getCycleWindow = (
  payment: RecurringPayment,
  refDate: Date = new Date()
): { start: Date; end: Date } => {
  const reference = localCalendarDay(refDate);
  const refYear = reference.getFullYear();
  const refMonth = reference.getMonth();

  if (payment.frequency === 'yearly') {
    const anchorMonth = getYearlyAnchorMonth(payment, refMonth);
    // Vencimiento de este año (en el mes ancla)
    const dueThisYear = new Date(
      refYear,
      anchorMonth,
      effectiveDueDay(payment.dueDay, refYear, anchorMonth)
    );
    if (reference >= dueThisYear) {
      // El ciclo actual empezó en el vencimiento de este año
      const nextYear = refYear + 1;
      return {
        start: dueThisYear,
        end: new Date(
          nextYear,
          anchorMonth,
          effectiveDueDay(payment.dueDay, nextYear, anchorMonth)
        ),
      };
    }
    // El ciclo actual empezó en el vencimiento del año anterior
    const prevYear = refYear - 1;
    return {
      start: new Date(
        prevYear,
        anchorMonth,
        effectiveDueDay(payment.dueDay, prevYear, anchorMonth)
      ),
      end: dueThisYear,
    };
  }

  // monthly
  const dueThisMonth = new Date(
    refYear,
    refMonth,
    effectiveDueDay(payment.dueDay, refYear, refMonth)
  );
  if (reference >= dueThisMonth) {
    return {
      start: dueThisMonth,
      end: new Date(
        refYear,
        refMonth + 1,
        effectiveDueDay(payment.dueDay, refYear, refMonth + 1)
      ),
    };
  }
  return {
    start: new Date(
      refYear,
      refMonth - 1,
      effectiveDueDay(payment.dueDay, refYear, refMonth - 1)
    ),
    end: dueThisMonth,
  };
};

/**
 * Clave estable que identifica el CICLO de facturación que contiene refDate.
 * Es el inicio de la ventana (`getCycleWindow().start`, el vencimiento que abrió
 * el ciclo), serializado como `YYYY-M-D`. Estable: dos fechas del mismo ciclo
 * —aunque crucen el borde de mes— dan la misma clave.
 *
 * Se estampa en `transaction.recurringCycle` cuando el usuario marca/vincula un
 * pago desde la tarjeta, para fijar el ciclo sin depender de en qué ventana cae
 * la fecha real del pago (pago anticipado/atrasado).
 */
export const cycleKey = (
  payment: RecurringPayment,
  refDate: Date = new Date()
): string => {
  const { start } = getCycleWindow(payment, refDate);
  return `${start.getFullYear()}-${start.getMonth()}-${start.getDate()}`;
};

/** Convierte un valor de fecha a Date válida, o `null` si es corrupta (`Invalid Date`). */
export const toValidDate = (
  value: Date | string | number | null | undefined,
): Date | null => {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
};

/** Clave mensual canónica `YYYY-MM` en hora local. */
export const monthKeyOf = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;

/**
 * Fecha de vencimiento de un pago periódico dentro de un mes/año concretos.
 * Devuelve `null` si el pago está inactivo o si es anual y no corresponde a ese mes.
 */
export const recurringDueDateForMonth = (
  payment: RecurringPayment,
  year: number,
  month: number,
): Date | null => {
  if (!payment.isActive) return null;
  if (payment.frequency === 'yearly' && getYearlyAnchorMonth(payment, month) !== month) {
    return null;
  }
  return new Date(year, month, effectiveDueDay(payment.dueDay, year, month));
};

/**
 * Indexa una sola vez las transacciones pagadas vinculadas a pagos periódicos
 * por `recurringPaymentId`, reduciendo verificaciones de O(R * T) a O(T + R).
 */
export const indexPaidRecurringTransactions = (
  transactions: readonly Transaction[],
): Map<string, Transaction[]> => {
  const index = new Map<string, Transaction[]>();
  for (const tx of transactions) {
    if (!tx.paid || !tx.recurringPaymentId) continue;
    const bucket = index.get(tx.recurringPaymentId);
    if (bucket) bucket.push(tx);
    else index.set(tx.recurringPaymentId, [tx]);
  }
  return index;
};

/**
 * Determina si un pago periódico ya fue pagado en el ciclo que contiene `referenceDate`.
 * Acepta un índice preconstruido (`O(1)` por pago) o la lista de transacciones.
 */
export const isRecurringPaidForCycle = (
  payment: RecurringPayment,
  source: readonly Transaction[] | ReadonlyMap<string, readonly Transaction[]>,
  referenceDate: Date,
): boolean => {
  if (!payment.id) return false;
  const candidates: readonly Transaction[] = source instanceof Map
    ? (source.get(payment.id) ?? [])
    : source;
  if (candidates.length === 0) return false;

  const targetKey = cycleKey(payment, referenceDate);
  const { start, end } = getCycleWindow(payment, referenceDate);
  const startMs = start.getTime();
  const endMs = end.getTime();

  return candidates.some(t => {
    if (!t.paid || t.recurringPaymentId !== payment.id) return false;
    if (t.recurringCycle) return t.recurringCycle === targetKey;
    const txDate = toValidDate(t.date);
    if (!txDate) return false;
    const time = txDate.getTime();
    return time >= startMs && time < endMs;
  });
};

/**
 * Determina si un pago periódico vencido en el mes calendario `(year, month)`
 * ya fue pagado para ESE mes (sin confundirlo con un pago del ciclo anterior
 * cuando `referenceDate` aún es anterior a `dueDay`).
 */
export const isRecurringPaidForMonth = (
  payment: RecurringPayment,
  source: readonly Transaction[] | ReadonlyMap<string, readonly Transaction[]>,
  year: number,
  month: number,
): boolean => {
  if (!payment.id) return false;
  const dueDate = recurringDueDateForMonth(payment, year, month);
  if (!dueDate) return false;

  const candidates: readonly Transaction[] = source instanceof Map
    ? (source.get(payment.id) ?? [])
    : source;
  if (candidates.length === 0) return false;

  const targetCycleKey = cycleKey(payment, dueDate);
  const targetMonthKey = monthKeyOf(dueDate);

  return candidates.some(t => {
    if (!t.paid || t.recurringPaymentId !== payment.id) return false;
    if (t.recurringCycle) {
      return t.recurringCycle === targetCycleKey || t.recurringCycle === targetMonthKey;
    }
    const txDate = toValidDate(t.date);
    if (!txDate) return false;
    return monthKeyOf(txDate) === targetMonthKey;
  });
};
