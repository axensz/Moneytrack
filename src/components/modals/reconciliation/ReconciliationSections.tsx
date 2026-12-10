import { CheckCircle2, RefreshCw, Wrench } from 'lucide-react';
import type {
  LedgerAccountReconciliation,
  LedgerReconciliationIssue,
  LedgerReconciliationIssueCode,
  LedgerReconciliationReport,
} from '../../../utils/ledgerReconciliation';
import {
  buildAssetAdjustmentPlan,
  buildCreditHistoryAuthorityPlan,
  buildCreditPersistedAuthorityPlan,
  type LedgerRepairPlan,
} from '../../../utils/ledgerRepairPlans';
import {
  ISSUE_LABELS,
  issueTone,
  visibleIssueMessage,
} from './reconciliationDisplayHelpers';

export function ReconciliationStatusBanner({
  status,
  error,
  onRetry,
}: {
  status: string;
  error: Error | null;
  onRetry: () => void;
}) {
  if (status === 'guest') {
    return (
      <div className="rounded-xl border border-warning/40 bg-warning-muted p-4 text-warning">
        <p className="font-semibold">Inicia sesión para conciliar el libro completo.</p>
        <p className="mt-1 text-sm">
          El modo invitado no puede ejecutar reparaciones autenticadas ni afirmar que la fuente remota está completa.
        </p>
      </div>
    );
  }

  if (status === 'loading') {
    return (
      <div className="flex min-h-48 flex-col items-center justify-center gap-3 text-center" role="status">
        <RefreshCw className="h-6 w-6 animate-spin text-primary" aria-hidden="true" />
        <div>
          <p className="font-semibold text-foreground">Leyendo la autoridad completa del servidor</p>
          <p className="mt-1 text-sm text-muted-foreground">Las acciones permanecen deshabilitadas mientras se concilia.</p>
        </div>
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div className="rounded-xl border border-destructive/40 bg-destructive-muted p-4 text-destructive">
        <p className="font-semibold">No se pudo cargar la conciliación</p>
        <p className="mt-1 text-sm">{error?.message}</p>
        <button
          type="button"
          onClick={onRetry}
          className="control-target-44 mt-3 rounded-lg border border-destructive px-4 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          Reintentar
        </button>
      </div>
    );
  }

  return null;
}

export function ReconciliationIssuesSection({
  issues,
  hideBalances,
  canBuildPlans,
  onPrepareLinkRepair,
  onPrepareRecurringRepair,
}: {
  issues: readonly LedgerReconciliationIssue[];
  hideBalances: boolean;
  canBuildPlans: boolean;
  onPrepareLinkRepair: (issue: LedgerReconciliationIssue) => void;
  onPrepareRecurringRepair: (issue: LedgerReconciliationIssue) => void;
}) {
  if (issues.length === 0) {
    return (
      <div className="flex items-start gap-3 rounded-xl border border-success/40 bg-success-muted p-4 text-success">
        <CheckCircle2 className="mt-0.5 shrink-0" size={20} aria-hidden="true" />
        <div>
          <p className="font-semibold">Libro conciliado</p>
          <p className="mt-1 text-sm">No se encontraron inconsistencias en la fuente completa.</p>
        </div>
      </div>
    );
  }

  return (
    <section aria-labelledby="ledger-issues-title">
      <h4 id="ledger-issues-title" className="mb-3 font-semibold text-foreground">
        Clasificaciones ({issues.length})
      </h4>
      <div className="space-y-2">
        {issues.map(reconciliationIssue => (
          <div
            key={reconciliationIssue.id}
            className={`rounded-xl border p-3 ${issueTone(reconciliationIssue.code)}`}
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <p className="font-semibold">{ISSUE_LABELS[reconciliationIssue.code]}</p>
                <p className="mt-1 break-words text-sm">
                  {visibleIssueMessage(reconciliationIssue, hideBalances)}
                </p>
                <p className="mt-1 break-all font-mono text-xs opacity-80">
                  {reconciliationIssue.entityId}
                </p>
              </div>
              {canBuildPlans && reconciliationIssue.code === 'broken-link' && (
                <button
                  type="button"
                  onClick={() => onPrepareLinkRepair(reconciliationIssue)}
                  className="control-target-44 shrink-0 rounded-lg border border-current px-3 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  Preparar vínculo
                </button>
              )}
              {canBuildPlans && reconciliationIssue.code === 'recurring-duplicate' && (
                <button
                  type="button"
                  onClick={() => onPrepareRecurringRepair(reconciliationIssue)}
                  className="control-target-44 shrink-0 rounded-lg border border-current px-3 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  Preparar desduplicación
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function Metric({
  label,
  value,
  emphasized = false,
}: {
  label: string;
  value: string;
  emphasized?: boolean;
}) {
  return (
    <div className={`rounded-lg bg-muted px-2.5 py-2 ${emphasized ? 'ring-1 ring-primary/30' : ''}`}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={`mt-0.5 truncate ${emphasized ? 'font-bold text-foreground' : 'font-medium text-foreground'}`}>
        {value}
      </dd>
    </div>
  );
}

export function AccountReconciliationCard({
  accountReport,
  report,
  amount,
  canBuildPlans,
  onPreparePlan,
}: {
  accountReport: LedgerAccountReconciliation;
  report: LedgerReconciliationReport;
  amount: (value: number) => string;
  canBuildPlans: boolean;
  onPreparePlan: (builder: () => LedgerRepairPlan) => void;
}) {
  const badgeClass = accountReport.status === 'ok'
    ? 'bg-success-muted text-success'
    : accountReport.status === 'negative-explained'
      ? 'bg-warning-muted text-warning'
      : 'bg-destructive-muted text-destructive';

  return (
    <article className="rounded-xl border border-border bg-card p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h5 className="font-semibold text-foreground">{accountReport.accountName}</h5>
          <p className="mt-0.5 text-xs uppercase tracking-wide text-muted-foreground">
            {accountReport.accountType}
          </p>
        </div>
        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${badgeClass}`}>
          {accountReport.status === 'ok'
            ? 'Conciliada'
            : ISSUE_LABELS[accountReport.status as LedgerReconciliationIssueCode]}
        </span>
      </div>

      <dl
        data-testid={`account-equation-${accountReport.accountId}`}
        className="mt-4 grid grid-cols-2 gap-2 text-sm sm:grid-cols-3"
      >
        <Metric label="Inicial" value={amount(accountReport.initialBalance)} />
        <Metric label="Ingresos" value={amount(accountReport.paidIncome)} />
        <Metric label="Gastos" value={amount(accountReport.paidExpense)} />
        <Metric label="Transferencias +" value={amount(accountReport.incomingTransfers)} />
        <Metric label="Transferencias −" value={amount(accountReport.outgoingTransfers)} />
        <Metric label="Calculado" value={amount(accountReport.calculatedBalance)} emphasized />
      </dl>

      {accountReport.creditAuthority && (
        <div className="mt-4 rounded-lg bg-muted p-3 text-sm">
          <p className="font-medium text-foreground">Autoridad de tarjeta</p>
          <dl className="mt-2 grid grid-cols-2 gap-2">
            <Metric
              label="usedCredit"
              value={accountReport.creditAuthority.persistedUsedCredit === null
                ? 'No válido'
                : amount(accountReport.creditAuthority.persistedUsedCredit)}
            />
            <Metric label="Historial" value={amount(accountReport.creditAuthority.historicalUsedCredit)} />
          </dl>
          {canBuildPlans && accountReport.status === 'credit-divergence' && (
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => onPreparePlan(() => buildCreditHistoryAuthorityPlan({
                  report,
                  accountId: accountReport.accountId,
                }))}
                className="control-target-44 rounded-lg border border-primary px-3 text-sm font-semibold text-primary-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                Usar historial
              </button>
              <button
                type="button"
                onClick={() => onPreparePlan(() => buildCreditPersistedAuthorityPlan({
                  report,
                  accountId: accountReport.accountId,
                  effectiveAt: new Date(),
                }))}
                className="control-target-44 rounded-lg border border-primary px-3 text-sm font-semibold text-primary-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                Conservar usedCredit
              </button>
            </div>
          )}
        </div>
      )}

      {accountReport.crossingZeroTransactionIds.length > 0 && (
        <div className="mt-4 rounded-lg border border-warning/30 bg-warning-muted p-3 text-sm text-warning">
          <p className="font-medium">Cruces por cero</p>
          <ul className="mt-1 space-y-1">
            {accountReport.movements
              .filter(movement => movement.crossesZero)
              .map(movement => (
                <li key={movement.transactionId} className="flex justify-between gap-3">
                  <span className="truncate font-mono text-xs">{movement.transactionId}</span>
                  <span>{amount(movement.runningBalance)}</span>
                </li>
              ))}
          </ul>
        </div>
      )}

      <p className="mt-3 text-xs text-muted-foreground">
        {accountReport.movements.length} movimientos pagados · {accountReport.pendingRows.length} pendientes excluidos de la ecuación
      </p>
      {canBuildPlans && accountReport.status === 'negative-explained' && (
        <button
          type="button"
          onClick={() => onPreparePlan(() => buildAssetAdjustmentPlan({
            report,
            accountId: accountReport.accountId,
            targetBalance: 0,
            effectiveAt: new Date(),
          }))}
          className="control-target-44 mt-3 inline-flex w-full items-center justify-center gap-2 rounded-lg border border-primary px-4 text-sm font-semibold text-primary-on-surface hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <Wrench size={17} aria-hidden="true" />
          Preparar ajuste a cero
        </button>
      )}
    </article>
  );
}
