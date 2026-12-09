'use client';

import React from 'react';
import { Bot, Loader2, RefreshCw, User, XCircle } from 'lucide-react';
import type { ChatAction } from '../../../lib/gemini';
import type { Account, Categories } from '../../../types/finance';
import type { PendingChatRequest, UIChatMessage } from '../chatTypes';
import { ChatActionCard } from './ChatActionCard';
import { renderMarkdown, TokenBadge } from './ChatMarkdown';

interface ChatMessageItemProps {
  msg: UIChatMessage;
  index: number;
  accounts: Account[];
  categories: Categories;
  executingAction: number | null;
  onUpdateAction: (msgIndex: number, updated: ChatAction) => void;
  onConfirmAction: (msgIndex: number) => void;
  onRejectAction: (msgIndex: number) => void;
}

const ChatMessageItem: React.FC<ChatMessageItemProps> = ({
  msg,
  index,
  accounts,
  categories,
  executingAction,
  onUpdateAction,
  onConfirmAction,
  onRejectAction,
}) => {
  // No renderizar el placeholder de streaming aún vacío: el loader ya
  // da feedback y así no aparece un globo vacío junto al spinner.
  if (msg.role === 'model' && msg.content === '' && !msg.action) return null;
  const isUser = msg.role === 'user';

  return (
    <React.Fragment>
      <div
        className={`flex gap-2 ${isUser ? 'justify-end' : 'justify-start'} animate-in fade-in duration-200`}
      >
        {!isUser && (
          <div className="shrink-0 w-7 h-7 rounded-full bg-surface-primary text-primary-text flex items-center justify-center mt-1 border border-border-accent">
            <Bot size={14} />
          </div>
        )}
        <div
          className={`max-w-[calc(100%-3rem)] px-3 py-2 rounded-2xl text-sm leading-relaxed break-words overflow-wrap-anywhere shadow-sm ${isUser
            ? 'bg-primary-solid text-primary-foreground rounded-br-md whitespace-pre-wrap'
            : 'bg-card text-card-foreground rounded-bl-md border border-border'
          }`}
          style={{ wordBreak: 'break-word', overflowWrap: 'anywhere' }}
        >
          {isUser ? msg.content : renderMarkdown(msg.content)}
          {!isUser && msg.tokenUsage && <TokenBadge tokenUsage={msg.tokenUsage} />}
        </div>
        {isUser && (
          <div className="shrink-0 w-7 h-7 rounded-full bg-primary-solid text-primary-foreground flex items-center justify-center mt-1 border border-border-accent">
            <User size={14} />
          </div>
        )}
      </div>

      {msg.action && !msg.actionExecuted && (
        <div className="ml-9 max-w-[calc(100%-3rem)]">
          <ChatActionCard
            action={msg.action}
            isExecuting={executingAction === index}
            accounts={accounts}
            categories={categories}
            onActionChange={(updated) => onUpdateAction(index, updated)}
            onConfirm={() => onConfirmAction(index)}
            onReject={() => onRejectAction(index)}
          />
        </div>
      )}
      {msg.actionExecuted && (
        <div className="ml-9">
          <span className="text-xs text-success italic">Acción ejecutada ✓</span>
        </div>
      )}
    </React.Fragment>
  );
};

const ChatLoadingBubble: React.FC<{ waitPhase: 'thinking' | 'reasoning' }> = ({ waitPhase }) => (
  <div className="flex gap-2 justify-start animate-in fade-in duration-200">
    <div className="shrink-0 w-7 h-7 rounded-full bg-surface-primary text-primary-text flex items-center justify-center mt-1 border border-border-accent">
      <Bot size={14} />
    </div>
    <div className="bg-card text-card-foreground px-4 py-3 rounded-2xl rounded-bl-md shadow-sm border border-border">
      <div className="flex items-center gap-2">
        <Loader2 size={16} className="animate-spin text-primary" />
        <span className="text-xs text-muted-foreground">
          {waitPhase === 'reasoning' ? 'Razonando…' : 'Pensando...'}
        </span>
      </div>
      {waitPhase === 'reasoning' && (
        <p className="mt-1 text-[11px] text-muted-foreground">Esto puede tardar un poco</p>
      )}
    </div>
  </div>
);

export interface ChatMessageListProps {
  messages: UIChatMessage[];
  accounts: Account[];
  categories: Categories;
  executingAction: number | null;
  isLoading: boolean;
  streamingHasContent: boolean;
  waitPhase: 'thinking' | 'reasoning';
  error: string | null;
  failedRequest: PendingChatRequest | null;
  messagesEndRef: React.RefObject<HTMLDivElement | null>;
  onUpdateAction: (msgIndex: number, updated: ChatAction) => void;
  onConfirmAction: (msgIndex: number) => void;
  onRejectAction: (msgIndex: number) => void;
  onRetryFailedRequest: () => void;
}

export const ChatMessageList: React.FC<ChatMessageListProps> = ({
  messages,
  accounts,
  categories,
  executingAction,
  isLoading,
  streamingHasContent,
  waitPhase,
  error,
  failedRequest,
  messagesEndRef,
  onUpdateAction,
  onConfirmAction,
  onRejectAction,
  onRetryFailedRequest,
}) => (
  <div
    data-assistant-messages
    className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden p-3 sm:p-4 space-y-3 scrollbar-thin"
  >
    {messages.map((msg, index) => (
      <ChatMessageItem
        key={msg.id}
        msg={msg}
        index={index}
        accounts={accounts}
        categories={categories}
        executingAction={executingAction}
        onUpdateAction={onUpdateAction}
        onConfirmAction={onConfirmAction}
        onRejectAction={onRejectAction}
      />
    ))}

    {isLoading && !streamingHasContent && <ChatLoadingBubble waitPhase={waitPhase} />}

    {error && (
      <div
        role="alert"
        className="text-center px-3 py-2 text-xs text-destructive bg-destructive-muted rounded-lg border border-destructive animate-in fade-in duration-200"
      >
        <div className="flex items-center justify-center gap-2">
          <XCircle size={14} />
          <span>{error}</span>
        </div>
        {failedRequest && (
          <button
            type="button"
            onClick={onRetryFailedRequest}
            disabled={isLoading}
            className="control-target-44 mx-auto mt-1 inline-flex items-center justify-center gap-1.5 rounded-lg px-3 font-semibold text-destructive hover:bg-destructive/10 disabled:opacity-50"
          >
            <RefreshCw size={13} aria-hidden="true" />
            Reintentar
          </button>
        )}
      </div>
    )}

    <div ref={messagesEndRef} />
  </div>
);
