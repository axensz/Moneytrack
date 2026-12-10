'use client';

import React, { useState, useMemo } from 'react';
import { Search, Calendar, Tag, Wallet, TrendingUp, TrendingDown, ArrowRightLeft, ChevronDown } from 'lucide-react';
import type { Transaction, Account } from '../../../../types/finance';
import { TRANSFER_CATEGORY, SPECIAL_CATEGORIES } from '../../../../config/constants';
import { formatCurrency } from '../../../../utils/formatters';
import { ensureDate } from '../../../../utils/dateUtils';
import { useUIPreferences } from '../../../../contexts/UIPreferencesContext';

interface PeriodSummaryCardProps {
  transactions: Transaction[];
  accounts: Account[];
}

type SummaryType = 'all' | 'income' | 'expense';

export const PeriodSummaryCard: React.FC<PeriodSummaryCardProps> = ({
  transactions,
  accounts,
}) => {
  const { hideBalances } = useUIPreferences();
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedAccount, setSelectedAccount] = useState<string>('all');
  const [selectedType, setSelectedType] = useState<SummaryType>('all');
  const [isExpanded, setIsExpanded] = useState(true);

  const displayAmount = (amount: number) => hideBalances ? '••••••' : formatCurrency(amount);

  // Get unique categories from transactions
  const allCategories = useMemo(() => {
    const cats = new Set<string>();
    transactions.forEach(t => {
      if (t.category && t.category !== TRANSFER_CATEGORY) cats.add(t.category);
    });
    return Array.from(cats).sort();
  }, [transactions]);

  // Filter transactions based on query
  const filteredTransactions = useMemo(() => {
    if (!startDate && !endDate) return [];

    return transactions.filter(t => {
      // Exclude adjustment categories
      if (SPECIAL_CATEGORIES.adjustmentCategories.includes(t.category)) return false;

      // Date filter
      const txDate = ensureDate(t.date);
      if (startDate) {
        const start = new Date(startDate + 'T00:00:00');
        if (txDate < start) return false;
      }
      if (endDate) {
        const end = new Date(endDate + 'T23:59:59');
        if (txDate > end) return false;
      }

      // Type filter
      if (selectedType !== 'all' && t.type !== selectedType) return false;

      // Category filter
      if (selectedCategory !== 'all' && t.category !== selectedCategory) return false;

      // Account filter
      if (selectedAccount !== 'all' && t.accountId !== selectedAccount) return false;

      return true;
    });
  }, [transactions, startDate, endDate, selectedCategory, selectedAccount, selectedType]);

  // Calculate summary stats
  const summary = useMemo(() => {
    const income = filteredTransactions
      .filter(t => t.type === 'income')
      .reduce((sum, t) => sum + t.amount, 0);
    const expenses = filteredTransactions
      .filter(t => t.type === 'expense')
      .reduce((sum, t) => sum + t.amount, 0);

    // Category breakdown
    const byCategory = new Map<string, number>();
    filteredTransactions
      .filter(t => t.type !== 'transfer')
      .forEach(t => {
        const current = byCategory.get(t.category) || 0;
        byCategory.set(t.category, current + t.amount);
      });
    const categoryBreakdown = Array.from(byCategory.entries())
      .map(([name, amount]) => ({ name, amount }))
      .sort((a, b) => b.amount - a.amount);

    return {
      count: filteredTransactions.length,
      income,
      expenses,
      net: income - expenses,
      categoryBreakdown,
    };
  }, [filteredTransactions]);

  const hasQuery = startDate || endDate;

  return (
    <div className="card">
      <div className="flex items-center justify-between gap-2 mb-4">
        <h3 className="text-lg font-semibold text-foreground flex items-center gap-2">
          <Search size={20} className="text-primary-on-surface" aria-hidden="true" />
          Consulta por Periodo
        </h3>
        <button
          type="button"
          onClick={() => setIsExpanded(!isExpanded)}
          aria-expanded={isExpanded}
          aria-controls="period-summary-body"
          className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2.5 text-sm font-medium text-primary-on-surface hover:bg-primary/10 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
        >
          {isExpanded ? 'Ocultar' : 'Mostrar'}
          <ChevronDown
            size={16}
            className={`transition-transform ${isExpanded ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </button>
      </div>

      {isExpanded && (
        <div id="period-summary-body">
          {/* Query filters */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 mb-4">
            <div>
              <label htmlFor="period-start-date" className="flex items-center gap-1 text-xs font-medium text-muted-foreground mb-1">
                <Calendar size={12} aria-hidden="true" />
                <span>Desde</span>
              </label>
              <input
                id="period-start-date"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="input-base text-sm"
              />
            </div>
            <div>
              <label htmlFor="period-end-date" className="flex items-center gap-1 text-xs font-medium text-muted-foreground mb-1">
                <Calendar size={12} aria-hidden="true" />
                <span>Hasta</span>
              </label>
              <input
                id="period-end-date"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="input-base text-sm"
              />
            </div>
            <div>
              <label htmlFor="period-type" className="flex items-center gap-1 text-xs font-medium text-muted-foreground mb-1">
                <ArrowRightLeft size={12} aria-hidden="true" />
                <span>Tipo</span>
              </label>
              <select
                id="period-type"
                value={selectedType}
                onChange={(e) => setSelectedType(e.target.value as SummaryType)}
                className="input-base text-sm"
              >
                <option value="all">Todos</option>
                <option value="income">Ingresos</option>
                <option value="expense">Gastos</option>
              </select>
            </div>
            <div>
              <label htmlFor="period-category" className="flex items-center gap-1 text-xs font-medium text-muted-foreground mb-1">
                <Tag size={12} aria-hidden="true" />
                <span>Categoría</span>
              </label>
              <select
                id="period-category"
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                className="input-base text-sm"
              >
                <option value="all">Todas</option>
                {allCategories.map(cat => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="period-account" className="flex items-center gap-1 text-xs font-medium text-muted-foreground mb-1">
                <Wallet size={12} aria-hidden="true" />
                <span>Cuenta</span>
              </label>
              <select
                id="period-account"
                value={selectedAccount}
                onChange={(e) => setSelectedAccount(e.target.value)}
                className="input-base text-sm"
              >
                <option value="all">Todas</option>
                {accounts.map(acc => (
                  <option key={acc.id} value={acc.id}>{acc.name}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Results */}
          {hasQuery ? (
            <>
              {/* Summary cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mb-4">
                <div className="p-3 rounded-xl bg-muted/50 flex flex-col justify-between">
                  <p className="text-xs font-medium text-muted-foreground mb-1">Transacciones</p>
                  <p className="text-base sm:text-lg font-bold font-mono tabular-nums text-foreground">{summary.count}</p>
                </div>
                <div className="p-3 rounded-xl bg-success-muted flex flex-col justify-between">
                  <p className="text-xs font-medium text-success mb-1 flex items-center gap-1">
                    <TrendingUp size={12} aria-hidden="true" /> Ingresos
                  </p>
                  <p className="text-base sm:text-lg font-bold font-mono tabular-nums text-success break-words">{displayAmount(summary.income)}</p>
                </div>
                <div className="p-3 rounded-xl bg-destructive-muted flex flex-col justify-between">
                  <p className="text-xs font-medium text-destructive mb-1 flex items-center gap-1">
                    <TrendingDown size={12} aria-hidden="true" /> Gastos
                  </p>
                  <p className="text-base sm:text-lg font-bold font-mono tabular-nums text-destructive break-words">{displayAmount(summary.expenses)}</p>
                </div>
                <div className={`p-3 rounded-xl flex flex-col justify-between ${summary.net >= 0 ? 'bg-success-muted' : 'bg-destructive-muted'}`}>
                  <p className="text-xs font-medium text-muted-foreground mb-1">Neto</p>
                  <p className={`text-base sm:text-lg font-bold font-mono tabular-nums break-words ${summary.net >= 0 ? 'text-success' : 'text-destructive'}`}>
                    {summary.net >= 0 ? '+' : ''}{displayAmount(summary.net)}
                  </p>
                </div>
              </div>

              {/* Category breakdown */}
              {summary.categoryBreakdown.length > 0 && (
                <div className="mb-4">
                  <h4 className="text-sm font-semibold text-foreground mb-2">
                    Desglose por categoría
                  </h4>
                  <div className="space-y-1.5 max-h-[200px] overflow-y-auto scrollbar-thin pr-1">
                    {summary.categoryBreakdown.map((cat) => {
                      const maxAmount = summary.categoryBreakdown[0]?.amount || 1;
                      const pct = (cat.amount / maxAmount) * 100;
                      return (
                        <div key={cat.name} className="flex items-center gap-3">
                          <span className="text-xs text-muted-foreground w-28 truncate flex-shrink-0">
                            {cat.name}
                          </span>
                          <div className="flex-1 h-5 bg-muted rounded-full overflow-hidden">
                            <div
                              className="h-full bg-primary/70 rounded-full transition-[width]"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="text-xs font-medium font-mono tabular-nums text-foreground w-28 text-right flex-shrink-0">
                            {displayAmount(cat.amount)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          ) : (
            <p className="text-sm text-muted-foreground text-center py-6">
              Selecciona un rango de fechas para consultar
            </p>
          )}
        </div>
      )}
    </div>
  );
};
