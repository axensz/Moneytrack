import { describe, expect, it } from 'vitest';
import type { Budget, RecurringPayment, Transaction } from '../../types/finance';
import type { AccountPlanSnapshot } from '../../utils/financialPlanIntelligence';
import {
  buildMonthlySalaryPlan,
  computeBudgetSyncDiff,
  isPayrollAdvanceTransaction,
} from '../../utils/salarySpendingPlan';

const makeTx = (overrides: Partial<Transaction>): Transaction => ({
  id: `tx-${Math.random().toString(36).slice(2, 8)}`,
  type: 'expense',
  amount: 50_000,
  category: 'Alimentación',
  description: 'Compra',
  date: new Date('2026-12-05T12:00:00'),
  paid: true,
  accountId: 'acc-bc',
  ...overrides,
});

const makeRecurring = (overrides: Partial<RecurringPayment>): RecurringPayment => ({
  id: `rp-${Math.random().toString(36).slice(2, 8)}`,
  name: 'Internet',
  amount: 100_000,
  category: 'Servicios',
  accountId: 'acc-bc',
  dueDay: 15,
  frequency: 'monthly',
  isActive: true,
  createdAt: new Date('2026-01-01'),
  ...overrides,
});

describe('salarySpendingPlan — detección automática de salario, adelantos y prima', () => {
  it('descuenta adelantos Pexto/Payflow y separa prima de diciembre sin restarla del salario restante', () => {
    const transactions: Transaction[] = [
      // Noviembre cerrado: 2 adelantos Pexto (categorizados como Transferencia) + nómina día 25
      makeTx({
        id: 'nov-pexto-1',
        type: 'income',
        amount: 622_000,
        category: 'Transferencia',
        description: 'TRANSF DE Pexto Colombia SAS',
        date: new Date('2026-11-06T12:00:00'),
      }),
      makeTx({
        id: 'nov-pexto-2',
        type: 'income',
        amount: 746_000,
        category: 'Transferencia',
        description: 'TRANSF DE Pexto Colombia SAS',
        date: new Date('2026-11-12T12:00:00'),
      }),
      makeTx({
        id: 'nov-nomina',
        type: 'income',
        amount: 2_365_580,
        category: 'Salario',
        description: 'PAGO DE NOMI PRAGMA S A',
        date: new Date('2026-11-25T12:00:00'),
      }),
      // Diciembre en curso: prima el 4 dic + adelanto Pexto el 6 dic
      makeTx({
        id: 'dec-prima',
        type: 'income',
        amount: 2_010_000,
        category: 'Salario',
        description: 'PAGO DE NOMI PRAGMA S A',
        date: new Date('2026-12-04T12:00:00'),
      }),
      makeTx({
        id: 'dec-pexto',
        type: 'income',
        amount: 700_000,
        category: 'Freelance',
        description: 'TRANSF DE Pexto Colombia SAS',
        date: new Date('2026-12-06T12:00:00'),
      }),
      // Gastos históricos para ponderación de categorías variables
      makeTx({
        id: 'nov-food',
        amount: 550_000,
        category: 'Alimentación',
        date: new Date('2026-11-15T12:00:00'),
      }),
      makeTx({
        id: 'nov-trans',
        amount: 220_000,
        category: 'Transporte',
        date: new Date('2026-11-16T12:00:00'),
      }),
      makeTx({
        id: 'dec-food',
        amount: 120_000,
        category: 'Alimentación',
        date: new Date('2026-12-07T12:00:00'),
      }),
    ];

    const accounts: AccountPlanSnapshot[] = [
      { id: 'acc-bc', name: 'Bancolombia', type: 'savings', balance: 241_705 },
      {
        id: 'acc-nu',
        name: 'Nu Crédito',
        type: 'credit',
        balance: 0,
        creditLimit: 13_150_000,
        creditUsed: 3_382_825,
        interestRate: 23.99,
      },
      {
        id: 'acc-gold',
        name: 'Gold',
        type: 'credit',
        balance: 0,
        creditLimit: 10_000_000,
        creditUsed: 999_999,
        archived: true,
      },
    ];

    const recurringPayments: RecurringPayment[] = [
      makeRecurring({ id: 'rp-mama', name: 'Mamá', amount: 500_000, category: 'Vivienda', dueDay: 28 }),
      makeRecurring({ id: 'rp-icetex', name: 'ICETEX', amount: 235_472, category: 'Educación', dueDay: 5 }),
      makeRecurring({ id: 'rp-gym', name: 'Gym', amount: 85_000, category: 'Salud', dueDay: 15 }),
    ];

    const plan = buildMonthlySalaryPlan({
      transactions,
      declaredIncome: 3_733_580,
      recurringPayments,
      accounts,
      referenceDate: new Date('2026-12-09T12:00:00'),
    });

    expect(isPayrollAdvanceTransaction(transactions[0])).toBe(true);
    expect(isPayrollAdvanceTransaction(transactions[4])).toBe(true);
    expect(plan.detectedMonthlySalary).toBe(3_733_580);
    expect(plan.typicalPayday).toBe(25);
    expect(plan.isBiweekly).toBe(false);
    expect(plan.advancesReceivedThisMonth).toBe(700_000);
    expect(plan.bonusReceivedThisMonth).toBe(2_010_000);
    expect(plan.regularSalaryReceivedThisMonth).toBe(0);
    expect(plan.remainingSalaryThisMonth).toBe(3_033_580);
    expect(plan.cycleStatus).toBe('partial');
    expect(plan.daysUntilPayday).toBe(16);

    // Ignora cuenta archivada Gold en deuda de tarjetas
    expect(plan.creditCardDebtTotal).toBe(3_382_825);
    expect(plan.liquidAvailableNow).toBe(241_705);
    expect(plan.fixedCommitmentsTotal).toBe(820_472);
    expect(plan.recommendedCreditPaydown).toBeGreaterThan(0);
    expect(plan.recommendedSavings).toBeGreaterThan(0);
    expect(plan.variableSpendingCap).toBeGreaterThan(0);
    expect(plan.variableSpentThisMonth).toBe(120_000);
    expect(plan.safeWeeklySpend).toBeGreaterThan(0);
    expect(plan.safeDailySpend).toBeGreaterThan(0);

    // El reparto del restante por llegar suma exactamente `remainingSalaryThisMonth`
    expect(plan.remainingSalaryBreakdown).not.toBeNull();
    const bd = plan.remainingSalaryBreakdown!;
    expect(
      bd.forPendingFixed + bd.forVariableRemaining + bd.forCreditPaydown + bd.forSavings,
    ).toBeCloseTo(plan.remainingSalaryThisMonth, 2);

    // Topes por categoría excluyen fijos puros (Vivienda/Educación/Servicios)
    expect(plan.categoryAllocations.some(c => c.category === 'Alimentación')).toBe(true);
    expect(plan.categoryAllocations.some(c => c.category === 'Vivienda')).toBe(false);
    const foodAlloc = plan.categoryAllocations.find(c => c.category === 'Alimentación')!;
    expect(foodAlloc.spentThisMonth).toBe(120_000);
    expect(foodAlloc.remainingThisMonth).toBe(Math.max(0, foodAlloc.monthlyLimit - 120_000));
  });

  it('marca el ciclo completado cuando llega la nómina final del mes y proyecta el siguiente mes', () => {
    const transactions: Transaction[] = [
      makeTx({
        id: 'nov-nomina',
        type: 'income',
        amount: 3_733_580,
        category: 'Salario',
        description: 'PAGO DE NOMI PRAGMA',
        date: new Date('2026-11-25T12:00:00'),
      }),
      makeTx({
        id: 'dec-pexto',
        type: 'income',
        amount: 700_000,
        category: 'Salario',
        description: 'Pexto Colombia SAS',
        date: new Date('2026-12-06T12:00:00'),
      }),
      makeTx({
        id: 'dec-nomina',
        type: 'income',
        amount: 3_033_580,
        category: 'Salario',
        description: 'PAGO DE NOMI PRAGMA',
        date: new Date('2026-12-25T12:00:00'),
      }),
    ];

    const plan = buildMonthlySalaryPlan({
      transactions,
      declaredIncome: 3_733_580,
      referenceDate: new Date('2026-12-26T12:00:00'),
    });

    expect(plan.remainingSalaryThisMonth).toBe(0);
    expect(plan.cycleStatus).toBe('completed');
    expect(plan.receivedPct).toBe(100);
    expect(plan.remainingSalaryBreakdown).toBeNull();
    expect(plan.nextPaydayDate.getFullYear()).toBe(2027);
    expect(plan.nextPaydayDate.getMonth()).toBe(0); // enero
    expect(plan.nextPaydayDate.getDate()).toBe(25);
  });

  it('reconoce nómina quincenal y NO clasifica la primera quincena de diciembre como prima', () => {
    const transactions: Transaction[] = [
      makeTx({ type: 'income', amount: 1_500_000, category: 'Salario', date: new Date('2026-10-15T12:00:00') }),
      makeTx({ type: 'income', amount: 1_500_000, category: 'Salario', date: new Date('2026-10-30T12:00:00') }),
      makeTx({ type: 'income', amount: 1_500_000, category: 'Salario', date: new Date('2026-11-15T12:00:00') }),
      makeTx({ type: 'income', amount: 1_500_000, category: 'Salario', date: new Date('2026-11-30T12:00:00') }),
      makeTx({ type: 'income', amount: 1_500_000, category: 'Salario', date: new Date('2026-12-15T12:00:00') }),
    ];

    const plan = buildMonthlySalaryPlan({
      transactions,
      declaredIncome: 3_000_000,
      referenceDate: new Date('2026-12-16T12:00:00'),
    });

    expect(plan.isBiweekly).toBe(true);
    expect(plan.bonusReceivedThisMonth).toBe(0);
    expect(plan.regularSalaryReceivedThisMonth).toBe(1_500_000);
    expect(plan.remainingSalaryThisMonth).toBe(1_500_000);
  });

  it('sin deuda de tarjeta prioriza 20% de ahorro y deja abono TC en 0', () => {
    const plan = buildMonthlySalaryPlan({
      transactions: [makeTx({ amount: 300_000, category: 'Alimentación', date: new Date('2026-11-15T12:00:00') })],
      declaredIncome: 2_000_000,
      recurringPayments: [makeRecurring({ amount: 400_000, category: 'Vivienda', dueDay: 10 })],
      accounts: [{ id: 'acc-bc', name: 'Bancolombia', type: 'savings', balance: 500_000 }],
      referenceDate: new Date('2026-12-05T12:00:00'),
    });

    expect(plan.recommendedCreditPaydown).toBe(0);
    expect(plan.recommendedSavings).toBe(400_000);
    expect(plan.variableSpendingCap).toBe(1_200_000);
  });

  it('excluye Transferencia y categorías 100% cubiertas por un pago recurrente (p. ej. Gimnasio) de los topes variables', () => {
    const plan = buildMonthlySalaryPlan({
      transactions: [
        makeTx({ amount: 500_000, category: 'Alimentación', date: new Date('2026-11-10T12:00:00') }),
        makeTx({ amount: 300_000, category: 'Transferencia', date: new Date('2026-11-12T12:00:00') }),
        makeTx({ amount: 85_000, category: 'Gimnasio', date: new Date('2026-11-15T12:00:00') }),
        makeTx({ amount: 180_000, category: 'Transporte', date: new Date('2026-11-18T12:00:00') }),
      ],
      declaredIncome: 3_000_000,
      recurringPayments: [
        makeRecurring({ name: 'Gym', amount: 85_000, category: 'Gimnasio', dueDay: 15 }),
      ],
      expenseCategories: ['Alimentación', 'Transporte', 'Gimnasio', 'Entretenimiento'],
      referenceDate: new Date('2026-12-09T12:00:00'),
    });

    const cats = plan.categoryAllocations.map(c => c.category);
    expect(cats).toContain('Alimentación');
    expect(cats).toContain('Transporte');
    expect(cats).not.toContain('Transferencia');
    expect(cats).not.toContain('Gimnasio');
  });

  it('INV-4 y INV-5: no descuenta doble los recurrentes mixtos y separa gastos fuera de tope con cuadre exacto 1:1', () => {
    const plan = buildMonthlySalaryPlan({
      transactions: [
        // Historial noviembre: Gimnasio tiene cuota fija $85k + suplementos $65k (= $150k total)
        makeTx({ amount: 500_000, category: 'Alimentación', date: new Date('2026-11-10T12:00:00') }),
        makeTx({ amount: 200_000, category: 'Transporte', date: new Date('2026-11-12T12:00:00') }),
        makeTx({ amount: 85_000, category: 'Gimnasio', recurringPaymentId: 'rp-gym', date: new Date('2026-11-15T12:00:00') }),
        makeTx({ amount: 65_000, category: 'Gimnasio', date: new Date('2026-11-20T12:00:00') }),
        // Diciembre actual: $120k en Alimentación + $50k en Transferencia (fuera de presupuesto)
        makeTx({ amount: 120_000, category: 'Alimentación', date: new Date('2026-12-06T12:00:00') }),
        makeTx({ amount: 50_000, category: 'Transferencia', date: new Date('2026-12-07T12:00:00') }),
      ],
      declaredIncome: 2_000_000,
      recurringPayments: [
        makeRecurring({ id: 'rp-gym', name: 'Gym', amount: 85_000, category: 'Gimnasio', dueDay: 15 }),
        makeRecurring({ id: 'rp-rent', name: 'Arriendo', amount: 415_000, category: 'Vivienda', dueDay: 1 }),
      ],
      expenseCategories: ['Alimentación', 'Transporte', 'Gimnasio'],
      referenceDate: new Date('2026-12-09T12:00:00'),
    });

    // INV-5: variableSpentThisMonth cuadra 1:1 con categorías presupuestadas; Transferencia va aparte
    expect(plan.variableSpentThisMonth).toBe(120_000);
    expect(plan.unbudgetedVariableSpentThisMonth).toBe(50_000);

    // INV-4: la suma de límites de categorías excede variableSpendingCap exactamente por el recurrente mixto ($85k ≈ $80-90k redondeado)
    // sin quitarle cupo a Alimentación/Transporte
    const gymAlloc = plan.categoryAllocations.find(c => c.category === 'Gimnasio')!;
    expect(gymAlloc).toBeDefined();
    expect(gymAlloc.monthlyLimit).toBeGreaterThanOrEqual(85_000);
    const totalLimits = plan.categoryAllocations.reduce((s, c) => s + c.monthlyLimit, 0);
    expect(totalLimits).toBeGreaterThan(plan.variableSpendingCap);
  });

  it('INV-7: ignora fechas inválidas (Invalid Date), proyecta quincena día 15 antes de cobrarla y no descarta salario previo a un aumento como prima', () => {
    // 1. Invalid Date no produce NaN
    const withInvalidDate = buildMonthlySalaryPlan({
      transactions: [
        makeTx({ type: 'income', amount: 2_000_000, category: 'Salario', date: new Date('invalid-date') }),
        makeTx({ type: 'income', amount: 2_000_000, category: 'Salario', date: new Date('2026-11-25T12:00:00') }),
      ],
      declaredIncome: 2_000_000,
      referenceDate: new Date('2026-12-05T12:00:00'),
    });
    expect(Number.isFinite(withInvalidDate.typicalPayday)).toBe(true);
    expect(Number.isFinite(withInvalidDate.daysUntilPayday)).toBe(true);
    expect(Number.isFinite(withInvalidDate.remainingSalaryThisMonth)).toBe(true);

    // 2. Nómina quincenal día 5 proyecta día 15 (no día 30)
    const biweeklyEarly = buildMonthlySalaryPlan({
      transactions: [
        makeTx({ type: 'income', amount: 1_500_000, category: 'Salario', date: new Date('2026-10-15T12:00:00') }),
        makeTx({ type: 'income', amount: 1_500_000, category: 'Salario', date: new Date('2026-10-30T12:00:00') }),
        makeTx({ type: 'income', amount: 1_500_000, category: 'Salario', date: new Date('2026-11-15T12:00:00') }),
        makeTx({ type: 'income', amount: 1_500_000, category: 'Salario', date: new Date('2026-11-30T12:00:00') }),
      ],
      declaredIncome: 3_000_000,
      referenceDate: new Date('2026-12-05T12:00:00'),
    });
    expect(biweeklyEarly.isBiweekly).toBe(true);
    expect(biweeklyEarly.nextPaydayDate.getDate()).toBe(15);
    expect(biweeklyEarly.daysUntilPayday).toBe(10);

    // 3. Salario regular de junio antes de un gran aumento (declaredIncome = 5M vs junio 2M) no se descarta como prima
    const raiseHistory = buildMonthlySalaryPlan({
      transactions: [
        makeTx({ type: 'income', amount: 2_000_000, category: 'Salario', date: new Date('2026-05-25T12:00:00') }),
        makeTx({ type: 'income', amount: 2_000_000, category: 'Salario', date: new Date('2026-06-14T12:00:00') }),
      ],
      declaredIncome: 5_000_000,
      referenceDate: new Date('2026-07-05T12:00:00'),
    });
    expect(raiseHistory.detectedMonthlySalary).toBe(2_000_000);
  });
});

describe('computeBudgetSyncDiff — sincronización automática segura', () => {
  const allocations = [
    {
      category: 'Alimentación',
      group: 'need' as const,
      monthlyLimit: 550_000,
      weeklyLimit: 127_000,
      spentThisMonth: 100_000,
      remainingThisMonth: 450_000,
      pctUsed: 18,
      status: 'ok' as const,
      historicalMonthlyAvg: 600_000,
    },
    {
      category: 'Transporte',
      group: 'need' as const,
      monthlyLimit: 250_000,
      weeklyLimit: 58_000,
      spentThisMonth: 50_000,
      remainingThisMonth: 200_000,
      pctUsed: 20,
      status: 'ok' as const,
      historicalMonthlyAvg: 240_000,
    },
    {
      category: 'Entretenimiento',
      group: 'want' as const,
      monthlyLimit: 150_000,
      weeklyLimit: 35_000,
      spentThisMonth: 0,
      remainingThisMonth: 150_000,
      pctUsed: 0,
      status: 'ok' as const,
      historicalMonthlyAvg: 180_000,
    },
  ];

  it('crea faltantes, actualiza activos con diferencia >= 5.000 y respeta presupuestos pausados', () => {
    const existing: Budget[] = [
      { id: 'b-food', category: 'Alimentación', monthlyLimit: 552_000, isActive: true }, // diff < 5k → unchanged
      { id: 'b-trans', category: 'Transporte', monthlyLimit: 350_000, isActive: true }, // diff 100k → update
      { id: 'b-ent', category: 'Entretenimiento', monthlyLimit: 90_000, isActive: false }, // paused → skip!
    ];

    const diff = computeBudgetSyncDiff(allocations, existing);

    expect(diff.toCreate).toEqual([]);
    expect(diff.toUpdate).toEqual([
      { id: 'b-trans', category: 'Transporte', previousLimit: 350_000, nextLimit: 250_000 },
    ]);
    expect(diff.unchangedCount).toBe(1);
    expect(diff.skippedInactiveCount).toBe(1);
    expect(diff.hasChanges).toBe(true);
    expect(diff.fingerprint).toBe('u:b-trans=250000');
  });

  it('crea todos los presupuestos cuando el usuario aún no tiene ninguno configurado', () => {
    const diff = computeBudgetSyncDiff(allocations, []);

    expect(diff.toCreate).toHaveLength(3);
    expect(diff.toUpdate).toHaveLength(0);
    expect(diff.hasChanges).toBe(true);
  });
});

describe('H1 — evaluación mensual de compromisos fijos sin falsos pagados del mes anterior', () => {
  it('el día 1 y el día 9 mantiene pendiente un compromiso mensual con dueDay futuro pagado el mes anterior', () => {
    const recurringPayments: RecurringPayment[] = [
      makeRecurring({ id: 'rp-rent', name: 'Arriendo', amount: 500_000, category: 'Vivienda', dueDay: 15 }),
      makeRecurring({ id: 'rp-net', name: 'Internet', amount: 120_000, category: 'Servicios', dueDay: 20 }),
    ];
    const transactions: Transaction[] = [
      makeTx({
        id: 'may-rent',
        amount: 500_000,
        category: 'Vivienda',
        recurringPaymentId: 'rp-rent',
        date: new Date('2026-05-15T12:00:00'),
      }),
      makeTx({
        id: 'may-net',
        amount: 120_000,
        category: 'Servicios',
        recurringPaymentId: 'rp-net',
        recurringCycle: '2026-4-20',
        date: new Date('2026-05-20T12:00:00'),
      }),
    ];

    for (const day of ['2026-06-01T12:00:00', '2026-06-09T12:00:00']) {
      const plan = buildMonthlySalaryPlan({
        transactions,
        declaredIncome: 3_000_000,
        recurringPayments,
        referenceDate: new Date(day),
      });

      expect(plan.fixedCommitmentsTotal).toBe(620_000);
      expect(plan.fixedPaidThisMonth).toBe(0);
      expect(plan.fixedPendingThisMonth).toBe(620_000);
      expect(plan.remainingSalaryBreakdown?.forPendingFixed).toBe(620_000);
    }
  });

  it('reconoce pago anticipado dentro del mismo mes calendario y mantiene pendiente un anual pagado el año anterior', () => {
    const recurringPayments: RecurringPayment[] = [
      makeRecurring({ id: 'rp-rent', name: 'Arriendo', amount: 500_000, category: 'Vivienda', dueDay: 15 }),
      makeRecurring({
        id: 'rp-soat',
        name: 'SOAT',
        amount: 400_000,
        category: 'Transporte',
        dueDay: 20,
        frequency: 'yearly',
        createdAt: new Date('2025-06-10T12:00:00'),
      }),
    ];
    const transactions: Transaction[] = [
      makeTx({
        id: 'june-early-rent',
        amount: 500_000,
        category: 'Vivienda',
        recurringPaymentId: 'rp-rent',
        date: new Date('2026-06-03T12:00:00'),
      }),
      makeTx({
        id: 'soat-2025',
        amount: 400_000,
        category: 'Transporte',
        recurringPaymentId: 'rp-soat',
        date: new Date('2025-06-20T12:00:00'),
      }),
    ];

    const plan = buildMonthlySalaryPlan({
      transactions,
      declaredIncome: 3_000_000,
      recurringPayments,
      referenceDate: new Date('2026-06-05T12:00:00'),
    });

    expect(plan.fixedCommitmentsTotal).toBe(900_000);
    expect(plan.fixedPaidThisMonth).toBe(500_000);
    expect(plan.fixedPendingThisMonth).toBe(400_000);
  });
});

describe('M2 y M3 — casos borde de quincena, fecha vencida, ingreso cero, anuales y tope pequeño', () => {
  it('M2: respeta paydayOverride explícito en nómina quincenal', () => {
    const transactions: Transaction[] = [
      makeTx({ type: 'income', amount: 1_500_000, category: 'Salario', date: new Date('2026-10-15T12:00:00') }),
      makeTx({ type: 'income', amount: 1_500_000, category: 'Salario', date: new Date('2026-10-30T12:00:00') }),
      makeTx({ type: 'income', amount: 1_500_000, category: 'Salario', date: new Date('2026-11-15T12:00:00') }),
      makeTx({ type: 'income', amount: 1_500_000, category: 'Salario', date: new Date('2026-11-30T12:00:00') }),
    ];

    const plan = buildMonthlySalaryPlan({
      transactions,
      declaredIncome: 3_000_000,
      payday: 27,
      referenceDate: new Date('2026-12-05T12:00:00'),
    });

    expect(plan.isBiweekly).toBe(true);
    expect(plan.typicalPayday).toBe(27);
    expect(plan.nextPaydayDate.getDate()).toBe(12);
  });

  it('M2: marca isPaydayOverdue cuando ya pasó la fecha esperada del mes y aún falta salario', () => {
    const plan = buildMonthlySalaryPlan({
      transactions: [
        makeTx({ type: 'income', amount: 2_000_000, category: 'Salario', date: new Date('2026-05-15T12:00:00') }),
      ],
      declaredIncome: 2_000_000,
      payday: 15,
      referenceDate: new Date('2026-06-20T12:00:00'),
    });

    expect(plan.remainingSalaryThisMonth).toBe(2_000_000);
    expect(plan.isPaydayOverdue).toBe(true);
  });

  it('M2: marca cycleStatus como pending (no completed) cuando monthlySalaryBase <= 0', () => {
    const plan = buildMonthlySalaryPlan({
      transactions: [],
      declaredIncome: 0,
      referenceDate: new Date('2026-06-10T12:00:00'),
    });

    expect(plan.monthlySalaryBase).toBe(0);
    expect(plan.cycleStatus).toBe('pending');
  });

  it('M3: incluye pagos periódicos anuales vencidos este mes en el tope de su categoría variable sin falso exceeded', () => {
    const soat = makeRecurring({
      id: 'rp-soat',
      name: 'SOAT',
      amount: 400_000,
      category: 'Transporte',
      dueDay: 10,
      frequency: 'yearly',
      createdAt: new Date('2025-06-05T12:00:00'),
    });

    const plan = buildMonthlySalaryPlan({
      transactions: [
        makeTx({ amount: 800_000, category: 'Alimentación', date: new Date('2026-05-10T12:00:00') }),
        makeTx({ amount: 100_000, category: 'Transporte', date: new Date('2026-05-12T12:00:00') }),
        makeTx({
          amount: 400_000,
          category: 'Transporte',
          recurringPaymentId: 'rp-soat',
          date: new Date('2026-06-10T12:00:00'),
        }),
        makeTx({ amount: 50_000, category: 'Transporte', date: new Date('2026-06-11T12:00:00') }),
      ],
      declaredIncome: 1_500_000,
      recurringPayments: [soat],
      expenseCategories: ['Alimentación', 'Transporte'],
      referenceDate: new Date('2026-06-12T12:00:00'),
    });

    const transportAlloc = plan.categoryAllocations.find(c => c.category === 'Transporte');
    expect(transportAlloc).toBeDefined();
    expect(transportAlloc!.monthlyLimit).toBeGreaterThanOrEqual(450_000);
    expect(transportAlloc!.status).not.toBe('exceeded');
  });

  it('M3: con variableSpendingCap pequeño (< ranked.length * minCap), la suma asignada nunca supera variableSpendingCap', () => {
    const plan = buildMonthlySalaryPlan({
      transactions: [
        makeTx({ amount: 200_000, category: 'Alimentación', date: new Date('2026-05-05T12:00:00') }),
        makeTx({ amount: 150_000, category: 'Transporte', date: new Date('2026-05-06T12:00:00') }),
        makeTx({ amount: 120_000, category: 'Salud', date: new Date('2026-05-07T12:00:00') }),
        makeTx({ amount: 100_000, category: 'Entretenimiento', date: new Date('2026-05-08T12:00:00') }),
        makeTx({ amount: 90_000, category: 'Compras', date: new Date('2026-05-09T12:00:00') }),
      ],
      declaredIncome: 1_015_000,
      recurringPayments: [
        makeRecurring({ amount: 1_000_000, category: 'Vivienda', dueDay: 1 }),
      ],
      expenseCategories: ['Alimentación', 'Transporte', 'Salud', 'Entretenimiento', 'Compras'],
      referenceDate: new Date('2026-06-10T12:00:00'),
    });

    expect(plan.variableSpendingCap).toBeGreaterThan(0);
    expect(plan.variableSpendingCap).toBeLessThan(25_000);
    const totalAllocated = plan.categoryAllocations.reduce((sum, item) => sum + item.monthlyLimit, 0);
    expect(totalAllocated).toBeLessThanOrEqual(plan.variableSpendingCap);
  });
});
