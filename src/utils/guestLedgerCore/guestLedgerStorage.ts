import {
  getDefaultStorage,
  GUEST_LEDGER_LEGACY_KEYS,
  GUEST_LEDGER_RECOVERY_KEY,
  GUEST_LEDGER_SCHEMA_VERSION,
  GUEST_LEDGER_STORAGE_KEY,
  readLegacyGuestLedgerData,
  type GuestLedgerData,
  type GuestLedgerEnvelope,
  type GuestLedgerReadOptions,
  type GuestLedgerStorage,
} from './guestLedgerTypes';
import { requireRecord, validateGuestLedgerData } from './guestLedgerValidation';

export class GuestLedgerRevisionConflictError extends Error {
  constructor() {
    super('El guest ledger cambió durante la verificación.');
    this.name = 'GuestLedgerRevisionConflictError';
  }
}

export function createGuestLedgerEnvelope(
  data: GuestLedgerData,
  options: {
    revision?: number;
    commitId?: string;
    committedAt?: string;
    recentOperationIds?: string[];
  } = {},
): GuestLedgerEnvelope {
  validateGuestLedgerData(data);
  return {
    schemaVersion: GUEST_LEDGER_SCHEMA_VERSION,
    revision: options.revision ?? 0,
    commitId: options.commitId ?? 'guest-ledger-empty',
    committedAt: options.committedAt ?? new Date(0).toISOString(),
    recentOperationIds: options.recentOperationIds ?? [],
    data,
  };
}

export function parseGuestLedgerEnvelope(raw: string): GuestLedgerEnvelope {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('El guest ledger persistido contiene JSON inválido.');
  }
  const value = requireRecord(parsed, 'guest ledger');
  if (value.schemaVersion !== GUEST_LEDGER_SCHEMA_VERSION) {
    throw new Error('La versión del guest ledger no es compatible.');
  }
  if (!Number.isSafeInteger(value.revision) || Number(value.revision) < 0) {
    throw new Error('La revisión del guest ledger no es válida.');
  }
  if (typeof value.commitId !== 'string' || typeof value.committedAt !== 'string') {
    throw new Error('La metadata del guest ledger no es válida.');
  }
  if (!Array.isArray(value.recentOperationIds) || value.recentOperationIds.some(item => typeof item !== 'string')) {
    throw new Error('El historial de operaciones del guest ledger no es válido.');
  }
  const data = value.data as GuestLedgerData;
  validateGuestLedgerData(data);
  return value as unknown as GuestLedgerEnvelope;
}

export function readPersistedGuestLedgerEnvelope(
  options: GuestLedgerReadOptions = {},
): GuestLedgerEnvelope | null {
  const storage = options.storage ?? getDefaultStorage();
  const raw = storage.getItem(GUEST_LEDGER_STORAGE_KEY);
  return raw ? parseGuestLedgerEnvelope(raw) : null;
}

export function readGuestLedgerEnvelope(
  options: GuestLedgerReadOptions = {},
): GuestLedgerEnvelope {
  const storage = options.storage ?? getDefaultStorage();
  const persisted = readPersistedGuestLedgerEnvelope({ storage });
  if (persisted) return persisted;
  return createGuestLedgerEnvelope(readLegacyGuestLedgerData(storage));
}

export const cleanupLegacyKeys = (storage: GuestLedgerStorage): void => {
  GUEST_LEDGER_LEGACY_KEYS.forEach(key => {
    try {
      storage.removeItem(key);
    } catch {
      // El envelope ya está verificado. El siguiente arranque termina la limpieza.
    }
  });
};

const rollbackEnvelope = (
  storage: GuestLedgerStorage,
  previousRaw: string | null,
): void => {
  if (previousRaw === null) storage.removeItem(GUEST_LEDGER_STORAGE_KEY);
  else storage.setItem(GUEST_LEDGER_STORAGE_KEY, previousRaw);
};

export const persistCandidate = (
  storage: GuestLedgerStorage,
  candidate: GuestLedgerEnvelope,
  previousRaw: string | null,
): GuestLedgerEnvelope => {
  const serialized = JSON.stringify(candidate);
  if (previousRaw !== null) {
    storage.setItem(GUEST_LEDGER_RECOVERY_KEY, previousRaw);
  }
  storage.setItem(GUEST_LEDGER_STORAGE_KEY, serialized);
  const observed = storage.getItem(GUEST_LEDGER_STORAGE_KEY);
  if (observed === serialized) return parseGuestLedgerEnvelope(observed);

  if (observed) {
    try {
      const conflicting = parseGuestLedgerEnvelope(observed);
      if (
        conflicting.commitId !== candidate.commitId
        && conflicting.revision >= candidate.revision
      ) {
        throw new GuestLedgerRevisionConflictError();
      }
    } catch (error) {
      if (error instanceof GuestLedgerRevisionConflictError) throw error;
    }
  }

  try {
    rollbackEnvelope(storage, previousRaw);
  } catch {
    // El error original de verificación es el que explica que no hubo commit.
  }
  throw new Error('No se pudo verificar el guest ledger después de persistirlo.');
};

export const isValidConflictingEnvelope = (
  observedRaw: string | null,
  baseRevision: number,
): boolean => {
  if (!observedRaw) return false;
  try {
    return parseGuestLedgerEnvelope(observedRaw).revision > baseRevision;
  } catch {
    return false;
  }
};

export function exportGuestLedgerRecovery(
  options: GuestLedgerReadOptions = {},
): string {
  const storage = options.storage ?? getDefaultStorage();
  return JSON.stringify({
    exportedAt: new Date().toISOString(),
    current: storage.getItem(GUEST_LEDGER_STORAGE_KEY),
    previous: storage.getItem(GUEST_LEDGER_RECOVERY_KEY),
  }, null, 2);
}
