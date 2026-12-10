import type { FunctionCall } from '@google/genai';
import { logger } from '../../utils/logger';
import type { ChatAction } from './chatTypes';

type ActionFunctionName =
  | 'add_transaction'
  | 'add_transfer'
  | 'upsert_budget'
  | 'add_recurring_payment'
  | 'update_category'
  | 'bulk_update_category'
  | 'add_category';

type BulkCategoryUpdate = Extract<ChatAction, { type: 'bulk_update_category' }>['data']['updates'][number];

type ChatActionFunctionDefinition = {
  name: ActionFunctionName;
  description: string;
  parameters: Record<string, unknown>;
};

const CHAT_ACTION_FUNCTION_DEFINITIONS = [
  {
    name: 'add_transaction',
    description: 'Prepare a new income or expense transaction for the user to confirm in MoneyTrack.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        txType: { type: 'string', enum: ['income', 'expense'] },
        amount: { type: 'number', minimum: 1 },
        category: { type: 'string', minLength: 1, maxLength: 100 },
        description: { type: 'string', minLength: 1, maxLength: 500 },
        accountId: { type: 'string', minLength: 1 },
        accountName: { type: 'string', minLength: 1 },
        paid: { type: 'boolean' },
        date: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
      },
      required: ['txType', 'amount', 'category', 'description', 'accountId', 'accountName', 'paid'],
    },
  },
  {
    name: 'add_transfer',
    description: 'Prepare a transfer between two user accounts for the user to confirm in MoneyTrack.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        fromAccountId: { type: 'string', minLength: 1 },
        fromAccountName: { type: 'string', minLength: 1 },
        toAccountId: { type: 'string', minLength: 1 },
        toAccountName: { type: 'string', minLength: 1 },
        amount: { type: 'number', minimum: 1 },
        description: { type: 'string', minLength: 1, maxLength: 500 },
        date: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
      },
      required: ['fromAccountId', 'fromAccountName', 'toAccountId', 'toAccountName', 'amount', 'description'],
    },
  },
  {
    name: 'upsert_budget',
    description: 'Prepare creating or updating a monthly spending budget for a specific expense category.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        category: { type: 'string', minLength: 1, maxLength: 100 },
        amount: { type: 'number', minimum: 1 },
      },
      required: ['category', 'amount'],
    },
  },
  {
    name: 'add_recurring_payment',
    description: 'Prepare a new recurring payment or subscription (monthly or yearly) for the user to confirm.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        name: { type: 'string', minLength: 1, maxLength: 120 },
        amount: { type: 'number', minimum: 1 },
        category: { type: 'string', minLength: 1, maxLength: 100 },
        dueDay: { type: 'number', minimum: 1, maximum: 31 },
        frequency: { type: 'string', enum: ['monthly', 'yearly'] },
        accountId: { type: 'string', minLength: 1 },
        accountName: { type: 'string', minLength: 1 },
      },
      required: ['name', 'amount', 'category', 'dueDay', 'frequency'],
    },
  },
  {
    name: 'update_category',
    description: 'Prepare a category change for one existing transaction ID shown in the context.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        transactionId: { type: 'string', minLength: 1 },
        oldCategory: { type: 'string', minLength: 1, maxLength: 100 },
        newCategory: { type: 'string', minLength: 1, maxLength: 100 },
        description: { type: 'string', minLength: 1, maxLength: 500 },
      },
      required: ['transactionId', 'oldCategory', 'newCategory', 'description'],
    },
  },
  {
    name: 'bulk_update_category',
    description: 'Prepare category changes for multiple existing transaction IDs shown in the context.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        updates: {
          type: 'array',
          minItems: 1,
          maxItems: 20,
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              transactionId: { type: 'string', minLength: 1 },
              oldCategory: { type: 'string', minLength: 1, maxLength: 100 },
              newCategory: { type: 'string', minLength: 1, maxLength: 100 },
              description: { type: 'string', minLength: 1, maxLength: 500 },
            },
            required: ['transactionId', 'oldCategory', 'newCategory', 'description'],
          },
        },
      },
      required: ['updates'],
    },
  },
  {
    name: 'add_category',
    description: 'Prepare a new income or expense category for the user to confirm.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        categoryType: { type: 'string', enum: ['expense', 'income'] },
        name: { type: 'string', minLength: 1, maxLength: 100 },
      },
      required: ['categoryType', 'name'],
    },
  },
] as const satisfies readonly ChatActionFunctionDefinition[];

export const CHAT_ACTION_FUNCTION_DECLARATIONS = CHAT_ACTION_FUNCTION_DEFINITIONS.map((definition) => ({
  name: definition.name,
  description: definition.description,
  parametersJsonSchema: definition.parameters,
}));

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const stringValue = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim() : null;

const numberValue = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

const positiveAmount = (value: unknown): number | null => {
  const num = numberValue(value);
  return num !== null && num > 0 ? num : null;
};

const booleanValue = (value: unknown): boolean | null =>
  typeof value === 'boolean' ? value : null;

const recordValue = (value: unknown): Record<string, unknown> | null => {
  if (isRecord(value)) return value;
  if (typeof value !== 'string') return null;
  try {
    const parsed = JSON.parse(value) as unknown;
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

function parseAddTransactionCall(args: Record<string, unknown>): ChatAction | undefined {
  const txType = args.txType === 'income' || args.txType === 'expense' ? args.txType : null;
  const amount = positiveAmount(args.amount);
  const category = stringValue(args.category);
  const description = stringValue(args.description);
  const accountId = stringValue(args.accountId);
  const accountName = stringValue(args.accountName);
  const paid = booleanValue(args.paid);
  const date = stringValue(args.date);
  if (!txType || !amount || !category || !description || !accountId || !accountName || paid === null) {
    return undefined;
  }
  return {
    type: 'add_transaction',
    data: { txType, amount, category, description, accountId, accountName, paid, ...(date ? { date } : {}) },
  };
}

function parseAddTransferCall(args: Record<string, unknown>): ChatAction | undefined {
  const fromAccountId = stringValue(args.fromAccountId);
  const fromAccountName = stringValue(args.fromAccountName);
  const toAccountId = stringValue(args.toAccountId);
  const toAccountName = stringValue(args.toAccountName);
  const amount = positiveAmount(args.amount);
  const description = stringValue(args.description);
  const date = stringValue(args.date);
  if (!fromAccountId || !fromAccountName || !toAccountId || !toAccountName || fromAccountId === toAccountId || !amount || !description) {
    return undefined;
  }
  return {
    type: 'add_transfer',
    data: { fromAccountId, fromAccountName, toAccountId, toAccountName, amount, description, ...(date ? { date } : {}) },
  };
}

function parseAddRecurringCall(args: Record<string, unknown>): ChatAction | undefined {
  const name = stringValue(args.name);
  const amount = positiveAmount(args.amount);
  const category = stringValue(args.category);
  const dueDay = numberValue(args.dueDay);
  const frequency = args.frequency === 'monthly' || args.frequency === 'yearly' ? args.frequency : null;
  const accountId = stringValue(args.accountId);
  const accountName = stringValue(args.accountName);
  const validDueDay = dueDay !== null && Number.isInteger(dueDay) && dueDay >= 1 && dueDay <= 31;
  if (!name || !amount || !category || !validDueDay || !frequency) return undefined;
  return {
    type: 'add_recurring_payment',
    data: {
      name, amount, category, dueDay, frequency,
      ...(accountId ? { accountId } : {}),
      ...(accountName ? { accountName } : {}),
    },
  };
}

function parseCategoryUpdateItem(item: unknown): BulkCategoryUpdate | null {
  if (!isRecord(item)) return null;
  const transactionId = stringValue(item.transactionId);
  const oldCategory = stringValue(item.oldCategory);
  const newCategory = stringValue(item.newCategory);
  const description = stringValue(item.description);
  return transactionId && oldCategory && newCategory && description
    ? { transactionId, oldCategory, newCategory, description }
    : null;
}

function parseUpsertBudgetCall(args: Record<string, unknown>): ChatAction | undefined {
  const category = stringValue(args.category);
  const amount = positiveAmount(args.amount);
  return category && amount ? { type: 'upsert_budget', data: { category, amount } } : undefined;
}

function parseUpdateCategoryCall(args: Record<string, unknown>): ChatAction | undefined {
  const parsed = parseCategoryUpdateItem(args);
  return parsed ? { type: 'update_category', data: parsed } : undefined;
}

const MAX_BULK_CATEGORY_UPDATES = 100;

function parseBulkUpdateCategoryCall(args: Record<string, unknown>): ChatAction | undefined {
  if (!Array.isArray(args.updates) || args.updates.length === 0 || args.updates.length > MAX_BULK_CATEGORY_UPDATES) {
    return undefined;
  }
  const updates = args.updates
    .map(parseCategoryUpdateItem)
    .filter((item): item is BulkCategoryUpdate => item !== null);
  return updates.length > 0 ? { type: 'bulk_update_category', data: { updates } } : undefined;
}

function parseAddCategoryCall(args: Record<string, unknown>): ChatAction | undefined {
  const categoryType = args.categoryType === 'expense' || args.categoryType === 'income'
    ? args.categoryType
    : null;
  const name = stringValue(args.name);
  return categoryType && name ? { type: 'add_category', data: { categoryType, name } } : undefined;
}

const ACTION_CALL_PARSERS: Record<string, (args: Record<string, unknown>) => ChatAction | undefined> = {
  add_transaction: parseAddTransactionCall,
  add_transfer: parseAddTransferCall,
  upsert_budget: parseUpsertBudgetCall,
  add_recurring_payment: parseAddRecurringCall,
  update_category: parseUpdateCategoryCall,
  bulk_update_category: parseBulkUpdateCategoryCall,
  add_category: parseAddCategoryCall,
};

export function parseActionFromFunctionCall(call: FunctionCall): ChatAction | undefined {
  if (!call.name || !isRecord(call.args)) return undefined;
  const parser = ACTION_CALL_PARSERS[call.name];
  return parser ? parser(call.args) : undefined;
}

function parseActionFromInteractionItems(items: unknown): ChatAction | undefined {
  if (!Array.isArray(items)) return undefined;

  for (const item of items) {
    if (!isRecord(item) || item.type !== 'function_call') continue;
    const name = stringValue(item.name);
    const args = recordValue(item.arguments ?? item.args);
    if (!name || !args) continue;

    const action = parseActionFromFunctionCall({ name, args } as FunctionCall);
    if (action) return action;
  }
  return undefined;
}

export function parseActionFromInteractionPayload(payload: unknown): ChatAction | undefined {
  if (!isRecord(payload)) return undefined;
  return (
    parseActionFromInteractionItems(payload.outputs)
    ?? parseActionFromInteractionItems(payload.steps)
  );
}

/**
 * Parsea la respuesta de Gemini para extraer acciones y texto limpio.
 */
export function parseActionFromResponse(response: string): { text: string; action?: ChatAction } {
  const actionMatch = response.match(/<<<ACTION>>>\s*([\s\S]*?)\s*<<<END_ACTION>>>/);
  if (!actionMatch) return { text: response };

  const text = response.replace(/<<<ACTION>>>[\s\S]*<<<END_ACTION>>>/, '').trim();
  try {
    const parsed: unknown = JSON.parse(actionMatch[1]);
    if (!isRecord(parsed)) {
      logger.warn('Discarded non-object action JSON from Gemini response');
      return { text };
    }
    const type = stringValue(parsed.type);
    const data = recordValue(parsed.data);
    if (!type || !data) {
      logger.warn('Discarded malformed action envelope from Gemini response');
      return { text };
    }
    const parser = ACTION_CALL_PARSERS[type];
    const action = parser ? parser(data) : undefined;
    if (!action) {
      logger.warn('Discarded invalid action payload from Gemini response', { actionType: type });
      return { text };
    }
    return { text, action };
  } catch {
    logger.warn('Failed to parse action JSON from Gemini response');
    return { text: response };
  }
}
