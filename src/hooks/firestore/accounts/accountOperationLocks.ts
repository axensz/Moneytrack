import {
  collection,
  doc,
  getDocsFromServer,
  query,
  runTransaction,
  serverTimestamp,
  where,
  type CollectionReference,
  type DocumentReference,
} from 'firebase/firestore';
import { db } from '../../../lib/firebaseDb';
import { RULE_SAFE_SIMPLE_WRITE_LIMIT } from '../../../config/firestoreLimits';
import type { Account } from '../../../types/finance';

const ACCOUNT_OPERATION_LEASE_MS = 5 * 60 * 1000;

export type AccountOperationKind =
  | 'delete-account'
  | 'merge-credit-cards'
  | 'set-default-account'
  | 'delete-debt'
  | 'reassign-debt-account'
  | 'ledger-mutation';

interface AccountOperationLock {
  id: string;
  kind: AccountOperationKind;
  acquiredAt?: Date;
  releasedAt?: Date;
  /** Compatibilidad de lectura con locks creados antes del lease server-side. */
  expiresAt?: Date;
}

export type BatchOperation = {
  type: 'set' | 'update' | 'delete';
  ref: DocumentReference;
  data?: Record<string, unknown>;
};

export const createAccountOperationId = (kind: AccountOperationKind): string => {
  const cryptoApi = globalThis.crypto;
  if (!cryptoApi) {
    throw new Error('No se pudo generar una identidad criptográfica segura.');
  }
  const randomId = cryptoApi.randomUUID?.()
    ?? Array.from(
      cryptoApi.getRandomValues(new Uint8Array(16)),
      byte => byte.toString(16).padStart(2, '0')
    ).join('');
  return `${kind}:${randomId}`;
};

const getTimestampMs = (value: unknown): number => {
  const timestamp = value as Date & { toMillis?: () => number };
  if (typeof timestamp?.toMillis === 'function') return timestamp.toMillis();
  return timestamp instanceof Date ? timestamp.getTime() : 0;
};

const getLockExpirationMs = (lock: Partial<AccountOperationLock> | undefined): number => {
  if (getTimestampMs(lock?.releasedAt) > 0) return 0;
  const acquiredAtMs = getTimestampMs(lock?.acquiredAt);
  if (acquiredAtMs > 0) return acquiredAtMs + ACCOUNT_OPERATION_LEASE_MS;
  return getTimestampMs(lock?.expiresAt);
};

export const createAccountOperationRelease = (
  operationId: string,
  kind: AccountOperationKind
) => ({
  accountOperationLock: {
    id: operationId,
    kind,
    releasedAt: serverTimestamp(),
  },
});

/**
 * Serializa cualquier escritura de cuentas/transacciones/recurrentes/deudas.
 */
export async function acquireAccountOperationLock(
  userId: string,
  operationId: string,
  kind: AccountOperationKind
): Promise<void> {
  const userRef = doc(db, 'users', userId);
  await runTransaction(db, async transaction => {
    const userSnap = await transaction.get(userRef);
    const currentLock = userSnap.exists()
      ? (userSnap.data().accountOperationLock as Partial<AccountOperationLock> | undefined)
      : undefined;
    const currentLockIsActive =
      Boolean(currentLock?.id) && getLockExpirationMs(currentLock) > Date.now();

    if (currentLockIsActive && currentLock?.id !== operationId) {
      throw new Error(
        'Ya hay otra operación de cuentas o deudas en curso. Espera unos segundos y vuelve a intentarlo.'
      );
    }

    transaction.set(
      userRef,
      {
        accountOperationLock: {
          id: operationId,
          kind,
          acquiredAt: serverTimestamp(),
        },
      },
      { mergeFields: ['accountOperationLock'] }
    );
  });
}

export async function releaseAccountOperationLock(
  userId: string,
  operationId: string,
  kind: AccountOperationKind
): Promise<void> {
  const userRef = doc(db, 'users', userId);
  await runTransaction(db, async transaction => {
    const userSnap = await transaction.get(userRef);
    if (!userSnap.exists()) return;

    const currentLock = userSnap.data().accountOperationLock as
      | Partial<AccountOperationLock>
      | undefined;
    if (currentLock?.id === operationId) {
      transaction.set(
        userRef,
        createAccountOperationRelease(operationId, kind),
        { mergeFields: ['accountOperationLock'] }
      );
    }
  });
}

export async function renewAccountOperationLock(
  userId: string,
  operationId: string,
  kind: AccountOperationKind
): Promise<void> {
  const userRef = doc(db, 'users', userId);
  await runTransaction(db, async transaction => {
    const userSnap = await transaction.get(userRef);
    const currentLock = userSnap.exists()
      ? (userSnap.data().accountOperationLock as Partial<AccountOperationLock> | undefined)
      : undefined;

    if (currentLock?.id !== operationId) {
      throw new Error(
        'La operación de cuentas tardó demasiado y perdió su bloqueo seguro. Vuelve a intentarlo.'
      );
    }

    transaction.set(
      userRef,
      {
        accountOperationLock: {
          id: operationId,
          kind,
          acquiredAt: serverTimestamp(),
        },
      },
      { mergeFields: ['accountOperationLock'] }
    );
  });
}

export const assertAtomicBatchCapacity = (
  operation: string,
  operationCount: number,
  limit = RULE_SAFE_SIMPLE_WRITE_LIMIT
): void => {
  if (operationCount <= limit) return;

  throw new Error(
    `No se puede ${operation} de forma segura desde el navegador: requiere ${operationCount} cambios ` +
    `y el límite atómico es ${limit}. Reduce primero el historial asociado o solicita una migración administrada.`
  );
};

export async function queryDocIdsByAccountReferences(
  colRef: CollectionReference,
  referenceIds: readonly string[]
): Promise<string[]> {
  const snapshots = await Promise.all(
    referenceIds.map(referenceId =>
      getDocsFromServer(query(colRef, where('accountId', '==', referenceId)))
    )
  );
  return Array.from(new Set(
    snapshots.flatMap(snapshot => snapshot.docs.map(document => document.id))
  ));
}

export async function loadServerAccounts(userId: string): Promise<Account[]> {
  const accountSnapshot = await getDocsFromServer(
    collection(db, `users/${userId}/accounts`)
  );
  return accountSnapshot.docs.map(snapshot => ({
    id: snapshot.id,
    ...(snapshot.data() as Omit<Account, 'id'>),
  } as Account));
}

export async function runWithAccountOperationLock(
  userId: string,
  kind: AccountOperationKind,
  execute: (operationId: string, markCommitted: () => void) => Promise<void>
): Promise<void> {
  const operationId = createAccountOperationId(kind);
  let committed = false;

  try {
    await acquireAccountOperationLock(userId, operationId, kind);
    await execute(operationId, () => {
      committed = true;
    });
  } finally {
    if (!committed) {
      await releaseAccountOperationLock(userId, operationId, kind).catch(() => undefined);
    }
  }
}
