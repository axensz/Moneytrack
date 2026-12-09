import type { Account } from '../types/finance';
import type {
  PaymentInstrument,
  PendingTransactionImportCandidate,
} from '../types/transactionImport';
import {
  resolveCandidateAccount,
  type ResolvedCandidateAccount,
} from './autoConfirm/accountMatcher';
import {
  buildMerchantAccountHistory,
  buildMerchantCategoryHistory,
  inferMerchantCategory,
  type MerchantAccountHistory,
  type MerchantCategoryHistory,
} from './autoConfirm/merchantHistory';
import {
  cleanMerchantForAnalysis,
  MERCHANT_PATTERN_RULES,
  normalizeMerchant,
} from './autoConfirm/merchantRules';

export {
  buildMerchantAccountHistory,
  buildMerchantCategoryHistory,
  cleanMerchantForAnalysis,
  inferMerchantCategory,
  MERCHANT_PATTERN_RULES,
  normalizeMerchant,
  resolveCandidateAccount,
};

export type {
  MerchantAccountHistory,
  MerchantCategoryHistory,
  ResolvedCandidateAccount,
};

export type AutoConfirmReason =
  | 'datos-faltantes'
  | 'cuenta-sin-match'
  | 'cuenta-ambigua'
  | 'sin-categoria-confiable';

export type AutoConfirmResult =
  | {
    autoConfirm: true;
    accountId: string;
    category: string;
    instrumentId?: string;
  }
  | { autoConfirm: false; reason: AutoConfirmReason };

export interface EvaluateAutoConfirmInput {
  candidate: PendingTransactionImportCandidate;
  instruments: readonly PaymentInstrument[];
  accounts: readonly Account[];
  /** Categorías de gasto válidas del usuario (`categories.expense`). */
  expenseCategories: readonly string[];
  history: MerchantCategoryHistory;
  accountHistory?: MerchantAccountHistory;
}

/**
 * Evalúa un candidato pendiente contra el criterio de auto-confirmación.
 * Devuelve `{autoConfirm:true, accountId, category}` solo si TODO el criterio se
 * cumple; en cualquier otro caso `{autoConfirm:false, reason}`.
 */
export function evaluateAutoConfirmCandidate(
  input: EvaluateAutoConfirmInput,
): AutoConfirmResult {
  const {
    candidate,
    instruments,
    accounts,
    expenseCategories,
    history,
    accountHistory,
  } = input;

  const merchant = candidate.merchant?.trim() ?? '';
  const hasValidAmount = Number.isInteger(candidate.amountMinor) && candidate.amountMinor > 0;
  const hasValidDate = candidate.occurredAt instanceof Date
    && Number.isFinite(candidate.occurredAt.getTime());
  if (!hasValidAmount || !merchant || !hasValidDate) {
    return { autoConfirm: false, reason: 'datos-faltantes' };
  }

  const accountMatch = resolveCandidateAccount({
    candidate,
    instruments,
    accounts,
    accountHistory,
  });

  if (accountMatch.status === 'ambiguous') {
    return { autoConfirm: false, reason: 'cuenta-ambigua' };
  }
  if (accountMatch.status !== 'matched') {
    return { autoConfirm: false, reason: 'cuenta-sin-match' };
  }

  const category = inferMerchantCategory({
    merchant,
    expenseCategories,
    history,
    suggestedCategory: candidate.source === 'android-shortcut'
      ? candidate.suggestedCategory
      : undefined,
  });

  if (!category) {
    return { autoConfirm: false, reason: 'sin-categoria-confiable' };
  }

  return {
    autoConfirm: true,
    accountId: accountMatch.accountId,
    category,
    ...(accountMatch.instrumentId ? { instrumentId: accountMatch.instrumentId } : {}),
  };
}
