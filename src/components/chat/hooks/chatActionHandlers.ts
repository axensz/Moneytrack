import { TRANSFER_CATEGORY } from '../../../config/constants';
import type { ChatAction } from '../../../lib/gemini';
import type {
  Account,
  Budget,
  Categories,
  RecurringPayment,
  Transaction,
} from '../../../types/finance';
import { formatCurrency } from '../../../utils/formatters';
import type { UIChatMessage } from '../chatTypes';

export interface ChatActionExecutionContext {
  msg: UIChatMessage;
  accounts: Account[];
  categories: Categories;
  budgets?: Budget[];
  balanceTransactions: Transaction[];
  onAddTransaction: (tx: Omit<Transaction, 'id' | 'createdAt'>) => Promise<void>;
  onUpdateTransaction: (id: string, updates: Partial<Transaction>) => Promise<void>;
  onAddCategory: (type: 'income' | 'expense', name: string) => Promise<void>;
  onAddBudget?: (budget: Omit<Budget, 'id' | 'createdAt'>) => Promise<void>;
  onUpdateBudget?: (id: string, updates: Partial<Budget>) => Promise<void>;
  onAddRecurringPayment?: (payment: Omit<RecurringPayment, 'id' | 'createdAt'>) => Promise<void>;
  operationIdFor: (scope?: string) => string;
  markActionExecuted: (content: string) => void;
  createCategoryAfterCommit: (categoryType: 'income' | 'expense', name: string) => Promise<boolean>;
}

const MAX_AI_AMOUNT = 1_000_000_000;
const MAX_BULK_AI_UPDATES = 100;

const assertValidAmount = (amount: unknown, prefix = 'Monto inválido'): number => {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0 || amount > MAX_AI_AMOUNT) {
    throw new Error(`${prefix}: ${amount}`);
  }
  return amount;
};

const assertValidCategoryName = (category: unknown, message: string): string => {
  if (typeof category !== 'string') throw new Error(message);
  const trimmed = category.trim();
  if (!trimmed || trimmed.length > 100) throw new Error(message);
  return trimmed;
};

const resolveActionDate = (
  rawDate: string | undefined,
  proposedAt: number | undefined,
  errorMessage: string
): Date => {
  const date = rawDate ? new Date(rawDate) : new Date(proposedAt ?? Date.now());
  if (!Number.isFinite(date.getTime())) {
    throw new Error(errorMessage);
  }
  return date;
};

async function executeAddTransactionAction(
  action: Extract<ChatAction, { type: 'add_transaction' }>,
  ctx: ChatActionExecutionContext
): Promise<void> {
  const d = action.data;
  const amount = assertValidAmount(d.amount);
  const category = assertValidCategoryName(d.category, 'Categoría inválida');
  if (!d.accountId || !ctx.accounts.find(a => a.id === d.accountId)) {
    throw new Error('Cuenta no encontrada. Verifica que la cuenta exista.');
  }
  if (!['income', 'expense'].includes(d.txType)) {
    throw new Error('Tipo de transacción inválido');
  }
  const safeDescription = (d.description || '').toString().slice(0, 500).trim();
  const proposedDate = resolveActionDate(d.date, ctx.msg.proposedAt, 'Fecha de transacción inválida');

  const txCatType = d.txType === 'income' ? 'income' : 'expense';
  const txExistingCats = txCatType === 'income' ? ctx.categories.income : ctx.categories.expense;
  await ctx.onAddTransaction({
    type: d.txType,
    amount,
    category,
    description: safeDescription,
    date: proposedDate,
    paid: d.paid ?? true,
    accountId: d.accountId,
    operationId: ctx.operationIdFor(),
    mutationSource: 'ai',
  });
  if (
    !txExistingCats.includes(category)
    && !(await ctx.createCategoryAfterCommit(txCatType, category))
  ) {
    return;
  }
  const kindLabel = d.txType === 'income' ? 'ingreso' : 'gasto';
  ctx.markActionExecuted(
    `✅ ¡Listo! Se agregó el ${kindLabel} de **${formatCurrency(amount)}** en **${category}** (${d.accountName}).`
  );
}

async function executeAddTransferAction(
  action: Extract<ChatAction, { type: 'add_transfer' }>,
  ctx: ChatActionExecutionContext
): Promise<void> {
  const d = action.data;
  const amount = assertValidAmount(d.amount);
  if (!d.fromAccountId || !ctx.accounts.find(a => a.id === d.fromAccountId)) {
    throw new Error('Cuenta origen no encontrada.');
  }
  if (!d.toAccountId || !ctx.accounts.find(a => a.id === d.toAccountId)) {
    throw new Error('Cuenta destino no encontrada.');
  }
  if (d.fromAccountId === d.toAccountId) {
    throw new Error('La cuenta origen y destino deben ser distintas.');
  }
  const safeDesc = (d.description || `Transferencia a ${d.toAccountName}`).toString().slice(0, 500).trim();
  const transferDate = resolveActionDate(d.date, ctx.msg.proposedAt, 'Fecha de transferencia inválida');

  await ctx.onAddTransaction({
    type: 'transfer',
    amount,
    category: TRANSFER_CATEGORY,
    description: safeDesc,
    date: transferDate,
    paid: true,
    accountId: d.fromAccountId,
    toAccountId: d.toAccountId,
    operationId: ctx.operationIdFor('transfer'),
    mutationSource: 'ai',
  });
  ctx.markActionExecuted(
    `✅ ¡Listo! Se registró la transferencia de **${formatCurrency(amount)}** desde **${d.fromAccountName}** hacia **${d.toAccountName}**.`
  );
}

async function executeUpsertBudgetAction(
  action: Extract<ChatAction, { type: 'upsert_budget' }>,
  ctx: ChatActionExecutionContext
): Promise<void> {
  const d = action.data;
  const amount = assertValidAmount(d.amount, 'Monto de presupuesto inválido');
  const category = assertValidCategoryName(d.category, 'Categoría de presupuesto inválida');
  if (!ctx.onAddBudget && !ctx.onUpdateBudget) {
    throw new Error('El módulo de presupuestos no está disponible en este momento.');
  }
  const existingBudget = ctx.budgets?.find(
    b => b.category.toLowerCase() === category.toLowerCase()
  );
  if (existingBudget?.id && ctx.onUpdateBudget) {
    await ctx.onUpdateBudget(existingBudget.id, { monthlyLimit: amount, isActive: true });
    ctx.markActionExecuted(
      `✅ ¡Listo! Se actualizó el presupuesto mensual de **${existingBudget.category}** a **${formatCurrency(amount)}**.`
    );
  } else if (ctx.onAddBudget) {
    await ctx.onAddBudget({ category, monthlyLimit: amount, isActive: true });
    ctx.markActionExecuted(
      `✅ ¡Listo! Se creó el presupuesto mensual de **${formatCurrency(amount)}** para **${category}**.`
    );
  }
}

async function executeAddRecurringAction(
  action: Extract<ChatAction, { type: 'add_recurring_payment' }>,
  ctx: ChatActionExecutionContext
): Promise<void> {
  const d = action.data;
  const amount = assertValidAmount(d.amount);
  if (!d.name || typeof d.name !== 'string') {
    throw new Error('Nombre de pago periódico inválido');
  }
  if (!ctx.onAddRecurringPayment) {
    throw new Error('El módulo de pagos periódicos no está disponible en este momento.');
  }
  const dueDay = Math.min(31, Math.max(1, Math.round(d.dueDay || 1)));
  const validAccount = d.accountId && ctx.accounts.some(a => a.id === d.accountId)
    ? d.accountId
    : undefined;
  await ctx.onAddRecurringPayment({
    name: d.name.trim(),
    amount,
    category: d.category || 'Suscripciones',
    dueDay,
    frequency: d.frequency === 'yearly' ? 'yearly' : 'monthly',
    isActive: true,
    ...(validAccount ? { accountId: validAccount } : {}),
  });
  const period = d.frequency === 'yearly' ? 'año' : 'mes';
  ctx.markActionExecuted(
    `✅ ¡Listo! Se creó el pago periódico **${d.name}** por **${formatCurrency(amount)}** (día ${dueDay} de cada ${period}).`
  );
}

async function executeUpdateCategoryAction(
  action: Extract<ChatAction, { type: 'update_category' }>,
  ctx: ChatActionExecutionContext
): Promise<void> {
  const d = action.data;
  const txForCat = ctx.balanceTransactions.find(t => t.id === d.transactionId);
  if (!txForCat) {
    throw new Error(`Transacción no encontrada (ID: ${d.transactionId})`);
  }
  const newCategory = assertValidCategoryName(d.newCategory, 'Categoría nueva inválida');
  const catType = txForCat.type === 'income' ? 'income' : 'expense';
  const existingCats = catType === 'income' ? ctx.categories.income : ctx.categories.expense;
  await ctx.onUpdateTransaction(d.transactionId, {
    category: newCategory,
    operationId: ctx.operationIdFor(`edit:${d.transactionId}`),
    mutationSource: 'ai',
  });
  if (
    !existingCats.includes(newCategory)
    && !(await ctx.createCategoryAfterCommit(catType, newCategory))
  ) {
    return;
  }
  ctx.markActionExecuted(
    `✅ ¡Listo! "${d.description}" se movió de **${d.oldCategory}** a **${newCategory}**.`
  );
}

async function executeBulkUpdateCategoryAction(
  action: Extract<ChatAction, { type: 'bulk_update_category' }>,
  ctx: ChatActionExecutionContext
): Promise<void> {
  const updates = action.data?.updates;
  if (!Array.isArray(updates) || updates.length === 0 || updates.length > MAX_BULK_AI_UPDATES) {
    throw new Error(`Cantidad de actualizaciones inválida (máximo ${MAX_BULK_AI_UPDATES})`);
  }
  const normalizedUpdates = updates.map(update => {
    if (!update || typeof update.transactionId !== 'string' || !update.transactionId.trim()) {
      throw new Error('ID de transacción inválido en recategorización masiva');
    }
    return {
      ...update,
      transactionId: update.transactionId.trim(),
      newCategory: assertValidCategoryName(update.newCategory, 'Categoría nueva inválida'),
    };
  });
  const txById = new Map(ctx.balanceTransactions.map(tx => [tx.id, tx] as const));
  const validUpdates = [...new Map(
    normalizedUpdates
      .filter(update => txById.has(update.transactionId))
      .map(update => [update.transactionId, update] as const)
  ).values()];

  const newCategories = new Map<string, { categoryType: 'income' | 'expense'; name: string }>();
  for (const u of validUpdates) {
    const tx = txById.get(u.transactionId)!;
    const cType = tx.type === 'income' ? 'income' : 'expense';
    const existing = cType === 'income' ? ctx.categories.income : ctx.categories.expense;
    if (!existing.includes(u.newCategory)) {
      newCategories.set(`${cType}:${u.newCategory}`, { categoryType: cType, name: u.newCategory });
    }
  }
  for (const u of validUpdates) {
    await ctx.onUpdateTransaction(u.transactionId, {
      category: u.newCategory,
      operationId: ctx.operationIdFor(`edit:${u.transactionId}`),
      mutationSource: 'ai',
    });
  }
  for (const category of newCategories.values()) {
    if (!(await ctx.createCategoryAfterCommit(category.categoryType, category.name))) return;
  }
  const skipped = normalizedUpdates.length - validUpdates.length;
  const skipNote = skipped > 0 ? ` (${skipped} no encontradas)` : '';
  ctx.markActionExecuted(
    `✅ ¡Listo! Se recategorizaron **${validUpdates.length} transacciones** correctamente${skipNote}.`
  );
}

export async function dispatchChatAction(
  action: ChatAction,
  ctx: ChatActionExecutionContext
): Promise<void> {
  switch (action.type) {
    case 'add_transaction':
      return executeAddTransactionAction(action, ctx);
    case 'add_transfer':
      return executeAddTransferAction(action, ctx);
    case 'upsert_budget':
      return executeUpsertBudgetAction(action, ctx);
    case 'add_recurring_payment':
      return executeAddRecurringAction(action, ctx);
    case 'update_category':
      return executeUpdateCategoryAction(action, ctx);
    case 'bulk_update_category':
      return executeBulkUpdateCategoryAction(action, ctx);
    case 'add_category': {
      const d = action.data;
      if (d?.categoryType !== 'income' && d?.categoryType !== 'expense') {
        throw new Error('Tipo de categoría inválido');
      }
      const safeName = assertValidCategoryName(d.name, 'Nombre de categoría inválido');
      await ctx.onAddCategory(d.categoryType, safeName);
      const label = d.categoryType === 'expense' ? 'gastos' : 'ingresos';
      ctx.markActionExecuted(`✅ ¡Listo! Se creó la categoría **"${safeName}"** en ${label}.`);
      return;
    }
  }
}
