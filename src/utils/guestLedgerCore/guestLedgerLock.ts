import { generateId } from '../formatters';
import {
  GUEST_LEDGER_FALLBACK_LEASE_MS,
  GUEST_LEDGER_FALLBACK_LOCK_PREFIX,
  GUEST_LEDGER_LOCK_NAME,
  type GuestLedgerLock,
  type GuestLedgerStorage,
} from './guestLedgerTypes';

interface GuestLedgerFallbackLockOptions {
  pollDelayMs?: number;
  acquireTimeoutMs?: number;
  leaseMs?: number;
}

interface GuestLedgerFallbackRequest {
  ownerId: string;
  choosing: boolean;
  ticket: number;
  expiresAt: number;
}

const waitForLockPoll = (delayMs: number): Promise<void> => new Promise(resolve => {
  setTimeout(resolve, delayMs);
});

const isValidFallbackRequest = (
  request: Partial<GuestLedgerFallbackRequest>
): request is GuestLedgerFallbackRequest => (
  typeof request.ownerId === 'string'
  && typeof request.choosing === 'boolean'
  && Number.isSafeInteger(request.ticket)
  && typeof request.expiresAt === 'number'
);

const fallbackLockRequests = (
  storage: GuestLedgerStorage,
  now: number,
): GuestLedgerFallbackRequest[] => {
  if (typeof storage.length !== 'number' || typeof storage.key !== 'function') {
    throw new Error('Este navegador no ofrece un bloqueo seguro para el guest ledger.');
  }
  const keys = Array.from({ length: storage.length }, (_, index) => storage.key!(index))
    .filter((key): key is string => Boolean(key?.startsWith(GUEST_LEDGER_FALLBACK_LOCK_PREFIX)));
  const requests: GuestLedgerFallbackRequest[] = [];
  keys.forEach(key => {
    const raw = storage.getItem(key);
    if (!raw) return;
    try {
      const request = JSON.parse(raw) as Partial<GuestLedgerFallbackRequest>;
      if (!isValidFallbackRequest(request) || request.expiresAt <= now) {
        storage.removeItem(key);
        return;
      }
      requests.push(request);
    } catch {
      storage.removeItem(key);
    }
  });
  return requests;
};

const fallbackRequestPrecedes = (
  left: GuestLedgerFallbackRequest,
  right: GuestLedgerFallbackRequest,
): boolean => left.ticket < right.ticket
  || (left.ticket === right.ticket && left.ownerId.localeCompare(right.ownerId) < 0);

const canEnterBakeryTurn = (storage: GuestLedgerStorage, ownerId: string): boolean => {
  const contenders = fallbackLockRequests(storage, Date.now());
  const own = contenders.find(candidate => candidate.ownerId === ownerId);
  if (!own) throw new Error('Se perdió el bloqueo del guest ledger antes del commit.');
  const anotherIsChoosing = contenders.some(c => c.ownerId !== ownerId && c.choosing);
  const predecessorExists = contenders.some(c => (
    c.ownerId !== ownerId && !c.choosing && fallbackRequestPrecedes(c, own)
  ));
  return !anotherIsChoosing && !predecessorExists;
};

async function waitForBakeryTurn(input: {
  storage: GuestLedgerStorage;
  ownerId: string;
  startedAt: number;
  acquireTimeoutMs: number;
  pollDelayMs: number;
}): Promise<void> {
  const { storage, ownerId, startedAt, acquireTimeoutMs, pollDelayMs } = input;
  while (true) {
    if (Date.now() - startedAt >= acquireTimeoutMs) {
      throw new Error('Otra pestaña mantiene ocupado el guest ledger. Reintenta en unos segundos.');
    }
    await waitForLockPoll(pollDelayMs);
    if (canEnterBakeryTurn(storage, ownerId)) return;
  }
}

function startLockHeartbeat(input: {
  storage: GuestLedgerStorage;
  requestKey: string;
  ownerId: string;
  ticket: number;
  leaseMs: number;
}): ReturnType<typeof setInterval> {
  const { storage, requestKey, ownerId, ticket, leaseMs } = input;
  return setInterval(() => {
    const raw = storage.getItem(requestKey);
    if (!raw) return;
    try {
      const current = JSON.parse(raw) as GuestLedgerFallbackRequest;
      if (current.ownerId === ownerId && current.ticket === ticket) {
        storage.setItem(requestKey, JSON.stringify({ ...current, expiresAt: Date.now() + leaseMs }));
      }
    } catch {
      // La verificación previa al commit detectará la pérdida del lock.
    }
  }, Math.max(1000, Math.floor(leaseMs / 3)));
}

function releaseLockKey(storage: GuestLedgerStorage, requestKey: string, ownerId: string): void {
  const raw = storage.getItem(requestKey);
  if (!raw) return;
  try {
    const current = JSON.parse(raw) as GuestLedgerFallbackRequest;
    if (current.ownerId === ownerId) storage.removeItem(requestKey);
  } catch {
    storage.removeItem(requestKey);
  }
}

/** Lamport bakery lock persisted in per-contender keys, shared by every tab. */
export const createGuestLedgerFallbackLock = (
  storage: GuestLedgerStorage,
  options: GuestLedgerFallbackLockOptions = {},
): GuestLedgerLock => async <T>(task: () => Promise<T>): Promise<T> => {
  const pollDelayMs = options.pollDelayMs ?? 12;
  const acquireTimeoutMs = options.acquireTimeoutMs ?? 30_000;
  const leaseMs = options.leaseMs ?? GUEST_LEDGER_FALLBACK_LEASE_MS;
  const ownerId = generateId();
  const requestKey = `${GUEST_LEDGER_FALLBACK_LOCK_PREFIX}${ownerId}`;
  const startedAt = Date.now();
  const writeRequest = (request: GuestLedgerFallbackRequest) => {
    storage.setItem(requestKey, JSON.stringify(request));
  };

  let request: GuestLedgerFallbackRequest = {
    ownerId, choosing: true, ticket: 0, expiresAt: Date.now() + leaseMs,
  };

  try {
    writeRequest(request);
    const existing = fallbackLockRequests(storage, Date.now());
    request = {
      ...request,
      choosing: false,
      ticket: Math.max(0, ...existing.map(candidate => candidate.ticket)) + 1,
      expiresAt: Date.now() + leaseMs,
    };
    writeRequest(request);

    if (!canEnterBakeryTurn(storage, ownerId)) {
      await waitForBakeryTurn({ storage, ownerId, startedAt, acquireTimeoutMs, pollDelayMs });
    }
    const heartbeat = startLockHeartbeat({
      storage, requestKey, ownerId, ticket: request.ticket, leaseMs,
    });
    try {
      return await task();
    } finally {
      clearInterval(heartbeat);
    }
  } finally {
    releaseLockKey(storage, requestKey, ownerId);
  }
};

export const createDefaultLock = (storage: GuestLedgerStorage): GuestLedgerLock => async <T>(
  task: () => Promise<T>
): Promise<T> => {
  const lockManager = typeof navigator === 'undefined'
    ? undefined
    : (navigator as Navigator & {
        locks?: { request<R>(name: string, callback: () => Promise<R>): Promise<R> };
      }).locks;
  if (lockManager) return lockManager.request(GUEST_LEDGER_LOCK_NAME, task);
  return createGuestLedgerFallbackLock(storage)(task);
};
