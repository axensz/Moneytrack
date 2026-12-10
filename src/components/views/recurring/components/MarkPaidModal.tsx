'use client';

import React, { useMemo, useRef, useState } from 'react';
import { PlusCircle, Link2, ChevronLeft } from 'lucide-react';
import { showToast } from '../../../../utils/toastHelpers';
import { logger } from '../../../../utils/logger';
import type { RecurringPayment, Account, Transaction } from '../../../../types/finance';
import { getRecurringLinkCandidates } from '../../../../utils/recurringPayments';
import { BaseModal } from '../../../modals/BaseModal';

interface MarkPaidModalProps {
  isOpen: boolean;
  payment: RecurringPayment | null;
  accounts: Account[];
  /** Historial completo confirmado (gastos pagados para vincular). */
  transactions: Transaction[];
  defaultAccountId?: string;
  formatCurrency: (amount: number) => string;
  onClose: () => void;
  /** Registra un gasto nuevo ya pagado y lo enlaza al ciclo actual. */
  onRegister: (payment: RecurringPayment, accountId: string) => Promise<void>;
  /** Vincula una transacción existente al pago y al ciclo actual. */
  onLinkExisting: (payment: RecurringPayment, transactionId: string) => Promise<void>;
}

type Mode = 'choose' | 'register' | 'link';

/**
 * Modal "Ya pagó": registra un pago nuevo o vincula una transacción existente
 * al ciclo actual del pago periódico. Ambos caminos estampan recurringCycle, así
 * que el pago aparece como pagado sin importar la fecha (ver cycleKey).
 */
export const MarkPaidModal: React.FC<MarkPaidModalProps> = ({
  isOpen,
  payment,
  accounts,
  transactions,
  defaultAccountId,
  formatCurrency,
  onClose,
  onRegister,
  onLinkExisting,
}) => {
  const [mode, setMode] = useState<Mode>('choose');
  const [accountId, setAccountId] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const activeAccounts = useMemo(
    () => accounts.filter((acc) => !acc.archived),
    [accounts],
  );

  const preferredAccountArchived = Boolean(
    payment?.accountId && accounts.some((a) => a.id === payment.accountId && a.archived),
  );

  // Reset al abrir.
  React.useEffect(() => {
    if (isOpen) {
      setMode('choose');
      const preferredId =
        (payment?.accountId && activeAccounts.some((a) => a.id === payment.accountId) ? payment.accountId : '')
        || (defaultAccountId && activeAccounts.some((a) => a.id === defaultAccountId) ? defaultAccountId : '')
        || activeAccounts[0]?.id
        || '';
      setAccountId(preferredId);
      setBusy(false);
      busyRef.current = false;
    }
  }, [isOpen, payment, defaultAccountId, activeAccounts]);

  const candidates = useMemo(() => {
    return payment ? getRecurringLinkCandidates(transactions, payment) : [];
  }, [transactions, payment]);

  const run = async (fn: () => Promise<void>, okMsg: string) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await fn();
      showToast.success(okMsg);
      onClose();
    } catch (error) {
      showToast.error('No se pudo guardar');
      logger.error('MarkPaidModal', error);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  return (
    <BaseModal
      isOpen={isOpen && !!payment}
      onClose={onClose}
      title={payment ? `${payment.name} · ${formatCurrency(payment.amount)}` : undefined}
      maxWidth="max-w-lg"
    >
      {payment && (
        <div>
          {/* Volver al paso de elección desde registrar/vincular */}
          {mode !== 'choose' && (
            <button
              type="button"
              onClick={() => setMode('choose')}
              className="inline-flex min-h-11 items-center gap-1 -mt-1 mb-2 px-1 text-sm text-muted-foreground hover:text-foreground rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <ChevronLeft size={18} aria-hidden="true" />
              Volver
            </button>
          )}

          {/* ── Elegir acción ── */}
          {mode === 'choose' && (
            <div className="mt-2 space-y-3">
              <button
                type="button"
                onClick={() => setMode('register')}
                className="w-full flex items-center gap-3 p-4 rounded-xl border-2 border-border-accent bg-primary/5 hover:border-primary transition-colors text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <PlusCircle size={22} className="text-primary-on-surface flex-shrink-0" aria-hidden="true" />
                <span>
                  <span className="block font-semibold text-foreground">Registrar pago ahora</span>
                  <span className="block text-sm text-muted-foreground">Crea el gasto y lo marca pagado este ciclo</span>
                </span>
              </button>

              <button
                type="button"
                onClick={() => setMode('link')}
                className="w-full flex items-center gap-3 p-4 rounded-xl border-2 border-border hover:border-border-accent transition-colors text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <Link2 size={22} className="text-muted-foreground flex-shrink-0" aria-hidden="true" />
                <span>
                  <span className="block font-semibold text-foreground">Vincular transacción existente</span>
                  <span className="block text-sm text-muted-foreground">Ya lo pagaste: elige el gasto y se enlaza a este ciclo</span>
                </span>
              </button>
            </div>
          )}

          {/* ── Registrar pago nuevo ── */}
          {mode === 'register' && (
            <div className="mt-5 space-y-4">
              {activeAccounts.length === 0 ? (
                <p className="text-sm text-destructive">Crea una cuenta primero para registrar el pago.</p>
              ) : (
                <>
                  <div>
                    <label htmlFor="mp-account" className="label-base">¿Desde qué cuenta pagaste?</label>
                    <select
                      id="mp-account"
                      value={accountId}
                      onChange={(e) => setAccountId(e.target.value)}
                      className="input-base"
                    >
                      {activeAccounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>{acc.name}</option>
                      ))}
                    </select>
                    {preferredAccountArchived && (
                      <p className="mt-1.5 text-xs text-muted-foreground">
                        La cuenta preferida anterior está archivada; se seleccionó una cuenta activa.
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => run(() => onRegister(payment, accountId), 'Pago registrado')}
                    disabled={busy || !accountId}
                    className={`btn-submit w-full ${busy || !accountId ? 'opacity-70 cursor-not-allowed' : ''}`}
                  >
                    {busy ? 'Guardando...' : `Registrar ${formatCurrency(payment.amount)}`}
                  </button>
                </>
              )}
            </div>
          )}

          {/* ── Vincular existente ── */}
          {mode === 'link' && (
            <div className="mt-5">
              {candidates.length === 0 ? (
                <p className="text-sm text-muted-foreground py-6 text-center">
                  No hay gastos recientes sin pago periódico para vincular.
                </p>
              ) : (
                <div className="space-y-2">
                  {candidates.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => run(() => onLinkExisting(payment, t.id!), 'Transacción vinculada')}
                      disabled={busy}
                      className="w-full min-h-11 flex items-center justify-between gap-3 p-3 rounded-lg border border-border hover:border-border-accent hover:bg-primary/5 transition-colors text-left disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      <span className="min-w-0">
                        <span className="block font-medium text-foreground truncate">
                          {t.description || t.category}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          {new Date(t.date).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' })}
                        </span>
                        {t.recurringPaymentId === payment.id && (
                          <span className="block text-xs text-warning">
                            Ya registrada · se moverá a este ciclo
                          </span>
                        )}
                      </span>
                      <span className="font-semibold font-mono tabular-nums text-foreground flex-shrink-0">
                        {formatCurrency(t.amount)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </BaseModal>
  );
};
