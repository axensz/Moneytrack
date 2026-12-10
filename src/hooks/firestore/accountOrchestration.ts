/**
 * Orquestación Firestore CRUDA de cuentas (Q-useAccounts).
 * Fachada retrocompatible que reexporta las primitivas de bloqueo y las
 * operaciones atómicas desde `src/hooks/firestore/accounts/*`.
 */

export {
  acquireAccountOperationLock,
  assertAtomicBatchCapacity,
  createAccountOperationId,
  createAccountOperationRelease,
  releaseAccountOperationLock,
  renewAccountOperationLock,
  runWithAccountOperationLock,
  type AccountOperationKind,
} from './accounts/accountOperationLocks';
export { deleteAccountCascade } from './accounts/deleteAccountCascade';
export {
  mergeCreditCardsOrchestrated,
  type MergeCreditCardsPlan,
} from './accounts/mergeCreditCards';
export { setDefaultAccountAtomic } from './accounts/setDefaultAccount';
