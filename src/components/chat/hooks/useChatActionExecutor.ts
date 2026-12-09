'use client';

import { useCallback, useRef, useState } from 'react';
import type {
  Account,
  Budget,
  Categories,
  RecurringPayment,
  Transaction,
} from '../../../types/finance';
import {
  createAiLedgerOperationId,
  nextMsgId,
  type UIChatMessage,
} from '../chatTypes';
import { dispatchChatAction } from './chatActionHandlers';

export interface UseChatActionExecutorParams {
  messages: UIChatMessage[];
  setMessages: React.Dispatch<React.SetStateAction<UIChatMessage[]>>;
  accounts: Account[];
  categories: Categories;
  budgets?: Budget[];
  balanceTransactions: Transaction[];
  onAddTransaction: (tx: Omit<Transaction, 'id' | 'createdAt'>) => Promise<void>;
  onUpdateTransaction: (id: string, updates: Partial<Transaction>) => Promise<void>;
  onAddCategory: (type: 'income' | 'expense', name: string) => Promise<void>;
  onAddBudget?: (budget: Omit<Budget, 'id' | 'createdAt'>) => Promise<void>;
  onUpdateBudget?: (id: string, updates: Partial<Budget>) => Promise<void>;
  onAddRecurringPayment?: (payment: Omit<RecurringPayment, 'id' | 'createdAt'>) => Promise<void>;
}

const buildMarkActionExecuted = (
  msgId: string,
  setMessages: React.Dispatch<React.SetStateAction<UIChatMessage[]>>
) => (content: string) => {
  setMessages(prev => [
    ...prev.map(message => (
      message.id === msgId
        ? { ...message, actionExecuted: true, financialCommitted: true }
        : message
    )),
    { id: nextMsgId(), role: 'model', content },
  ]);
};

const buildCreateCategoryAfterCommit = (
  msgId: string,
  onAddCategory: (type: 'income' | 'expense', name: string) => Promise<void>,
  setMessages: React.Dispatch<React.SetStateAction<UIChatMessage[]>>
) => async (categoryType: 'income' | 'expense', name: string): Promise<boolean> => {
  try {
    await onAddCategory(categoryType, name);
    return true;
  } catch (categoryError) {
    const categoryErrorMessage = categoryError instanceof Error
      ? categoryError.message
      : String(categoryError);
    setMessages(prev => [
      ...prev.map(message => (
        message.id === msgId ? { ...message, financialCommitted: true } : message
      )),
      {
        id: nextMsgId(),
        role: 'model',
        content: `⚠️ El movimiento financiero sí quedó registrado, pero no pude guardar la categoría **"${name}"**: ${categoryErrorMessage}. Reintenta confirmar para completar la categoría; el movimiento no se duplicará.`,
      },
    ]);
    return false;
  }
};

const applyRejectAction = (
  prev: UIChatMessage[],
  msgIndex: number
): UIChatMessage[] => {
  const updated = [...prev];
  const target = updated[msgIndex];
  updated[msgIndex] = { ...target, action: undefined };
  updated.push({
    id: nextMsgId(),
    role: 'model',
    content: target?.financialCommitted
      ? 'Entendido. No se reintentó crear la categoría; el movimiento financiero permanece registrado.'
      : 'Entendido, no se realizó ningún cambio. 👍',
  });
  return updated;
};

export function useChatActionExecutor(params: UseChatActionExecutorParams) {
  const {
    messages, setMessages, accounts, categories, budgets, balanceTransactions,
    onAddTransaction, onUpdateTransaction, onAddCategory,
    onAddBudget, onUpdateBudget, onAddRecurringPayment,
  } = params;
  const [executingAction, setExecutingAction] = useState<number | null>(null);
  const executingActionRef = useRef<string | null>(null);

  const handleConfirmAction = useCallback(async (msgIndex: number) => {
    const msg = messages[msgIndex];
    if (!msg?.action || msg.actionExecuted || executingActionRef.current !== null) return;

    executingActionRef.current = msg.id;
    setExecutingAction(msgIndex);
    try {
      const action = msg.action;
      await dispatchChatAction(action, {
        msg, accounts, categories, budgets, balanceTransactions,
        onAddTransaction, onUpdateTransaction, onAddCategory,
        onAddBudget, onUpdateBudget, onAddRecurringPayment,
        operationIdFor: (scope?: string) => createAiLedgerOperationId(msg.id, action, scope),
        markActionExecuted: buildMarkActionExecuted(msg.id, setMessages),
        createCategoryAfterCommit: buildCreateCategoryAfterCommit(
          msg.id, onAddCategory, setMessages
        ),
      });
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      setMessages(prev => [
        ...prev,
        { id: nextMsgId(), role: 'model', content: `❌ Error al ejecutar la acción: ${errorMsg}` },
      ]);
    } finally {
      if (executingActionRef.current === msg.id) executingActionRef.current = null;
      setExecutingAction(null);
    }
  }, [
    accounts, balanceTransactions, budgets, categories, messages,
    onAddBudget, onAddCategory, onAddRecurringPayment, onAddTransaction,
    onUpdateBudget, onUpdateTransaction, setMessages,
  ]);

  const handleRejectAction = useCallback((msgIndex: number) => {
    setMessages(prev => applyRejectAction(prev, msgIndex));
  }, [setMessages]);

  return { executingAction, handleConfirmAction, handleRejectAction };
}
