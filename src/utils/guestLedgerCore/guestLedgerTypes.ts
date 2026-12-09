import type {
  Account,
  Debt,
  RecurringPayment,
  Transaction,
} from '../../types/finance';

export const GUEST_LEDGER_SCHEMA_VERSION = 1 as const;
export const GUEST_LEDGER_STORAGE_KEY = 'moneytrack_guest_ledger_v1';
export const GUEST_LEDGER_RECOVERY_KEY = 'moneytrack_guest_ledger_previous_v1';
export const GUEST_LEDGER_LOCK_NAME = 'moneytrack_guest_ledger';
export const GUEST_LEDGER_FALLBACK_LOCK_PREFIX = 'moneytrack_guest_ledger_lock_v1:';
export const GUEST_LEDGER_FALLBACK_LEASE_MS = 5 * 60 * 1000;

export const GUEST_LEDGER_LEGACY_KEYS = [
  'accounts',
  'transactions',
  'debts',
  'recurringPayments',
] as const;

export interface GuestLedgerData {
  accounts: Account[];
  transactions: Transaction[];
  debts: Debt[];
  recurringPayments: RecurringPayment[];
}

export interface GuestLedgerEnvelope {
  schemaVersion: typeof GUEST_LEDGER_SCHEMA_VERSION;
  revision: number;
  commitId: string;
  committedAt: string;
  recentOperationIds: string[];
  data: GuestLedgerData;
}

export interface GuestLedgerStorage {
  readonly length?: number;
  key?(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export type GuestLedgerLock = <T>(task: () => Promise<T>) => Promise<T>;

export interface GuestLedgerReadOptions {
  storage?: GuestLedgerStorage;
}

export interface GuestLedgerMutationOptions extends GuestLedgerReadOptions {
  operationId?: string;
  maxRetries?: number;
  lock?: GuestLedgerLock;
  now?: () => Date;
  createCommitId?: () => string;
}

export type GuestLedgerMutator = (
  draft: GuestLedgerData,
  context: { attempt: number; baseRevision: number },
) => void | Promise<void>;

export type GuestLedgerSubscriber = (envelope: GuestLedgerEnvelope) => void;

export const getDefaultStorage = (): GuestLedgerStorage => {
  if (typeof localStorage === 'undefined') {
    throw new Error('El almacenamiento local no está disponible.');
  }
  return localStorage;
};

export const cloneData = (data: GuestLedgerData): GuestLedgerData => {
  if (typeof structuredClone === 'function') return structuredClone(data);
  return JSON.parse(JSON.stringify(data)) as GuestLedgerData;
};

export const stableStringify = (value: unknown): string => {
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(',')}]`;
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`).join(',')}}`;
  }
  return JSON.stringify(value);
};

const stableHash = (input: string): string => {
  let hash = 5381;
  for (let index = 0; index < input.length; index += 1) {
    hash = ((hash << 5) + hash + input.charCodeAt(index)) >>> 0;
  }
  return hash.toString(36);
};

const withStableLegacyIds = <T extends { id?: string }>(
  collection: string,
  items: T[],
): T[] => items.map((item, index) => (
  typeof item.id === 'string' && item.id.length > 0
    ? item
    : {
        ...item,
        id: `legacy_${collection}_${stableHash(`${collection}:${index}:${stableStringify(item)}`)}`,
      }
));

const readLegacyArray = <T extends { id?: string }>(
  storage: GuestLedgerStorage,
  key: string,
): T[] => {
  const raw = storage.getItem(key);
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`La clave legacy ${key} contiene JSON inválido.`);
  }
  if (!Array.isArray(parsed)) {
    throw new Error(`La clave legacy ${key} no contiene una colección válida.`);
  }
  return withStableLegacyIds(key, parsed as T[]);
};

export const readLegacyGuestLedgerData = (
  storage: GuestLedgerStorage = getDefaultStorage(),
): GuestLedgerData => ({
  accounts: readLegacyArray<Account>(storage, 'accounts'),
  transactions: readLegacyArray<Transaction>(storage, 'transactions'),
  debts: readLegacyArray<Debt>(storage, 'debts'),
  recurringPayments: readLegacyArray<RecurringPayment>(storage, 'recurringPayments'),
});
