'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Calendar, ChevronDown, Sparkles, Loader2 } from 'lucide-react';
import type { DateRangePreset } from '../../../../types/finance';
import { DATE_PRESETS } from '../../../../utils/dateUtils';
import { isGeminiConfigured } from '../../../../lib/gemini';
import { getGeminiClient, isAiEnabled } from '../../../../lib/geminiClient';
import { getGeminiModel, dateRangeResponseSchema, geminiJsonConfig, parseGeminiJson } from '../../../../lib/geminiConfig';

interface DateFilterDropdownProps {
  dateRangePreset: DateRangePreset;
  setDateRangePreset: (preset: DateRangePreset) => void;
  customStartDate: string;
  setCustomStartDate: (date: string) => void;
  customEndDate: string;
  setCustomEndDate: (date: string) => void;
  showDatePicker: boolean;
  setShowDatePicker: (show: boolean) => void;
  align?: 'left' | 'right';
}

interface DateRangeAIResult {
  startDate: string;
  endDate: string;
}

function isDateRangeAIResult(value: unknown): value is DateRangeAIResult {
  if (!value || typeof value !== 'object') return false;
  const data = value as Partial<DateRangeAIResult>;
  const isoDate = /^\d{4}-\d{2}-\d{2}$/;
  return (
    typeof data.startDate === 'string' &&
    typeof data.endDate === 'string' &&
    isoDate.test(data.startDate) &&
    isoDate.test(data.endDate)
  );
}

export async function parseDateWithAI(query: string): Promise<DateRangeAIResult | null> {
  if (!isAiEnabled()) return null;

  const today = new Date();
  const todayStr = today.toISOString().split('T')[0];
  const dayOfWeek = today.toLocaleDateString('es-CO', { weekday: 'long' });

  const ai = await getGeminiClient();
  const response = await ai.models.generateContent({
    model: getGeminiModel(),
    contents: `Hoy es ${dayOfWeek} ${todayStr}. El usuario quiere filtrar por rango de fechas y dice: "${query}". Responde SOLO un JSON con formato {"startDate":"YYYY-MM-DD","endDate":"YYYY-MM-DD"}. Sin explicaciones.`,
    config: {
      ...geminiJsonConfig(dateRangeResponseSchema),
      temperature: 0,
      maxOutputTokens: 256,
    },
  });

  const parsed = parseGeminiJson<unknown>(response.text ?? '', 'object');
  return isDateRangeAIResult(parsed) ? parsed : null;
}

/**
 * Dropdown para filtrar transacciones por rango de fecha
 */
export const DateFilterDropdown: React.FC<DateFilterDropdownProps> = ({
  dateRangePreset,
  setDateRangePreset,
  customStartDate,
  setCustomStartDate,
  customEndDate,
  setCustomEndDate,
  showDatePicker,
  setShowDatePicker,
  align = 'left',
}) => {
  const dropdownRef = useRef<HTMLDivElement>(null);
  const [aiQuery, setAiQuery] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');

  // Cerrar al hacer clic fuera
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setShowDatePicker(false);
      }
    }

    if (showDatePicker) {
      document.addEventListener('mousedown', handleClickOutside);
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [showDatePicker, setShowDatePicker]);

  const handleAIDateParse = async () => {
    if (!aiQuery.trim()) return;
    setAiLoading(true);
    setAiError('');

    try {
      const result = await parseDateWithAI(aiQuery.trim());
      if (result) {
        setDateRangePreset('custom');
        setCustomStartDate(result.startDate);
        setCustomEndDate(result.endDate);
        setAiQuery('');
        setShowDatePicker(false);
      } else {
        setAiError('No pude interpretar las fechas. Intenta de otra forma.');
      }
    } catch {
      setAiError('Error al consultar la IA. Intenta de nuevo.');
    } finally {
      setAiLoading(false);
    }
  };

  // Copy unificado: "Fecha" en reposo (preset 'all'), si no la etiqueta del preset.
  const isActive = dateRangePreset !== 'all';
  const currentLabel = isActive
    ? DATE_PRESETS.find((p) => p.value === dateRangePreset)?.label || 'Fecha'
    : 'Fecha';

  return (
    <div
      className="relative"
      ref={dropdownRef}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && showDatePicker) {
          e.stopPropagation();
          setShowDatePicker(false);
        }
      }}
    >
      <button
        type="button"
        onClick={() => setShowDatePicker(!showDatePicker)}
        aria-haspopup="dialog"
        aria-expanded={showDatePicker}
        className={`flex items-center gap-1.5 min-h-[44px] px-3 py-2 rounded-lg text-xs sm:text-sm font-medium transition-colors flex-shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${isActive
          ? 'bg-[var(--balance-accent)] text-[var(--balance-accent-foreground)] border border-[var(--border-accent)]'
          : 'bg-card text-foreground border border-[var(--border)] hover:border-[var(--border-accent)]'
          }`}
      >
        <Calendar size={16} aria-hidden="true" />
        <span className="truncate max-w-[120px] sm:max-w-[140px]">{currentLabel}</span>
        <ChevronDown size={14} className="flex-shrink-0" aria-hidden="true" />
      </button>

      {showDatePicker && (
        <div role="dialog" aria-label="Filtrar por fecha" className={`absolute top-full mt-1 z-[100] bg-card rounded-xl shadow-xl border border-[var(--border)] p-2 min-w-[240px] max-w-[calc(100vw-2rem)] animate-in fade-in zoom-in-95 ${align === 'left' ? 'left-0 origin-top-left' : 'right-0 origin-top-right'}`}>
          {/* AI date input */}
          {isGeminiConfigured() && (
            <div className="mb-2 pb-2 border-b border-[var(--border)]">
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={aiQuery}
                  onChange={(e) => setAiQuery(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleAIDateParse()}
                  placeholder="Ej: desde el lunes pasado hasta hoy"
                  className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border)] bg-[var(--input)] text-foreground placeholder-[var(--muted-foreground)]"
                  disabled={aiLoading}
                />
                <button
                  onClick={handleAIDateParse}
                  disabled={aiLoading || !aiQuery.trim()}
                  className="flex items-center justify-center px-2 py-1.5 rounded-lg bg-primary-solid text-[var(--primary-foreground)] hover:opacity-90 disabled:opacity-50 transition-opacity"
                  title="Interpretar con IA"
                >
                  {aiLoading ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                </button>
              </div>
              {aiError && <p className="text-[10px] text-destructive mt-1">{aiError}</p>}
            </div>
          )}

          <div className="space-y-0.5">
            {DATE_PRESETS.map((preset) => (
              <button
                key={preset.value}
                onClick={() => {
                  setDateRangePreset(preset.value);
                  if (preset.value !== 'custom') setShowDatePicker(false);
                }}
                className={`w-full text-left px-3 py-2 rounded-lg text-sm transition-colors ${dateRangePreset === preset.value
                  ? 'bg-[var(--balance-accent)] text-[var(--balance-accent-foreground)]'
                  : 'hover:bg-[var(--muted)] text-foreground'
                  }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          {/* Campos de fecha personalizada */}
          {dateRangePreset === 'custom' && (
            <div className="mt-2 pt-2 border-t border-[var(--border)] space-y-2">
              <div>
                <label className="text-xs text-muted-foreground mb-1 block">Desde</label>
                <input
                  type="date"
                  value={customStartDate}
                  onChange={(e) => setCustomStartDate(e.target.value)}
                  className="w-full px-2 py-1.5 text-sm rounded-lg border border-[var(--border)] bg-[var(--input)] text-foreground"
                />
              </div>
              <div>
                <label className="text-xs text-muted-foreground mb-1 block">Hasta</label>
                <input
                  type="date"
                  value={customEndDate}
                  onChange={(e) => setCustomEndDate(e.target.value)}
                  className="w-full px-2 py-1.5 text-sm rounded-lg border border-[var(--border)] bg-[var(--input)] text-foreground"
                />
              </div>
              <button
                onClick={() => setShowDatePicker(false)}
                className="w-full py-2 text-sm bg-primary-solid text-[var(--primary-foreground)] rounded-lg hover:opacity-90 font-medium transition-opacity"
              >
                Aplicar
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
