import type { Account, Transaction } from '../../types/finance';
import {
  cleanMerchantForAnalysis,
  containsWholePhrase,
  MERCHANT_PATTERN_RULES,
  normalizeMerchant,
  pickMostFrequentKey,
  recordCount,
} from './merchantRules';

/** `Map<comercioNormalizado, Map<categoria, conteo>>`. */
export type MerchantCategoryHistory = Map<string, Map<string, number>>;

/** `Map<comercioNormalizado, Map<accountId, conteo>>`. */
export type MerchantAccountHistory = Map<string, Map<string, number>>;

function buildMerchantValueHistory(
  transactions: readonly Transaction[],
  extractValue: (transaction: Transaction) => string | undefined,
): Map<string, Map<string, number>> {
  const history = new Map<string, Map<string, number>>();
  for (const transaction of transactions) {
    if (transaction.type !== 'expense') continue;
    const value = extractValue(transaction)?.trim();
    const description = transaction.description?.trim();
    if (!value || !description) continue;
    const normalized = normalizeMerchant(description);
    if (!normalized) continue;
    recordCount(history, normalized, value);
    const cleaned = cleanMerchantForAnalysis(description);
    if (cleaned && cleaned !== normalized) {
      recordCount(history, cleaned, value);
    }
  }
  return history;
}

export function buildMerchantCategoryHistory(
  transactions: readonly Transaction[],
): MerchantCategoryHistory {
  return buildMerchantValueHistory(transactions, transaction => transaction.category);
}

export function buildMerchantAccountHistory(
  transactions: readonly Transaction[],
): MerchantAccountHistory {
  return buildMerchantValueHistory(transactions, transaction => transaction.accountId);
}

function resolvePartialHistoryCategory(
  history: MerchantCategoryHistory,
  probe: string,
): string | null {
  if (probe.length < 4) return null;
  const aggregated = new Map<string, number>();
  for (const [historyMerchant, counts] of history) {
    if (historyMerchant.length < 4) continue;
    if (
      containsWholePhrase(probe, historyMerchant)
      || containsWholePhrase(historyMerchant, probe)
    ) {
      for (const [category, count] of counts) {
        aggregated.set(category, (aggregated.get(category) ?? 0) + count);
      }
    }
  }
  return pickMostFrequentKey(aggregated);
}

function resolveHistoryCategory(
  history: MerchantCategoryHistory,
  merchant: string,
): string | null {
  const normalized = normalizeMerchant(merchant);
  if (!normalized) return null;

  const exact = pickMostFrequentKey(history.get(normalized));
  if (exact) return exact;

  const cleaned = cleanMerchantForAnalysis(merchant);
  if (cleaned && cleaned !== normalized) {
    const cleanedMatch = pickMostFrequentKey(history.get(cleaned));
    if (cleanedMatch) return cleanedMatch;
  }

  return resolvePartialHistoryCategory(history, cleaned || normalized);
}

function resolvePatternCategory(merchant: string): string | null {
  const normalized = normalizeMerchant(merchant);
  const cleaned = cleanMerchantForAnalysis(merchant);
  for (const rule of MERCHANT_PATTERN_RULES) {
    const matches = rule.keywords.some(keyword => (
      keyword.length <= 3
        ? containsWholePhrase(normalized, keyword) || containsWholePhrase(cleaned, keyword)
        : normalized.includes(keyword) || cleaned.includes(keyword)
    ));
    if (matches) return rule.category;
  }
  return null;
}

function matchUserExpenseCategory(
  candidateCategory: string | null | undefined,
  expenseCategories: readonly string[],
): string | null {
  if (!candidateCategory) return null;
  if (expenseCategories.includes(candidateCategory)) return candidateCategory;
  const normalizedTarget = normalizeMerchant(candidateCategory);
  if (!normalizedTarget) return null;
  return expenseCategories.find(
    current => normalizeMerchant(current) === normalizedTarget,
  ) ?? null;
}

export function inferMerchantCategory(input: {
  merchant: string;
  expenseCategories: readonly string[];
  history?: MerchantCategoryHistory;
  suggestedCategory?: string;
}): string | null {
  const { merchant, expenseCategories, history, suggestedCategory } = input;
  const fromSuggestion = matchUserExpenseCategory(suggestedCategory, expenseCategories);
  if (fromSuggestion) return fromSuggestion;

  const trimmed = merchant?.trim() ?? '';
  if (!trimmed) return null;

  if (history) {
    const historyRaw = resolveHistoryCategory(history, trimmed);
    if (historyRaw) return matchUserExpenseCategory(historyRaw, expenseCategories);
  }

  return matchUserExpenseCategory(resolvePatternCategory(trimmed), expenseCategories);
}

function filterActiveAccountCounts(
  counts: Map<string, number> | undefined,
  activeIds: ReadonlySet<string | undefined>,
): Map<string, number> | undefined {
  if (!counts) return undefined;
  const filtered = new Map<string, number>();
  for (const [accountId, count] of counts) {
    if (accountId && activeIds.has(accountId)) filtered.set(accountId, count);
  }
  return filtered;
}

export function resolveAccountFromHistory(
  accountHistory: MerchantAccountHistory | undefined,
  merchant: string,
  activeAccounts: readonly Account[],
): string | null {
  if (!accountHistory || accountHistory.size === 0) return null;
  const activeIds = new Set(activeAccounts.map(account => account.id));

  const normalized = normalizeMerchant(merchant);
  const exact = pickMostFrequentKey(filterActiveAccountCounts(accountHistory.get(normalized), activeIds));
  if (exact) return exact;

  const cleaned = cleanMerchantForAnalysis(merchant);
  if (cleaned && cleaned !== normalized) {
    const cleanedMatch = pickMostFrequentKey(
      filterActiveAccountCounts(accountHistory.get(cleaned), activeIds),
    );
    if (cleanedMatch) return cleanedMatch;
  }

  return null;
}
