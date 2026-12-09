'use client';

import React from 'react';
import { Send } from 'lucide-react';

export interface ChatComposerProps {
  configured: boolean;
  showSuggestions: boolean;
  suggestions: string[];
  input: string;
  isLoading: boolean;
  inputRef: React.RefObject<HTMLInputElement | null>;
  onInputChange: (value: string) => void;
  onKeyDown: (event: React.KeyboardEvent) => void;
  onSend: () => void;
  onSelectSuggestion: (text: string) => void;
}

export const ChatComposer: React.FC<ChatComposerProps> = ({
  configured,
  showSuggestions,
  suggestions,
  input,
  isLoading,
  inputRef,
  onInputChange,
  onKeyDown,
  onSend,
  onSelectSuggestion,
}) => (
  <>
    {showSuggestions && (
      <div className="px-3 sm:px-4 pb-2 flex flex-wrap gap-1.5 shrink-0 animate-in fade-in duration-200">
        {suggestions.map((suggestion) => (
          <button
            key={suggestion}
            onClick={() => onSelectSuggestion(suggestion)}
            className="text-xs px-3 py-1.5 rounded-full bg-muted text-primary hover:bg-surface-primary transition-colors border border-border-accent"
          >
            {suggestion}
          </button>
        ))}
      </div>
    )}

    <div data-assistant-composer className="border-t border-border p-3 shrink-0 bg-card">
      {!configured ? (
        <p className="text-xs text-center text-gray-500 dark:text-gray-400 py-2">
          Agrega tu API key de Gemini en <strong>Ajustes → Asistente IA</strong> para activar el asistente.
          <br />
          <a
            href="https://aistudio.google.com/apikey"
            target="_blank"
            rel="noopener noreferrer"
            className="text-purple-600 dark:text-purple-400 hover:text-purple-700 dark:hover:text-purple-300 underline mt-1 inline-block transition-colors"
          >
            Obtener API key gratis →
          </a>
        </p>
      ) : (
        <div className="flex items-center gap-2">
          <input
            ref={inputRef}
            aria-label="Mensaje para el asistente"
            type="text"
            value={input}
            onChange={(e) => onInputChange(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Pregunta sobre tus finanzas..."
            disabled={isLoading}
            className="flex-1 px-3 py-2.5 text-sm rounded-xl border border-border bg-input text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-50 transition-[border-color,box-shadow]"
          />
          <button
            onClick={onSend}
            disabled={!input.trim() || isLoading}
            className="p-2.5 rounded-xl bg-primary-solid text-primary-foreground hover:opacity-90 transition-opacity disabled:opacity-40 disabled:cursor-not-allowed"
            aria-label="Enviar mensaje"
          >
            <Send size={16} />
          </button>
        </div>
      )}
    </div>
  </>
);
