'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  parseActionFromResponse,
  sendChatMessageStream,
  type ChatAction,
} from '../../../lib/gemini';
import type {
  Account,
  Budget,
  Categories,
  Debt,
  RecurringPayment,
  SavingsGoal,
  Transaction,
} from '../../../types/finance';
import { logger } from '../../../utils/logger';
import {
  getAiChatStorageKey,
  getChatErrorMessage,
  loadSavedChatMessages,
  MAX_HISTORY_MESSAGES,
  nextMsgId,
  persistChatMessages,
  REASONING_THRESHOLD_MS,
  SUGGESTIONS,
  WELCOME_MESSAGE,
  type PendingChatRequest,
  type UIChatMessage,
} from '../chatTypes';

export interface UseAIChatSessionParams {
  userId?: string | null;
  balanceTransactions: Transaction[];
  balancesReady: boolean;
  accounts: Account[];
  categories: Categories;
  budgets?: Budget[];
  recurringPayments?: RecurringPayment[];
  debts?: Debt[];
  savingsGoals?: SavingsGoal[];
}

interface ChatFinancialSnapshot {
  transactions: Transaction[];
  accounts: Account[];
  categories: Categories;
  budgets?: Budget[];
  recurringPayments?: RecurringPayment[];
  debts?: Debt[];
  savingsGoals?: SavingsGoal[];
}

interface ExecuteStreamRequestParams {
  request: PendingChatRequest;
  financialData: ChatFinancialSnapshot;
  isCurrentSession: () => boolean;
  clearReasoningTimer: () => void;
  startReasoningTimer: () => void;
  setMessages: React.Dispatch<React.SetStateAction<UIChatMessage[]>>;
  setIsLoading: (value: boolean) => void;
  setWaitPhase: (phase: 'thinking' | 'reasoning') => void;
  setStreamingHasContent: (value: boolean) => void;
  setError: (value: string | null) => void;
  setFailedRequest: (value: PendingChatRequest | null) => void;
}

function buildDynamicSuggestions(
  balanceTransactions: Transaction[],
  budgets?: Budget[],
  debts?: Debt[]
): string[] {
  const items: string[] = [];
  if (balanceTransactions.some(t => t.category === 'Otros')) {
    items.push('Categoriza mis gastos en "Otros"');
  }
  if (budgets?.some(b => b.isActive)) {
    items.push('¿Cómo van mis presupuestos este mes?');
  }
  if (debts?.some(d => !d.isSettled && d.remainingAmount > 0)) {
    items.push('¿Cuánto me deben y qué préstamos tengo pendientes?');
  }
  for (const fallback of SUGGESTIONS) {
    if (items.length >= 4) break;
    if (!items.includes(fallback)) items.push(fallback);
  }
  return items.slice(0, 4);
}

async function executeStreamRequest({
  request,
  financialData,
  isCurrentSession,
  clearReasoningTimer,
  startReasoningTimer,
  setMessages,
  setIsLoading,
  setWaitPhase,
  setStreamingHasContent,
  setError,
  setFailedRequest,
}: ExecuteStreamRequestParams): Promise<void> {
  setIsLoading(true);
  setError(null);
  setFailedRequest(null);
  setWaitPhase('thinking');
  setStreamingHasContent(false);
  startReasoningTimer();

  const streamingId = nextMsgId();
  const proposedAt = Date.now();
  let sawDelta = false;
  setMessages(prev => [...prev, { id: streamingId, role: 'model', content: '', proposedAt }]);

  try {
    const { text: rawText, action: toolAction, tokenUsage } = await sendChatMessageStream(
      request.text,
      request.history,
      financialData,
      (fullText) => {
        if (!fullText || !isCurrentSession()) return;
        if (!sawDelta) {
          sawDelta = true;
          clearReasoningTimer();
          setStreamingHasContent(true);
        }
        setMessages(prev => prev.map(m => (m.id === streamingId ? { ...m, content: fullText } : m)));
      },
    );

    if (!isCurrentSession()) return;
    clearReasoningTimer();
    const { text, action: textAction } = parseActionFromResponse(rawText);
    const action = toolAction ?? textAction;
    setMessages(prev => prev.map(m => (
      m.id === streamingId ? { ...m, content: text, action, tokenUsage, proposedAt } : m
    )));
  } catch (err) {
    if (!isCurrentSession()) return;
    logger.error('[AIChatBot] Error sending message', err);
    clearReasoningTimer();
    setMessages(prev => prev.filter(m => m.id !== streamingId));
    setError(getChatErrorMessage(err));
    setFailedRequest(request);
  } finally {
    if (isCurrentSession()) {
      setStreamingHasContent(false);
      setIsLoading(false);
    }
  }
}

const buildChatRequest = (
  text: string,
  messages: UIChatMessage[]
): PendingChatRequest => ({
  text,
  history: messages
    .filter((_, index) => index > 0)
    .slice(-MAX_HISTORY_MESSAGES)
    .map((message) => ({ role: message.role, content: message.content })),
});

const clearStoredChatHistory = (userId?: string | null): void => {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(getAiChatStorageKey(userId));
  } catch {
    // Ignore storage errors
  }
};

function useReasoningTimer(setWaitPhase: (phase: 'thinking' | 'reasoning') => void) {
  const reasoningTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (reasoningTimerRef.current !== null) clearTimeout(reasoningTimerRef.current);
  }, []);

  const clearReasoningTimer = useCallback(() => {
    if (reasoningTimerRef.current !== null) {
      clearTimeout(reasoningTimerRef.current);
      reasoningTimerRef.current = null;
    }
  }, []);

  const startReasoningTimer = useCallback(() => {
    clearReasoningTimer();
    reasoningTimerRef.current = setTimeout(() => setWaitPhase('reasoning'), REASONING_THRESHOLD_MS);
  }, [clearReasoningTimer, setWaitPhase]);

  return { clearReasoningTimer, startReasoningTimer };
}

function useUserSessionSync(params: {
  userId: string | null;
  messages: UIChatMessage[];
  isLoading: boolean;
  onUserChange: (nextMessages: UIChatMessage[]) => void;
}) {
  const { userId, messages, isLoading, onUserChange } = params;
  const prevUserIdRef = useRef<string | null>(userId);

  useEffect(() => {
    if (prevUserIdRef.current === userId) return;
    prevUserIdRef.current = userId;
    onUserChange(loadSavedChatMessages(userId));
  }, [userId, onUserChange]);

  useEffect(() => {
    if (!isLoading && prevUserIdRef.current === userId) {
      persistChatMessages(messages, userId);
    }
  }, [messages, isLoading, userId]);
}

export function useAIChatSession(params: UseAIChatSessionParams) {
  const {
    userId = null,
    balanceTransactions, balancesReady, accounts, categories,
    budgets, recurringPayments, debts, savingsGoals,
  } = params;
  const [messages, setMessages] = useState<UIChatMessage[]>(() => loadSavedChatMessages(userId));
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [waitPhase, setWaitPhase] = useState<'thinking' | 'reasoning'>('thinking');
  const [streamingHasContent, setStreamingHasContent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failedRequest, setFailedRequest] = useState<PendingChatRequest | null>(null);
  const sessionEpochRef = useRef(0);
  const { clearReasoningTimer, startReasoningTimer } = useReasoningTimer(setWaitPhase);

  const resetSessionState = useCallback((nextMessages: UIChatMessage[]) => {
    sessionEpochRef.current += 1;
    clearReasoningTimer();
    setMessages(nextMessages);
    setInput('');
    setIsLoading(false);
    setStreamingHasContent(false);
    setError(null);
    setFailedRequest(null);
  }, [clearReasoningTimer]);

  useUserSessionSync({ userId, messages, isLoading, onUserChange: resetSessionState });

  const financialData = useMemo(
    () => ({
      transactions: balanceTransactions,
      accounts, categories, budgets, recurringPayments, debts, savingsGoals,
    }),
    [balanceTransactions, accounts, categories, budgets, recurringPayments, debts, savingsGoals]
  );

  const dynamicSuggestions = useMemo(
    () => buildDynamicSuggestions(balanceTransactions, budgets, debts),
    [balanceTransactions, budgets, debts]
  );

  const performRequest = useCallback(async (request: PendingChatRequest) => {
    const requestEpoch = sessionEpochRef.current;
    const isCurrentSession = () => sessionEpochRef.current === requestEpoch;
    await executeStreamRequest({
      request, financialData, isCurrentSession, clearReasoningTimer, startReasoningTimer,
      setMessages, setIsLoading, setWaitPhase, setStreamingHasContent,
      setError, setFailedRequest,
    });
  }, [financialData, clearReasoningTimer, startReasoningTimer]);

  const sendMessage = useCallback(async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || isLoading) return;
    if (!balancesReady) {
      setError('Espera un momento: aún estamos cargando el historial financiero completo.');
      return;
    }
    const request = buildChatRequest(trimmed, messages);
    setMessages(previous => [...previous, { id: nextMsgId(), role: 'user', content: trimmed }]);
    setInput('');
    await performRequest(request);
  }, [balancesReady, isLoading, messages, performRequest]);

  const retryFailedRequest = useCallback(() => {
    if (failedRequest && !isLoading) void performRequest(failedRequest);
  }, [failedRequest, isLoading, performRequest]);

  const handleClearChat = useCallback(() => {
    clearStoredChatHistory(userId);
    resetSessionState([WELCOME_MESSAGE]);
  }, [userId, resetSessionState]);

  const handleUpdateAction = useCallback((msgIndex: number, updatedAction: ChatAction) => {
    setMessages(prev => prev.map((m, idx) => (idx === msgIndex ? { ...m, action: updatedAction } : m)));
  }, []);

  return {
    messages, setMessages, input, setInput, isLoading, waitPhase,
    streamingHasContent, error, failedRequest, dynamicSuggestions,
    sendMessage, retryFailedRequest, handleClearChat, handleUpdateAction,
  };
}
