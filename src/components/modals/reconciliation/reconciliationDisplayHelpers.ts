import type { Transaction } from '../../../types/finance';
import type {
  LedgerAccountReconciliation,
  LedgerReconciliationIssue,
  LedgerReconciliationIssueCode,
} from '../../../utils/ledgerReconciliation';
import type { LedgerRepairPlan } from '../../../utils/ledgerRepairPlans';

export const ISSUE_LABELS: Record<LedgerReconciliationIssueCode, string> = {
  incomplete: 'Autoridad incompleta',
  'invalid-record': 'Registro inválido',
  'orphan-reference': 'Referencia huérfana',
  'broken-link': 'Vínculo roto',
  'credit-divergence': 'Divergencia de crédito',
  'recurring-duplicate': 'Ciclo periódico duplicado',
  'dependent-debt-mismatch': 'Deuda dependiente inconsistente',
  'negative-explained': 'Negativo explicado',
};

export const issueTone = (code: LedgerReconciliationIssueCode): string => {
  if (
    code === 'negative-explained'
    || code === 'credit-divergence'
    || code === 'recurring-duplicate'
  ) {
    return 'border-warning/40 bg-warning-muted text-warning';
  }
  return 'border-destructive/40 bg-destructive-muted text-destructive';
};

export const maskedEvidence = (value: unknown, hidden: boolean): unknown => {
  if (hidden && typeof value === 'number') return '••••••';
  if (Array.isArray(value)) return value.map(item => maskedEvidence(item, hidden));
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .map(([key, item]) => [key, maskedEvidence(item, hidden)]),
    );
  }
  return value;
};

export const visibleIssueMessage = (
  reconciliationIssue: LedgerReconciliationIssue,
  hidden: boolean,
): string => {
  if (!hidden) return reconciliationIssue.message;
  if (reconciliationIssue.code === 'credit-divergence') {
    return 'La autoridad persistida y el historial completo no coinciden.';
  }
  if (reconciliationIssue.code === 'negative-explained') {
    return 'La ecuación completa explica un saldo negativo oculto.';
  }
  return reconciliationIssue.message;
};

export const visiblePlanTitle = (plan: LedgerRepairPlan, hidden: boolean): string => (
  hidden && plan.kind === 'asset-adjustment' ? 'Ajuste de saldo' : plan.title
);

export const accountForTransaction = (
  accounts: readonly LedgerAccountReconciliation[],
  transaction: Transaction,
) => accounts.find(account => account.accountId === transaction.accountId);
