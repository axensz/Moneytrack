import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Account, Budget, RecurringPayment, Transaction } from '../../types/finance';
import type { BudgetStatus } from '../../hooks/useBudgets';
import type { PlanConfig } from '../../hooks/useFinancialPlan';
import { BudgetsView } from '../../components/views/budgets/BudgetsView';
import { FinancialPlanView } from '../../components/views/financial-plan/FinancialPlanView';

const mocks = vi.hoisted(() => ({
  addBudget: vi.fn(),
  updateBudget: vi.fn(),
  deleteBudget: vi.fn(),
  saveConfig: vi.fn(),
  clearConfig: vi.fn(),
  errorToast: vi.fn(),
  successToast: vi.fn(),
  planConfig: { startMonth: '2026-06', declaredIncome: 1_000_000 } as PlanConfig | null,
  applyBudgetSuggestion: vi.fn(),
  draftApplied: vi.fn(),
  openPlan: vi.fn(),
  budgets: [] as Budget[],
  budgetStatuses: [] as BudgetStatus[],
  transactions: [] as Transaction[],
  recurringPayments: [] as RecurringPayment[],
  accounts: [] as Account[],
  hideBalances: false,
  budgetsHydrated: true,
  recurringHydrated: true,
}));

const tx = (overrides: Partial<Transaction>): Transaction => ({
  id: Math.random().toString(36).slice(2),
  type: 'expense',
  amount: 0,
  category: 'Otros',
  description: 'Test',
  date: new Date('2026-06-10'),
  paid: true,
  accountId: 'acc-1',
  ...overrides,
});

vi.mock('../../hooks/useFinanceSelectors', () => ({
  useBudgetsDomain: () => ({
    budgets: mocks.budgets,
    budgetsHydrated: mocks.budgetsHydrated,
    addBudget: mocks.addBudget,
    updateBudget: mocks.updateBudget,
    deleteBudget: mocks.deleteBudget,
    budgetStatuses: mocks.budgetStatuses,
    budgetStats: { active: 0, exceeded: 0, warning: 0, totalBudgeted: 0, totalSpent: 0 },
  }),
  useCategoryDomain: () => ({
    categories: {
      expense: ['Alimentación', 'Entretenimiento', 'Educacion'],
      income: ['Salario'],
    },
  }),
  useTransactionDomain: () => ({ transactions: mocks.transactions, balanceTransactions: mocks.transactions }),
  useAccountDomain: () => ({
    accounts: mocks.accounts,
    getAccountBalance: (accountId: string) => mocks.accounts.find(account => account.id === accountId)?.initialBalance ?? 0,
    getCreditUsed: () => 0,
    balancesReady: true,
  }),
  useRecurringDomain: () => ({
    recurringPayments: mocks.recurringPayments,
    recurringHydrated: mocks.recurringHydrated,
  }),
}));

vi.mock('../../contexts/UIPreferencesContext', () => ({
  useUIPreferences: () => ({ hideBalances: mocks.hideBalances }),
}));

vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ user: null, loading: false }),
}));

vi.mock('../../hooks/usePlanConfig', () => ({
  usePlanConfig: () => ({
    config: mocks.planConfig,
    loading: false,
    saveConfig: mocks.saveConfig,
    clearConfig: mocks.clearConfig,
  }),
}));

vi.mock('../../lib/gemini', () => ({
  isGeminiConfigured: () => false,
}));

vi.mock('../../utils/toastHelpers', () => ({
  showToast: { error: mocks.errorToast, success: mocks.successToast },
}));

describe('FinancialPlanView — plan financiero accionable', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-15T12:00:00'));
    mocks.hideBalances = false;
    mocks.budgetsHydrated = true;
    mocks.recurringHydrated = true;
    mocks.budgets = [];
    mocks.budgetStatuses = [];
    mocks.recurringPayments = [];
    mocks.accounts = [];
    mocks.planConfig = { startMonth: '2026-06', declaredIncome: 1_000_000 };
    mocks.saveConfig.mockReset().mockResolvedValue(true);
    mocks.clearConfig.mockReset().mockResolvedValue(true);
    mocks.transactions = [
      tx({ type: 'income', amount: 1_000_000, category: 'Salario' }),
      tx({ amount: 600_000, category: 'Alimentación' }),
      tx({ amount: 250_000, category: 'Entretenimiento' }),
    ];
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('muestra prioridad arriba y brechas 50/30/20 en Diagnóstico sin duplicar sugerencias de presupuesto ni cobros repetidos', () => {
    render(<FinancialPlanView />);

    expect(screen.getByText('Tu prioridad este mes')).toBeInTheDocument();
    expect(screen.queryByText('Acciones recomendadas')).not.toBeInTheDocument();
    expect(screen.queryByText('Usar sugerencia')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /diagnóstico/i }));
    expect(screen.getByText(/Faltan .*50\.000.* para llegar/)).toBeInTheDocument();
    expect(screen.getByText(/Te pasas por .*100\.000/)).toBeInTheDocument();
    expect(screen.queryByText('Cobros repetidos detectados')).not.toBeInTheDocument();
  });

  it('permite colapsar el plan financiero y navegar por pestañas internas', () => {
    render(<FinancialPlanView />);

    const planToggle = screen.getByRole('button', { name: /plan financiero/i });
    expect(planToggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('tablist', { name: /secciones del plan financiero/i })).toBeInTheDocument();

    fireEvent.click(planToggle);

    expect(planToggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('tablist', { name: /secciones del plan financiero/i })).not.toBeInTheDocument();
  });

  it('nombra el cierre del plan y formatea meses de fondo en formato local', () => {
    mocks.accounts = [{
      id: 'acc-liquid',
      name: 'Cuenta liquida',
      type: 'savings',
      isDefault: true,
      initialBalance: 999_999_934_999,
    }];

    render(<FinancialPlanView />);

    expect(screen.getByRole('button', { name: 'Cerrar plan' })).toHaveAttribute('aria-label', 'Cerrar plan');
    fireEvent.click(screen.getByRole('tab', { name: /proyección/i }));
    expect(screen.getByText(/1\.176\.470,5/)).toBeInTheDocument();
  });

  it('delega las sugerencias de presupuesto a Presupuestos sin abrir formularios propios en el plan', () => {
    render(<FinancialPlanView />);

    expect(screen.queryByText('Nuevo presupuesto')).not.toBeInTheDocument();
    expect(screen.queryByText('Presupuestos sugeridos')).not.toBeInTheDocument();
  });

  it('permite editar el sueldo sin reiniciar el plan', async () => {
    render(<FinancialPlanView />);

    fireEvent.click(screen.getByRole('button', { name: 'Editar sueldo' }));
    expect(screen.getByText('Las metas y sugerencias se recalcularán con este sueldo.')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'Sueldo mensual' }), { target: { value: '1200000' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
      await Promise.resolve();
    });

    expect(mocks.saveConfig).toHaveBeenCalledWith({ startMonth: '2026-06', declaredIncome: 1_200_000 });
    expect(screen.queryByRole('textbox', { name: 'Sueldo mensual' })).not.toBeInTheDocument();
  });

  it.each(['start', 'income', 'clear'] as const)('conserva la edición y avisa si falla %s', async operation => {
    if (operation === 'start') mocks.planConfig = null;
    const persist = operation === 'clear' ? mocks.clearConfig : mocks.saveConfig;
    persist.mockRejectedValueOnce(new Error('Permiso denegado'));
    render(<FinancialPlanView />);

    let submit: HTMLElement;
    let editor: HTMLElement;
    if (operation === 'start') {
      fireEvent.click(screen.getByRole('button', { name: 'Iniciar plan' }));
      editor = screen.getByPlaceholderText('Ej: 4.000.000');
      fireEvent.change(editor, { target: { value: '1200000' } });
      submit = screen.getByRole('button', { name: 'Iniciar' });
    } else if (operation === 'income') {
      fireEvent.click(screen.getByRole('button', { name: 'Editar sueldo' }));
      editor = screen.getByRole('textbox', { name: 'Sueldo mensual' });
      fireEvent.change(editor, { target: { value: '1200000' } });
      submit = screen.getByRole('button', { name: 'Guardar' });
    } else {
      fireEvent.click(screen.getByRole('button', { name: 'Cerrar plan' }));
      editor = screen.getByRole('dialog');
      submit = within(editor).getByRole('button', { name: 'Cerrar plan' });
    }

    await act(async () => { fireEvent.click(submit); });

    expect(editor).toBeInTheDocument();
    expect(mocks.errorToast).toHaveBeenCalled();
    expect(mocks.successToast).not.toHaveBeenCalled();
  });

  it('no cierra la edición ni anuncia éxito para un resultado de otra sesión', async () => {
    mocks.saveConfig.mockResolvedValueOnce(false);
    render(<FinancialPlanView />);
    fireEvent.click(screen.getByRole('button', { name: 'Editar sueldo' }));
    const editor = screen.getByRole('textbox', { name: 'Sueldo mensual' });
    fireEvent.change(editor, { target: { value: '1200000' } });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    });

    expect(editor).toBeInTheDocument();
    expect(mocks.errorToast).not.toHaveBeenCalled();
    expect(mocks.successToast).not.toHaveBeenCalled();
  });

  it('oculta montos de brechas y acciones cuando balances ocultos esta activo', () => {
    mocks.hideBalances = true;

    render(<FinancialPlanView />);

    expect(screen.queryByText(/100\.000/)).not.toBeInTheDocument();
    expect(screen.queryByText(/50\.000/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /diagnóstico/i }));
    expect(screen.getByText(/Te pasas por .*••••••/)).toBeInTheDocument();
    expect(screen.getByText(/Faltan .*••••••.* para llegar/)).toBeInTheDocument();
    expect(screen.queryByText(/100\.000/)).not.toBeInTheDocument();
    expect(screen.queryByText(/50\.000/)).not.toBeInTheDocument();
  });

  it('muestra pagos periodicos pendientes y cierre estimado del mes', () => {
    mocks.recurringPayments = [{
      id: 'rp-internet',
      name: 'Internet hogar',
      amount: 120_000,
      category: 'Servicios',
      accountId: 'acc-1',
      dueDay: 20,
      frequency: 'monthly',
      isActive: true,
      createdAt: new Date('2026-01-01'),
    }];

    render(<FinancialPlanView />);

    expect(screen.getByText('Gastos programados del mes')).toBeInTheDocument();
    expect(screen.getByText('Internet hogar')).toBeInTheDocument();
    expect(screen.getByText('Por venir')).toBeInTheDocument();
    expect(screen.getByText('Cierre estimado')).toBeInTheDocument();
    expect(screen.getAllByText(/120\.000/).length).toBeGreaterThan(0);
  });

  it('muestra el salario restante del mes y permite activar o ejecutar la sincronización de presupuestos', async () => {
    mocks.addBudget.mockReset().mockResolvedValue(undefined);
    mocks.updateBudget.mockReset().mockResolvedValue(undefined);
    mocks.transactions = [
      tx({ id: 'jun-sal', type: 'income', amount: 1_000_000, category: 'Salario', date: new Date('2026-06-25T12:00:00') }),
      tx({ id: 'jun-food', amount: 400_000, category: 'Alimentación', date: new Date('2026-06-12T12:00:00') }),
      tx({ id: 'jun-ent', amount: 150_000, category: 'Entretenimiento', date: new Date('2026-06-14T12:00:00') }),
      tx({ id: 'jul-adv', type: 'income', amount: 250_000, category: 'Salario', description: 'TRANSF DE Pexto Colombia SAS', date: new Date('2026-07-06T12:00:00') }),
    ];

    render(<FinancialPlanView />);

    expect(screen.getByText('Salario restante y plan de gasto')).toBeInTheDocument();
    expect(screen.getByText('Restante de tu salario este mes')).toBeInTheDocument();
    expect(screen.getByText(/750\.000/)).toBeInTheDocument();
    expect(screen.getByText(/Adelantos descontados/)).toBeInTheDocument();

    // Activar sincronización automática guarda preferencia
    const autoSwitch = screen.getByRole('switch', { name: 'Sincronizar presupuestos automáticamente' });
    expect(autoSwitch).toHaveAttribute('aria-checked', 'false');
    await act(async () => {
      fireEvent.click(autoSwitch);
      await Promise.resolve();
    });
    expect(mocks.saveConfig).toHaveBeenCalledWith({
      startMonth: '2026-06',
      declaredIncome: 1_000_000,
      autoSyncBudgets: true,
    });

    // Sincronización manual crea presupuestos sugeridos
    const syncBtn = screen.getByRole('button', { name: /Sincronizar ahora/i });
    await act(async () => {
      fireEvent.click(syncBtn);
      await Promise.resolve();
    });
    expect(mocks.addBudget).toHaveBeenCalled();
  });

  it('sincroniza presupuestos automáticamente una sola vez cuando autoSyncBudgets está activo', async () => {
    mocks.addBudget.mockReset().mockResolvedValue(undefined);
    mocks.updateBudget.mockReset().mockResolvedValue(undefined);
    mocks.planConfig = {
      startMonth: '2026-06',
      declaredIncome: 1_000_000,
      autoSyncBudgets: true,
    };

    render(<FinancialPlanView />);

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    // Debe haber creado los presupuestos para las categorías variables del historial (Alimentación y Entretenimiento)
    expect(mocks.addBudget).toHaveBeenCalledTimes(2);
  });

  it('INV-1: bloquea la sincronización automática mientras budgetsHydrated es false', async () => {
    mocks.addBudget.mockReset().mockResolvedValue(undefined);
    mocks.budgetsHydrated = false;
    mocks.planConfig = {
      startMonth: '2026-06',
      declaredIncome: 1_000_000,
      autoSyncBudgets: true,
    };

    render(<FinancialPlanView />);

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mocks.addBudget).not.toHaveBeenCalled();
  });

  it('SPEC-6: permite editar payday opcional, usa área táctil >=44px en el switch y adapta etiqueta con <7 días', async () => {
    vi.setSystemTime(new Date('2026-07-29T12:00:00')); // quedan 3 días en julio
    render(<FinancialPlanView />);

    expect(screen.getByText('Para los últimos 3 días')).toBeInTheDocument();
    const autoSwitch = screen.getByRole('switch', { name: 'Sincronizar presupuestos automáticamente' });
    expect(autoSwitch.className).toContain('min-h-11');
    expect(autoSwitch.className).toContain('min-w-11');

    fireEvent.click(screen.getByRole('button', { name: 'Editar sueldo' }));
    fireEvent.change(screen.getByLabelText('Día habitual de pago'), { target: { value: '26' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
      await Promise.resolve();
    });

    expect(mocks.saveConfig).toHaveBeenCalledWith({
      startMonth: '2026-06',
      declaredIncome: 1_000_000,
      payday: 26,
    });
  });

  it('soporta navegación por teclado entre pestañas internas y salta desde riesgo de liquidez a Diagnóstico', () => {
    mocks.accounts = [{
      id: 'acc-1',
      name: 'Bancolombia',
      type: 'savings',
      isDefault: true,
      initialBalance: 50_000,
    }];
    mocks.recurringPayments = [{
      id: 'rp-rent',
      name: 'Arriendo',
      amount: 300_000,
      category: 'Vivienda',
      accountId: 'acc-1',
      dueDay: 20,
      frequency: 'monthly',
      isActive: true,
      createdAt: new Date('2026-01-01'),
    }];

    render(<FinancialPlanView />);

    const monthTab = screen.getByRole('tab', { name: /plan del mes/i });
    const diagnosticsTab = screen.getByRole('tab', { name: /diagnóstico/i });
    const projectionTab = screen.getByRole('tab', { name: /proyección/i });

    expect(monthTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent(/Liquidez en Bancolombia/i);

    fireEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: /ver/i }));
    expect(diagnosticsTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Inteligencia por cuenta')).toBeInTheDocument();

    fireEvent.keyDown(diagnosticsTab, { key: 'ArrowRight' });
    expect(projectionTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Proyección de ahorro')).toBeInTheDocument();
  });
});

describe('BudgetsView — responsabilidad de presupuestos', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-15T12:00:00'));
    mocks.hideBalances = false;
    mocks.budgets = [];
    mocks.budgetStatuses = [];
    mocks.recurringPayments = [];
    mocks.transactions = [
      tx({ type: 'income', amount: 1_000_000, category: 'Salario' }),
      tx({ amount: 600_000, category: 'Alimentación' }),
      tx({ amount: 250_000, category: 'Entretenimiento' }),
    ];
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('no renderiza el plan financiero por defecto', () => {
    render(<BudgetsView />);

    expect(screen.getByRole('button', { name: /^presupuestos$/i })).toBeInTheDocument();
    expect(screen.queryByText('Plan financiero')).not.toBeInTheDocument();
  });

  it('permite colapsar presupuestos y reabrirlos desde nuevo', () => {
    render(<BudgetsView />);

    const budgetsToggle = screen.getByRole('button', { name: /^presupuestos$/i });
    expect(budgetsToggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('No hay presupuestos configurados')).toBeInTheDocument();

    fireEvent.click(budgetsToggle);

    expect(budgetsToggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('No hay presupuestos configurados')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /nuevo/i }));

    expect(budgetsToggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Nuevo presupuesto')).toBeInTheDocument();
  });

  it('prellena el formulario con una sugerencia recibida desde el plan', () => {
    render(
      <BudgetsView
        initialDraft={{ category: 'Alimentación', suggestedLimit: 540_000 }}
        onInitialDraftApplied={mocks.draftApplied}
      />,
    );

    expect(screen.getByText('Nuevo presupuesto')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Alimentación')).toBeInTheDocument();
    expect(screen.getByDisplayValue('540.000')).toBeInTheDocument();
    expect(mocks.draftApplied).toHaveBeenCalledTimes(1);
  });

  it('descarta el borrador al cancelar un presupuesto nuevo', () => {
    render(<BudgetsView />);

    fireEvent.click(screen.getByRole('button', { name: /nuevo/i }));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'Entretenimiento' } });
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '123000' } });
    fireEvent.click(screen.getByRole('button', { name: /cancelar/i }));

    fireEvent.click(screen.getByRole('button', { name: /nuevo/i }));

    expect(screen.getByRole('combobox')).toHaveValue('');
    expect(screen.getByRole('textbox')).toHaveValue('');
  });

  it('usa un formulario nativo con etiquetas y errores asociados', () => {
    render(<BudgetsView />);

    fireEvent.click(screen.getByRole('button', { name: /nuevo/i }));
    const form = screen.getByRole('form', { name: 'Nuevo presupuesto' });
    const category = screen.getByRole('combobox', { name: 'Categoría' });
    const limit = screen.getByRole('textbox', { name: 'Límite mensual' });

    fireEvent.submit(form);
    expect(screen.getByRole('alert')).toHaveTextContent('Selecciona una categoría');
    expect(category).toHaveAttribute('aria-invalid', 'true');
    expect(category).toHaveAttribute('aria-describedby', 'new-budget-category-error');

    fireEvent.change(category, { target: { value: 'Entretenimiento' } });
    fireEvent.submit(form);
    expect(screen.getByRole('alert')).toHaveTextContent('El límite debe ser mayor a 0');
    expect(limit).toHaveAttribute('aria-invalid', 'true');
    expect(limit).toHaveAttribute('aria-describedby', 'new-budget-limit-error');
    expect(mocks.addBudget).not.toHaveBeenCalled();
  });

  it('nombra de forma estable las acciones por presupuesto', () => {
    const budget: Budget = {
      id: 'budget-food',
      category: 'Alimentación',
      monthlyLimit: 500_000,
      isActive: true,
    };
    mocks.budgets = [budget];
    mocks.budgetStatuses = [{ budget, spent: 120_000, remaining: 380_000, percentage: 24, status: 'ok' }];

    render(<BudgetsView />);

    expect(screen.getByRole('button', { name: 'Desactivar presupuesto de Alimentación' })).toHaveAttribute('type', 'button');
    expect(screen.getByRole('button', { name: 'Eliminar presupuesto de Alimentación' })).toHaveAttribute('type', 'button');
  });

  it('bloquea doble submit mientras se guarda un presupuesto', async () => {
    let release!: () => void;
    mocks.addBudget.mockReturnValueOnce(new Promise<void>((resolve) => { release = resolve; }));

    render(<BudgetsView />);

    fireEvent.click(screen.getByRole('button', { name: /nuevo/i }));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'Entretenimiento' } });
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '123000' } });

    const submit = screen.getByRole('button', { name: /^crear$/i });
    await act(async () => {
      fireEvent.click(submit);
      fireEvent.click(submit);
    });

    expect(mocks.addBudget).toHaveBeenCalledTimes(1);

    await act(async () => {
      release();
    });
  });

  it('muestra presupuestos sugeridos colapsables en Presupuestos y prellena el formulario al pulsar Usar sugerencia', () => {
    render(<BudgetsView />);

    const suggestionsToggle = screen.getByRole('button', { name: /presupuestos sugeridos/i });
    expect(suggestionsToggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('button', { name: 'Usar sugerencia' })).not.toBeInTheDocument();

    fireEvent.click(suggestionsToggle);
    expect(suggestionsToggle).toHaveAttribute('aria-expanded', 'true');

    const suggestionButtons = screen.getAllByRole('button', { name: 'Usar sugerencia' });
    expect(suggestionButtons[0].className).toContain('min-h-11');

    fireEvent.click(suggestionButtons[0]);

    expect(screen.getByText('Nuevo presupuesto')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Alimentación')).toBeInTheDocument();
  });

  it('no muestra el banner inferior de Plan financiero dentro de presupuestos', () => {
    render(<BudgetsView onOpenFinancialPlan={mocks.openPlan} />);

    expect(screen.queryByRole('button', { name: /abrir plan/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/viven en una vista propia/i)).not.toBeInTheDocument();
  });
});
