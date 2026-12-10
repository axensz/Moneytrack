'use client';

import React, { useState, useCallback } from 'react';
import { Sparkles, Loader2, RefreshCw } from 'lucide-react';
import type { FinancialPlan, PlanConfig } from '../../../../hooks/useFinancialPlan';
import { getFinancialAdvice } from '../../../../lib/geminiPlan';
import { useGeminiKey } from '../../../../contexts/GeminiKeyContext';
import { renderMarkdown } from '../../../chat/components/ChatMarkdown';

interface Props {
  plan: FinancialPlan;
  config: PlanConfig;
}

export const FinancialPlanAI: React.FC<Props> = ({ plan, config }) => {
  const { isConfigured, hasConsent } = useGeminiKey();
  const [advice, setAdvice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // S4: sin key configurada o sin consentimiento, no ofrecer la función de IA.
  const aiEnabled = isConfigured && hasConsent;

  const fetchAdvice = useCallback(async () => {
    setLoading(true);
    try {
      const result = await getFinancialAdvice(plan, config);
      setAdvice(result);
    } catch {
      setAdvice('No pude generar consejos en este momento. Intenta de nuevo.');
    } finally {
      setLoading(false);
    }
  }, [plan, config]);

  if (!aiEnabled) return null;

  if (!advice && !loading) {
    return (
      <section className="card h-full flex flex-col justify-between" aria-labelledby="plan-ai-cta-title">
        <div className="flex items-start gap-3 mb-4">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10">
            <Sparkles size={15} className="text-primary-on-surface" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h3 id="plan-ai-cta-title" className="text-sm font-bold text-foreground">
              Análisis con IA
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
              Genera un resumen personalizado con ajustes concretos para tu mes.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={fetchAdvice}
          className="min-h-11 w-full inline-flex items-center justify-center gap-2 rounded-xl border border-primary/25 bg-primary/5 px-4 py-2.5 text-sm font-semibold text-primary-on-surface hover:bg-primary/10 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <Sparkles size={15} aria-hidden="true" />
          <span>Obtener consejos personalizados con IA</span>
        </button>
      </section>
    );
  }

  return (
    <section className="card h-full flex flex-col" aria-labelledby="plan-ai-title">
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <Sparkles size={16} className="text-primary-on-surface" aria-hidden="true" />
          <h3 id="plan-ai-title" className="text-sm font-bold text-foreground">
            Consejos IA
          </h3>
        </div>
        <button
          type="button"
          onClick={fetchAdvice}
          disabled={loading}
          aria-label="Actualizar consejos IA"
          title="Actualizar consejos IA"
          className="min-h-11 min-w-11 inline-flex items-center justify-center text-muted-foreground hover:text-primary-on-surface rounded-lg hover:bg-primary/10 transition-colors disabled:opacity-50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          {loading
            ? <Loader2 size={15} className="animate-spin" aria-hidden="true" />
            : <RefreshCw size={15} aria-hidden="true" />}
        </button>
      </div>
      {loading ? (
        <div className="flex items-center gap-2 py-4 justify-center text-sm text-muted-foreground">
          <Loader2 size={16} className="animate-spin" aria-hidden="true" />
          <span>Analizando tus finanzas…</span>
        </div>
      ) : (
        <div className="space-y-1.5 text-sm text-foreground/90 leading-relaxed max-w-[65ch] [&_ol]:space-y-2.5 [&_ol]:mt-2.5 [&_ul]:space-y-2 [&_ul]:mt-2 [&_strong]:text-foreground">
          {renderMarkdown(advice ?? '')}
        </div>
      )}
    </section>
  );
};
