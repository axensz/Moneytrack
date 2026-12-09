import { collection, doc, getDocsFromServer, writeBatch } from 'firebase/firestore';
import { db } from '../../../lib/firebaseDb';
import { checkNetworkConnection, safeFirestoreOperation } from '../../../utils/firestoreHelpers';
import {
  assertAtomicBatchCapacity,
  createAccountOperationRelease,
  renewAccountOperationLock,
  runWithAccountOperationLock,
} from './accountOperationLocks';

/**
 * Define la cuenta default (autenticado): bloquea escrituras del dominio,
 * consulta el conjunto actual desde el servidor y cambia todas las cuentas en
 * un único batch.
 */
export async function setDefaultAccountAtomic(
  userId: string,
  id: string
): Promise<void> {
  if (!checkNetworkConnection()) {
    throw new Error('Sin conexión a internet');
  }

  await safeFirestoreOperation(
    () => runWithAccountOperationLock(
      userId,
      'set-default-account',
      async (operationId, markCommitted) => {
        const accountCollection = collection(db, `users/${userId}/accounts`);
        const accountSnapshot = await getDocsFromServer(accountCollection);
        if (!accountSnapshot.docs.some(account => account.id === id)) {
          throw new Error(
            'La cuenta elegida cambió o ya no existe. Actualiza e intenta de nuevo.'
          );
        }

        assertAtomicBatchCapacity(
          'cambiar la cuenta por defecto',
          accountSnapshot.docs.length + 1
        );
        await renewAccountOperationLock(userId, operationId, 'set-default-account');

        const batch = writeBatch(db);
        accountSnapshot.docs.forEach(account => {
          batch.update(
            doc(accountCollection, account.id),
            { isDefault: account.id === id }
          );
        });
        batch.set(
          doc(db, 'users', userId),
          createAccountOperationRelease(operationId, 'set-default-account'),
          { mergeFields: ['accountOperationLock'] }
        );
        await batch.commit();
        markCommitted();
      }
    ),
    'setDefaultAccount',
    { maxRetries: 2 }
  );
}
