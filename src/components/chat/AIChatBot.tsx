'use client';

import React, { useRef, useEffect, useCallback, memo } from 'react';
import { X, Bot, Trash2 } from 'lucide-react';
import { isGeminiConfigured } from '../../lib/gemini';
import * as financeSelectors from '../../hooks/useFinanceSelectors';
import { AI_CHAT_STORAGE_KEY } from './chatTypes';
import { ChatComposer } from './components/ChatComposer';
import { ChatMessageList } from './components/ChatMessageList';
import { useAIChatSession } from './hooks/useAIChatSession';
import { useChatActionExecutor } from './hooks/useChatActionExecutor';

export { AI_CHAT_STORAGE_KEY };

interface AIChatBotProps {
  isOpen: boolean;
  onClose: () => void;
  returnFocusRef: React.RefObject<HTMLElement | null>;
  userId?: string | null;
}

function useChatFinanceDomains() {
  const txDomain = financeSelectors.useTransactionDomain();
  const { accounts } = financeSelectors.useAccountDomain();
  const { categories, addCategory } = financeSelectors.useCategoryDomain();
  const budgetsDomain = 'useBudgetsDomain' in financeSelectors
    ? financeSelectors.useBudgetsDomain()
    : undefined;
  const recurringDomain = 'useRecurringDomain' in financeSelectors
    ? financeSelectors.useRecurringDomain()
    : undefined;
  const debtsDomain = 'useDebtsDomain' in financeSelectors
    ? financeSelectors.useDebtsDomain()
    : undefined;
  const goalsDomain = 'useGoalsDomain' in financeSelectors
    ? financeSelectors.useGoalsDomain()
    : undefined;

  return {
    balanceTransactions: txDomain.balanceTransactions,
    balancesReady: txDomain.balancesReady,
    onAddTransaction: txDomain.addTransaction,
    onUpdateTransaction: txDomain.updateTransaction,
    accounts,
    categories,
    onAddCategory: addCategory,
    budgets: budgetsDomain?.budgets,
    onAddBudget: budgetsDomain?.addBudget,
    onUpdateBudget: budgetsDomain?.updateBudget,
    recurringPayments: recurringDomain?.recurringPayments,
    onAddRecurringPayment: recurringDomain?.addRecurringPayment,
    debts: debtsDomain?.debts,
    savingsGoals: goalsDomain?.savingsGoals,
  };
}

interface ChatHeaderProps {
  totalTokens: number;
  onClearChat: () => void;
  onClose: () => void;
}

const ChatHeader: React.FC<ChatHeaderProps> = ({ totalTokens, onClearChat, onClose }) => (
  <div data-assistant-titlebar className="flex items-center justify-between px-4 py-3 bg-primary-solid text-primary-foreground shrink-0">
    <div className="flex items-center gap-2 relative z-10">
      <div className="p-1.5 bg-white/15 rounded-lg">
        <Bot size={18} className="drop-shadow-sm" />
      </div>
      <div>
        <h2 id="assistant-title" className="text-sm font-semibold drop-shadow-sm">Asistente MoneyTrack</h2>
        {totalTokens > 0 && (
          <p className="text-[10px] text-white/80 font-mono drop-shadow-sm">
            {totalTokens.toLocaleString()} tokens usados
          </p>
        )}
      </div>
    </div>
    <div className="flex items-center gap-1 relative z-10">
      <button
        type="button"
        data-assistant-focus-fallback
        onClick={onClearChat}
        className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-lg hover:bg-white/15 transition-colors"
        title="Limpiar chat"
        aria-label="Limpiar conversación"
      >
        <Trash2 size={16} className="drop-shadow-sm" />
      </button>
      <button
        type="button"
        onClick={onClose}
        className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-lg hover:bg-white/15 transition-colors"
        aria-label="Cerrar chat"
      >
        <X size={18} className="drop-shadow-sm" />
      </button>
    </div>
  </div>
);

function useChatPanelFocus(
  isOpen: boolean,
  onClose: () => void,
  returnFocusRef: React.RefObject<HTMLElement | null>,
  messages: unknown
) {
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  useEffect(() => {
    if (!isOpen) return;
    const composer = inputRef.current;
    const fallback = panelRef.current?.querySelector<HTMLButtonElement>(
      '[data-assistant-focus-fallback]:not([disabled])',
    );
    (composer && !composer.disabled ? composer : fallback)?.focus();
  }, [isOpen]);

  const requestClose = useCallback(() => {
    onClose();
    queueMicrotask(() => {
      const trigger = returnFocusRef.current;
      if (trigger?.isConnected) trigger.focus();
    });
  }, [onClose, returnFocusRef]);

  const handlePanelKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      requestClose();
    },
    [requestClose],
  );

  return { messagesEndRef, inputRef, panelRef, requestClose, handlePanelKeyDown };
}

export const AIChatBot: React.FC<AIChatBotProps> = memo(({
  isOpen,
  onClose,
  returnFocusRef,
  userId = null,
}) => {
  const domains = useChatFinanceDomains();
  const session = useAIChatSession({
    userId,
    balanceTransactions: domains.balanceTransactions,
    balancesReady: domains.balancesReady,
    accounts: domains.accounts,
    categories: domains.categories,
    budgets: domains.budgets,
    recurringPayments: domains.recurringPayments,
    debts: domains.debts,
    savingsGoals: domains.savingsGoals,
  });

  const { executingAction, handleConfirmAction, handleRejectAction } = useChatActionExecutor({
    messages: session.messages,
    setMessages: session.setMessages,
    accounts: domains.accounts,
    categories: domains.categories,
    budgets: domains.budgets,
    balanceTransactions: domains.balanceTransactions,
    onAddTransaction: domains.onAddTransaction,
    onUpdateTransaction: domains.onUpdateTransaction,
    onAddCategory: domains.onAddCategory,
    onAddBudget: domains.onAddBudget,
    onUpdateBudget: domains.onUpdateBudget,
    onAddRecurringPayment: domains.onAddRecurringPayment,
  });

  const { messagesEndRef, inputRef, panelRef, requestClose, handlePanelKeyDown } = useChatPanelFocus(
    isOpen,
    onClose,
    returnFocusRef,
    session.messages
  );
  const configured = isGeminiConfigured();

  const { sendMessage, input } = session;
  const handleSend = useCallback(() => {
    void sendMessage(input);
  }, [sendMessage, input]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  }, [handleSend]);

  const handleSuggestion = useCallback((text: string) => {
    void sendMessage(text);
  }, [sendMessage]);

  // El shell controla la visibilidad; mantener este componente montado conserva
  // el borrador y la conversación entre cierres.
  if (!configured || !isOpen) return null;

  const totalTokens = session.messages.reduce(
    (sum, m) => sum + (m.tokenUsage?.totalTokens ?? 0),
    0
  );

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-modal="false"
      aria-labelledby="assistant-title"
      onKeyDown={handlePanelKeyDown}
      className="absolute inset-x-3 top-3 bottom-[calc(var(--shell-nav-h,72px)+env(safe-area-inset-bottom))] sm:left-auto sm:right-4 sm:bottom-4 sm:w-[420px] z-[80] flex flex-col min-w-0 max-w-[calc(100%-1.5rem)] bg-card text-card-foreground rounded-2xl shadow-2xl border border-border overflow-hidden animate-in slide-in-from-bottom-2 fade-in duration-200"
    >
      <ChatHeader
        totalTokens={totalTokens}
        onClearChat={session.handleClearChat}
        onClose={requestClose}
      />

      <ChatMessageList
        messages={session.messages}
        accounts={domains.accounts}
        categories={domains.categories}
        executingAction={executingAction}
        isLoading={session.isLoading}
        streamingHasContent={session.streamingHasContent}
        waitPhase={session.waitPhase}
        error={session.error}
        failedRequest={session.failedRequest}
        messagesEndRef={messagesEndRef}
        onUpdateAction={session.handleUpdateAction}
        onConfirmAction={handleConfirmAction}
        onRejectAction={handleRejectAction}
        onRetryFailedRequest={session.retryFailedRequest}
      />

      <ChatComposer
        configured={configured}
        showSuggestions={session.messages.length <= 1 && !session.isLoading && configured}
        suggestions={session.dynamicSuggestions}
        input={session.input}
        isLoading={session.isLoading}
        inputRef={inputRef}
        onInputChange={session.setInput}
        onKeyDown={handleKeyDown}
        onSend={handleSend}
        onSelectSuggestion={handleSuggestion}
      />
    </div>
  );
});

AIChatBot.displayName = 'AIChatBot';
