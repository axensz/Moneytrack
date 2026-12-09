import type { Account } from '../../../types/finance';
import { getCreditAuthorityState } from '../../../utils/creditAuthority';

export interface MergeCreditCardsPlan {
  destinationId: string;
  destinationAccount: Account;
  existingDestination: Account | undefined;
  uniqueSourceIds: string[];
  desiredDebt?: number;
}

const accountMergeRevision = (account: Account): string => JSON.stringify({
  name: account.name,
  type: account.type,
  isDefault: account.isDefault,
  initialBalance: account.initialBalance,
  creditLimit: account.creditLimit ?? null,
  cutoffDay: account.cutoffDay ?? null,
  paymentDay: account.paymentDay ?? null,
  monthlySpendingLimit: account.monthlySpendingLimit ?? null,
  bankAccountId: account.bankAccountId ?? null,
  mergedAccountIds: [...(account.mergedAccountIds ?? [])].sort(),
  order: account.order ?? null,
  interestRate: account.interestRate ?? null,
  paymentPairModelVersion: account.paymentPairModelVersion ?? null,
});

function resolveMergeSources(
  currentAccountsById: ReadonlyMap<string, Account>,
  uniqueSourceIds: readonly string[]
): Account[] {
  const currentSourceAccounts = uniqueSourceIds.map(id => currentAccountsById.get(id));
  const missingSourceId = uniqueSourceIds.find((_, idx) => !currentSourceAccounts[idx]);
  if (missingSourceId) {
    throw new Error(
      `La tarjeta origen ${missingSourceId} cambió o ya no existe. Actualiza e intenta de nuevo.`
    );
  }
  if (currentSourceAccounts.some(account => account?.type !== 'credit')) {
    throw new Error('Todas las cuentas origen deben ser tarjetas de crédito');
  }
  return currentSourceAccounts as Account[];
}

function resolveMergeDestination(
  currentAccountsById: ReadonlyMap<string, Account>,
  plan: MergeCreditCardsPlan
): Account | undefined {
  const { destinationId, existingDestination } = plan;
  const currentExistingDestination = currentAccountsById.get(destinationId);
  if (Boolean(existingDestination) !== Boolean(currentExistingDestination)) {
    throw new Error(
      'La tarjeta destino cambió mientras preparabas la operación. Actualiza e intenta de nuevo.'
    );
  }
  if (currentExistingDestination && currentExistingDestination.type !== 'credit') {
    throw new Error('La cuenta destino debe ser una tarjeta de crédito');
  }
  if (
    currentExistingDestination
    && existingDestination
    && accountMergeRevision(currentExistingDestination) !== accountMergeRevision(existingDestination)
  ) {
    throw new Error(
      'La tarjeta destino cambió en otro dispositivo. Actualiza e intenta de nuevo para no sobrescribir esos cambios.'
    );
  }
  return currentExistingDestination;
}

function resolveSharedBankId(
  resolvedSourceAccounts: readonly Account[],
  destinationAccount: Account,
  currentExistingDestination: Account | undefined
): string {
  const sourceBankIds = resolvedSourceAccounts
    .map(account => account.bankAccountId)
    .filter((bankId): bankId is string => Boolean(bankId));
  if (sourceBankIds.length !== resolvedSourceAccounts.length || new Set(sourceBankIds).size !== 1) {
    throw new Error('Solo se pueden unificar tarjetas de crédito del mismo banco');
  }
  const sourceBankId = sourceBankIds[0];
  const destinationBankId =
    destinationAccount.bankAccountId ?? currentExistingDestination?.bankAccountId;
  if (destinationBankId && destinationBankId !== sourceBankId) {
    throw new Error('Solo se pueden unificar tarjetas de crédito del mismo banco');
  }
  return destinationBankId ?? sourceBankId;
}

export function validateMergeParticipants(
  currentAccounts: readonly Account[],
  plan: MergeCreditCardsPlan
) {
  const currentAccountsById = new Map(
    currentAccounts.flatMap(account => (account.id ? [[account.id, account] as const] : []))
  );
  const resolvedSourceAccounts = resolveMergeSources(currentAccountsById, plan.uniqueSourceIds);
  const currentExistingDestination = resolveMergeDestination(currentAccountsById, plan);

  const unresolvedAuthority = [
    ...resolvedSourceAccounts,
    ...(currentExistingDestination ? [currentExistingDestination] : []),
  ].find(account => !getCreditAuthorityState(account).ready);
  if (unresolvedAuthority) {
    throw new Error(
      `La tarjeta ${unresolvedAuthority.name} requiere reconciliación antes de unificar.`
    );
  }

  const bankAccountId = resolveSharedBankId(
    resolvedSourceAccounts,
    plan.destinationAccount,
    currentExistingDestination
  );
  const effectiveDestinationAccount = {
    ...(currentExistingDestination ?? {}),
    ...plan.destinationAccount,
    id: plan.destinationId,
    type: 'credit' as const,
    bankAccountId,
  } as Account;

  return {
    resolvedSourceAccounts,
    currentExistingDestination,
    effectiveDestinationAccount,
  };
}
