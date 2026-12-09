import { generateId } from './formatters';
import {
  createDefaultLock,
  createGuestLedgerFallbackLock,
} from './guestLedgerCore/guestLedgerLock';
import {
  cleanupLegacyKeys,
  createGuestLedgerEnvelope,
  exportGuestLedgerRecovery,
  GuestLedgerRevisionConflictError,
  isValidConflictingEnvelope,
  parseGuestLedgerEnvelope,
  persistCandidate,
  readGuestLedgerEnvelope,
  readPersistedGuestLedgerEnvelope,
} from './guestLedgerCore/guestLedgerStorage';
import {
  cloneData,
  getDefaultStorage,
  GUEST_LEDGER_LEGACY_KEYS,
  GUEST_LEDGER_LOCK_NAME,
  GUEST_LEDGER_RECOVERY_KEY,
  GUEST_LEDGER_SCHEMA_VERSION,
  GUEST_LEDGER_STORAGE_KEY,
  readLegacyGuestLedgerData,
  type GuestLedgerData,
  type GuestLedgerEnvelope,
  type GuestLedgerLock,
  type GuestLedgerMutationOptions,
  type GuestLedgerMutator,
  type GuestLedgerReadOptions,
  type GuestLedgerStorage,
  type GuestLedgerSubscriber,
} from './guestLedgerCore/guestLedgerTypes';
import {
  applyGuestCreditAuthorityDelta,
  validateGuestAssetMutation,
  validateGuestLedgerData,
} from './guestLedgerCore/guestLedgerValidation';

export {
  applyGuestCreditAuthorityDelta,
  createGuestLedgerEnvelope,
  createGuestLedgerFallbackLock,
  exportGuestLedgerRecovery,
  GUEST_LEDGER_LEGACY_KEYS,
  GUEST_LEDGER_LOCK_NAME,
  GUEST_LEDGER_RECOVERY_KEY,
  GUEST_LEDGER_SCHEMA_VERSION,
  GUEST_LEDGER_STORAGE_KEY,
  parseGuestLedgerEnvelope,
  readGuestLedgerEnvelope,
  readLegacyGuestLedgerData,
  readPersistedGuestLedgerEnvelope,
  validateGuestAssetMutation,
  validateGuestLedgerData,
};

export type {
  GuestLedgerData,
  GuestLedgerEnvelope,
  GuestLedgerLock,
  GuestLedgerMutationOptions,
  GuestLedgerMutator,
  GuestLedgerReadOptions,
  GuestLedgerStorage,
};

const subscribers = new Set<GuestLedgerSubscriber>();

export function subscribeGuestLedger(subscriber: GuestLedgerSubscriber): () => void {
  subscribers.add(subscriber);
  return () => subscribers.delete(subscriber);
}

const publishGuestLedger = (envelope: GuestLedgerEnvelope): void => {
  subscribers.forEach(subscriber => subscriber(envelope));
};

export async function ensureGuestLedgerEnvelope(
  options: GuestLedgerMutationOptions = {},
): Promise<GuestLedgerEnvelope> {
  const storage = options.storage ?? getDefaultStorage();
  const lock = options.lock ?? createDefaultLock(storage);
  return lock(async () => {
    const raw = storage.getItem(GUEST_LEDGER_STORAGE_KEY);
    if (raw) {
      const existing = parseGuestLedgerEnvelope(raw);
      cleanupLegacyKeys(storage);
      return existing;
    }

    const data = readLegacyGuestLedgerData(storage);
    const candidate = createGuestLedgerEnvelope(data, {
      revision: 1,
      commitId: options.createCommitId?.() ?? generateId(),
      committedAt: (options.now?.() ?? new Date()).toISOString(),
    });
    const verified = persistCandidate(storage, candidate, null);
    cleanupLegacyKeys(storage);
    publishGuestLedger(verified);
    return verified;
  });
}

async function runMutationAttempt(input: {
  storage: GuestLedgerStorage;
  mutator: GuestLedgerMutator;
  options: GuestLedgerMutationOptions;
  attempt: number;
}): Promise<GuestLedgerEnvelope | null> {
  const { storage, mutator, options, attempt } = input;
  const operationId = options.operationId;
  const baseRaw = storage.getItem(GUEST_LEDGER_STORAGE_KEY);
  const base = baseRaw
    ? parseGuestLedgerEnvelope(baseRaw)
    : createGuestLedgerEnvelope(readLegacyGuestLedgerData(storage));

  if (operationId && base.recentOperationIds.includes(operationId)) {
    cleanupLegacyKeys(storage);
    return base;
  }

  const draft = cloneData(base.data);
  await mutator(draft, { attempt, baseRevision: base.revision });
  validateGuestLedgerData(draft);
  validateGuestAssetMutation(base.data, draft);
  applyGuestCreditAuthorityDelta(base.data, draft);
  validateGuestLedgerData(draft);

  if (JSON.stringify(draft) === JSON.stringify(base.data)) return base;
  const recentOperationIds = operationId
    ? [...base.recentOperationIds.filter(id => id !== operationId), operationId].slice(-100)
    : base.recentOperationIds.slice(-100);
  const candidate = createGuestLedgerEnvelope(draft, {
    revision: base.revision + 1,
    commitId: options.createCommitId?.() ?? generateId(),
    committedAt: (options.now?.() ?? new Date()).toISOString(),
    recentOperationIds,
  });

  // Force serialization before touching either durable key.
  JSON.stringify(candidate);
  if (storage.getItem(GUEST_LEDGER_STORAGE_KEY) !== baseRaw) return null;

  try {
    const verified = persistCandidate(storage, candidate, baseRaw);
    cleanupLegacyKeys(storage);
    publishGuestLedger(verified);
    return verified;
  } catch (error) {
    if (error instanceof GuestLedgerRevisionConflictError) return null;
    if (isValidConflictingEnvelope(storage.getItem(GUEST_LEDGER_STORAGE_KEY), base.revision)) {
      return null;
    }
    throw error;
  }
}

export async function mutateGuestLedger(
  mutator: GuestLedgerMutator,
  options: GuestLedgerMutationOptions = {},
): Promise<GuestLedgerEnvelope> {
  const storage = options.storage ?? getDefaultStorage();
  const lock = options.lock ?? createDefaultLock(storage);
  const maxRetries = options.maxRetries ?? 5;

  return lock(async () => {
    for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
      const committed = await runMutationAttempt({ storage, mutator, options, attempt });
      if (committed) return committed;
    }
    throw new Error('El guest ledger cambió en otra pestaña. Reintenta la operación.');
  });
}
