import type { Account } from '../../types/finance';
import type {
  PaymentInstrument,
  PendingTransactionImportCandidate,
} from '../../types/transactionImport';
import { matchPaymentInstrument } from '../paymentInstrumentMatching';
import {
  resolveAccountFromHistory,
  type MerchantAccountHistory,
} from './merchantHistory';
import {
  BANK_PACKAGE_KEYWORDS,
  containsWholePhrase,
  normalizeMerchant,
} from './merchantRules';

export type ResolvedCandidateAccount =
  | {
    status: 'matched';
    accountId: string;
    instrumentId?: string;
    source: 'shortcut' | 'instrument' | 'account-label' | 'package' | 'history';
  }
  | { status: 'ambiguous' }
  | { status: 'none' };

type ActiveAccount = Account & { id: string };

function resolveUniqueMatch(
  matches: readonly ActiveAccount[],
  source: 'account-label' | 'package',
): ResolvedCandidateAccount | null {
  if (matches.length === 1) {
    return { status: 'matched', accountId: matches[0].id, source };
  }
  if (matches.length > 1) return { status: 'ambiguous' };
  return null;
}

function resolveShortcutAccount(
  candidate: PendingTransactionImportCandidate,
  activeAccounts: readonly ActiveAccount[],
  accountHistory?: MerchantAccountHistory,
): ResolvedCandidateAccount {
  const suggested = activeAccounts.find(account => account.id === candidate.suggestedAccountId);
  if (suggested) return { status: 'matched', accountId: suggested.id, source: 'shortcut' };

  const historyAccountId = resolveAccountFromHistory(
    accountHistory,
    candidate.merchant,
    activeAccounts,
  );
  if (historyAccountId) {
    return { status: 'matched', accountId: historyAccountId, source: 'history' };
  }
  return { status: 'none' };
}

function resolveByPaymentInstrument(
  candidate: PendingTransactionImportCandidate,
  instruments: readonly PaymentInstrument[],
  activeAccounts: readonly ActiveAccount[],
): ResolvedCandidateAccount | null {
  const match = matchPaymentInstrument(
    {
      cardLast4: candidate.cardLast4,
      observedInstrumentLabel: candidate.observedInstrumentLabel,
    },
    instruments,
  );
  if (match.status === 'ambiguous') return { status: 'ambiguous' };
  if (match.status === 'conflict') return { status: 'none' };
  if (match.status !== 'matched') return null;

  const account = activeAccounts.find(current => current.id === match.accountId);
  if (!account) return { status: 'none' };
  return {
    status: 'matched',
    accountId: account.id,
    instrumentId: match.instrumentId,
    source: 'instrument',
  };
}

function resolveByObservedLabel(
  observedLabel: string,
  activeAccounts: readonly ActiveAccount[],
): ResolvedCandidateAccount | null {
  if (observedLabel.length < 3) return null;
  const byLabel = activeAccounts.filter(account => {
    const normalizedAccountName = normalizeMerchant(account.name);
    return (
      normalizedAccountName === observedLabel
      || containsWholePhrase(normalizedAccountName, observedLabel)
      || containsWholePhrase(observedLabel, normalizedAccountName)
    );
  });
  return resolveUniqueMatch(byLabel, 'account-label');
}

function resolveByBankPackage(
  sourcePackage: string | undefined,
  activeAccounts: readonly ActiveAccount[],
): ResolvedCandidateAccount | null {
  const normalizedPkg = (sourcePackage ?? '').toLowerCase();
  for (const rule of BANK_PACKAGE_KEYWORDS) {
    if (!normalizedPkg.includes(rule.packageToken)) continue;
    const matchingAccounts = activeAccounts.filter(account => {
      const normalizedName = normalizeMerchant(account.name);
      return rule.accountKeywords.some(keyword => (
        containsWholePhrase(normalizedName, keyword) || normalizedName.includes(keyword)
      ));
    });
    const resolved = resolveUniqueMatch(matchingAccounts, 'package');
    if (resolved) return resolved;
  }
  return null;
}

export function resolveCandidateAccount(input: {
  candidate: PendingTransactionImportCandidate;
  instruments: readonly PaymentInstrument[];
  accounts: readonly Account[];
  accountHistory?: MerchantAccountHistory;
}): ResolvedCandidateAccount {
  const { candidate, instruments, accounts, accountHistory } = input;
  const activeAccounts = accounts.filter(
    (account): account is ActiveAccount => Boolean(account.id) && !account.archived,
  );

  if (candidate.source === 'android-shortcut') {
    return resolveShortcutAccount(candidate, activeAccounts, accountHistory);
  }

  const byInstrument = resolveByPaymentInstrument(candidate, instruments, activeAccounts);
  if (byInstrument) return byInstrument;

  const cardLast4 = candidate.cardLast4?.trim();
  if (cardLast4) {
    const byLast4 = activeAccounts.filter(account => (
      normalizeMerchant(account.name).includes(cardLast4)
    ));
    return resolveUniqueMatch(byLast4, 'account-label') ?? { status: 'none' };
  }

  const observedLabel = normalizeMerchant(candidate.observedInstrumentLabel ?? '');
  const byLabel = resolveByObservedLabel(observedLabel, activeAccounts);
  if (byLabel) return byLabel;

  const byPackage = resolveByBankPackage(candidate.sourcePackage, activeAccounts);
  if (byPackage) return byPackage;

  if (!observedLabel) {
    const historyAccountId = resolveAccountFromHistory(
      accountHistory,
      candidate.merchant,
      activeAccounts,
    );
    if (historyAccountId) {
      return { status: 'matched', accountId: historyAccountId, source: 'history' };
    }
  }

  return { status: 'none' };
}
