import { AlertTriangle, RefreshCw } from 'lucide-react';
import type { LedgerReconciliationReport } from '../../../utils/ledgerReconciliation';
import type { LedgerRepairPlan } from '../../../utils/ledgerRepairPlans';
import {
  maskedEvidence,
  visiblePlanTitle,
} from './reconciliationDisplayHelpers';

export function ReconciliationSourceSection({
  report,
  refreshing,
  executing,
  onRefresh,
}: {
  report: LedgerReconciliationReport;
  refreshing: boolean;
  executing: boolean;
  onRefresh: () => void;
}) {
  return (
    <section className="rounded-xl border border-border bg-card p-4" aria-labelledby="ledger-source-title">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h4 id="ledger-source-title" className="font-semibold text-foreground">Fuente y completitud</h4>
          <p className="mt-1 text-sm text-muted-foreground">
            Servidor · {report.complete ? 'autoridad completa' : 'autoridad incompleta'} · {report.sourceCounts.transactions} filas válidas · {report.sourceCounts.invalidTransactions} inválidas
          </p>
          <p className="mt-2 break-all font-mono text-xs text-muted-foreground">
            Huella: {report.fingerprint}
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing || executing}
          className="control-target-44 inline-flex items-center justify-center gap-2 rounded-lg border border-border px-4 text-sm font-semibold text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          aria-label="Actualizar conciliación"
        >
          <RefreshCw size={17} className={refreshing ? 'animate-spin' : ''} aria-hidden="true" />
          {refreshing ? 'Actualizando…' : 'Actualizar'}
        </button>
      </div>
    </section>
  );
}

export function ReconciliationFeedbackAlerts({
  planError,
  error,
  status,
  successMessage,
}: {
  planError: string | null;
  error: Error | null;
  status: string;
  successMessage: string | null;
}) {
  return (
    <>
      {(planError || error) && status !== 'error' && (
        <div className="flex items-start gap-2 rounded-xl border border-destructive/40 bg-destructive-muted p-3 text-sm text-destructive" role="alert">
          <AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>{planError ?? error?.message}</span>
        </div>
      )}
      {successMessage && (
        <div className="rounded-xl border border-success/40 bg-success-muted p-3 text-sm text-success" role="status">
          {successMessage}
        </div>
      )}
    </>
  );
}

function EvidenceBlock({
  title,
  testId,
  value,
  hidden,
}: {
  title: string;
  testId: string;
  value: Record<string, unknown>;
  hidden: boolean;
}) {
  return (
    <div className="min-w-0 rounded-lg bg-muted p-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</p>
      <pre
        data-testid={testId}
        className="mt-2 overflow-x-auto whitespace-pre-wrap break-words font-mono text-xs text-foreground"
      >
        {JSON.stringify(maskedEvidence(value, hidden), null, 2)}
      </pre>
    </div>
  );
}

export function RepairPlanPreviewSection({
  selectedPlan,
  hideBalances,
  confirmation,
  onConfirmationChange,
  canApply,
  executing,
  onCancel,
  onApply,
}: {
  selectedPlan: LedgerRepairPlan;
  hideBalances: boolean;
  confirmation: string;
  onConfirmationChange: (value: string) => void;
  canApply: boolean;
  executing: boolean;
  onCancel: () => void;
  onApply: () => void;
}) {
  return (
    <section className="rounded-xl border border-primary/40 bg-card p-4" aria-labelledby="repair-plan-title">
      <h4 id="repair-plan-title" className="font-semibold text-foreground">
        Vista previa: {visiblePlanTitle(selectedPlan, hideBalances)}
      </h4>
      <p className="mt-2 text-sm text-muted-foreground">{selectedPlan.riskSummary}</p>
      <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
        <EvidenceBlock title="Antes" testId="repair-before" value={selectedPlan.before} hidden={hideBalances} />
        <EvidenceBlock title="Después" testId="repair-after" value={selectedPlan.after} hidden={hideBalances} />
      </div>
      <div className="mt-4 rounded-lg border border-warning/30 bg-warning-muted p-3 text-sm text-warning">
        <p>Escribe exactamente:</p>
        <code data-testid="confirmation-phrase" className="mt-1 block break-all font-semibold">
          {selectedPlan.confirmationPhrase}
        </code>
      </div>
      <label className="mt-4 block text-sm font-medium text-foreground" htmlFor="ledger-confirmation">
        Confirmación exacta
      </label>
      <input
        id="ledger-confirmation"
        value={confirmation}
        onChange={event => onConfirmationChange(event.target.value)}
        autoComplete="off"
        spellCheck={false}
        className="control-target-44 mt-1 w-full rounded-lg border border-border bg-background px-3 font-mono text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      />
      <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button
          type="button"
          onClick={onCancel}
          className="control-target-44 rounded-lg border border-border px-4 text-sm font-semibold text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          Cancelar plan
        </button>
        <button
          type="button"
          onClick={onApply}
          disabled={!canApply}
          className="control-target-44 rounded-lg bg-primary-solid px-4 text-sm font-semibold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
        >
          {executing ? 'Aplicando…' : 'Aplicar plan confirmado'}
        </button>
      </div>
    </section>
  );
}
