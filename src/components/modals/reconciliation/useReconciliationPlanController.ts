import { useEffect, useState } from 'react';
import type { Transaction } from '../../../types/finance';
import type {
  LedgerReconciliationIssue,
  LedgerReconciliationReport,
} from '../../../utils/ledgerReconciliation';
import {
  buildLinkRepairPlan,
  buildRecurringDeduplicationPlan,
  type LedgerRepairPlan,
} from '../../../utils/ledgerRepairPlans';
import { accountForTransaction } from './reconciliationDisplayHelpers';

interface UseReconciliationPlanControllerParams {
  report: LedgerReconciliationReport | null;
  transactions: readonly Transaction[];
  executePlan: (plan: LedgerRepairPlan, confirmation: string) => Promise<unknown>;
}

function resolveLinkRepairRoles(
  report: LedgerReconciliationReport,
  transactions: readonly Transaction[],
  transactionIds: readonly string[],
): { creditId: string; sourceId: string } | null {
  const candidates = transactionIds
    .map(id => transactions.find(transaction => transaction.id === id))
    .filter((transaction): transaction is Transaction => Boolean(transaction));
  const credit = candidates.find(transaction => (
    transaction.type === 'income'
    && accountForTransaction(report.accounts, transaction)?.accountType === 'credit'
  ));
  const source = candidates.find(transaction => transaction.id !== credit?.id);
  if (!credit?.id || !source?.id) return null;
  return { creditId: credit.id, sourceId: source.id };
}

function parseRecurringCycleEntity(entityId: string): {
  recurringPaymentId: string;
  recurringCycle: string;
} | null {
  const separator = entityId.indexOf(':');
  if (separator < 1) return null;
  return {
    recurringPaymentId: entityId.slice(0, separator),
    recurringCycle: entityId.slice(separator + 1),
  };
}

export function useReconciliationPlanController({
  report,
  transactions,
  executePlan,
}: UseReconciliationPlanControllerParams) {
  const [selectedPlan, setSelectedPlan] = useState<LedgerRepairPlan | null>(null);
  const [confirmation, setConfirmation] = useState('');
  const [planError, setPlanError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    if (selectedPlan && report && selectedPlan.sourceFingerprint !== report.fingerprint) {
      setSelectedPlan(null);
      setConfirmation('');
    }
  }, [report, selectedPlan]);

  const preparePlan = (builder: () => LedgerRepairPlan) => {
    try {
      setSelectedPlan(builder());
      setConfirmation('');
      setPlanError(null);
      setSuccessMessage(null);
    } catch (err) {
      setPlanError(err instanceof Error ? err.message : 'No se pudo preparar el plan.');
    }
  };

  const prepareLinkRepair = (issue: LedgerReconciliationIssue) => {
    if (!report || !issue.transactionIds) return;
    const roles = resolveLinkRepairRoles(report, transactions, issue.transactionIds);
    if (!roles) {
      setPlanError('El vínculo no tiene dos roles inequívocos para preparar una reparación.');
      return;
    }
    preparePlan(() => buildLinkRepairPlan({
      report, transactions,
      creditTransactionId: roles.creditId,
      sourceTransactionId: roles.sourceId,
    }));
  };

  const prepareRecurringRepair = (issue: LedgerReconciliationIssue) => {
    if (!report || !issue.transactionIds?.length) return;
    const parsed = parseRecurringCycleEntity(issue.entityId);
    if (!parsed) {
      setPlanError('La identidad del ciclo periódico no es válida.');
      return;
    }
    preparePlan(() => buildRecurringDeduplicationPlan({
      report, transactions, ...parsed,
      keepTransactionId: [...issue.transactionIds!].sort()[0],
    }));
  };

  const applyPlan = async () => {
    if (!selectedPlan) return;
    try {
      await executePlan(selectedPlan, confirmation);
      setSuccessMessage('Plan aplicado. La conciliación fresca ya está visible.');
      setSelectedPlan(null);
      setConfirmation('');
      setPlanError(null);
    } catch (err) {
      setPlanError(err instanceof Error ? err.message : 'No se pudo ejecutar el plan.');
    }
  };

  const cancelPlan = () => {
    setSelectedPlan(null);
    setConfirmation('');
  };

  return {
    selectedPlan, confirmation, setConfirmation, planError, successMessage,
    preparePlan, prepareLinkRepair, prepareRecurringRepair, applyPlan, cancelPlan,
  };
}
