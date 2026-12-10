import type { ChatAction, ChatMessage } from '../../lib/gemini';
import { AI_CHAT_STORAGE_KEY } from '../../utils/localData';

export { AI_CHAT_STORAGE_KEY };

export const getAiChatStorageKey = (userId?: string | null): string =>
  userId ? `${AI_CHAT_STORAGE_KEY}:${userId}` : AI_CHAT_STORAGE_KEY;

// Máximo de mensajes del historial enviados a la API para evitar exceder tokens
export const MAX_HISTORY_MESSAGES = 20;

// Umbral tras el cual la espera pasa de "Pensando..." a "Razonando…": suficiente
// para no dispararse en respuestas rápidas de Flash, pero corto para tranquilizar
// en modelos thinking que emiten thoughts antes del texto.
export const REASONING_THRESHOLD_MS = 8_000;

// Unique ID generator for chat messages
let msgIdCounter = 0;
export const nextMsgId = (): string => `msg-${++msgIdCounter}-${Date.now()}`;

// Local message type with unique ID for React keys. proposedAt fija la fecha
// implícita de una acción para que un reintento conserve exactamente el payload.
export type UIChatMessage = ChatMessage & {
  id: string;
  proposedAt?: number;
  financialCommitted?: boolean;
};

export interface PendingChatRequest {
  text: string;
  history: ChatMessage[];
}

export const WELCOME_MESSAGE: UIChatMessage = {
  id: 'welcome',
  role: 'model',
  content: '¡Hola! 👋 Soy tu asistente financiero. Puedo analizar tus gastos, darte consejos, **agregar transacciones** y **recategorizar** movimientos. ¿En qué te puedo ayudar?',
};

export const SUGGESTIONS = [
  '¿Cómo voy este mes?',
  '¿En qué gasto más?',
  'Gasté 35mil en almuerzo',
  'Recategoriza mis transacciones',
];

export function getChatErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (/failed to fetch|networkerror|network request failed|load failed/i.test(message)) {
    return 'No se pudo conectar con Gemini';
  }
  if (message.includes('429') || message.includes('RATE_LIMIT') || message.includes('quota')) {
    return 'Cuota agotada temporalmente. El asistente reintentará automáticamente. Si persiste, espera 2 minutos e intenta de nuevo.';
  }
  // 503/500/UNAVAILABLE/overloaded = el MODELO está saturado (no es la key).
  // Debe ir ANTES del chequeo de API key: un 503 de Gemini NO significa key
  // inválida, y mostrar ese mensaje confunde al usuario (lo hacía antes).
  if (/\b50[0-9]\b/.test(message) || /unavailable|overloaded|high demand|try again later/i.test(message)) {
    return 'El modelo de IA está saturado en este momento. Intenta de nuevo en unos segundos o cambia de modelo en Ajustes → Asistente IA (p. ej. Flash-Lite suele estar más libre).';
  }
  // API key realmente inválida: exigir la señal específica de Gemini, NO un "400"
  // genérico (muchos errores transitorios traen 400 sin ser problema de la key).
  if (message.includes('API_KEY_INVALID') || /api key not valid|invalid api key/i.test(message)) {
    return 'API key inválida. Revísala en Ajustes → Asistente IA.';
  }
  if (message.includes('PERMISSION_DENIED') || message.includes('403')) {
    return 'API key sin permisos. Habilita la API de Gemini en Google AI Studio.';
  }
  if (message.includes('API_KEY') || message.includes('configurada')) {
    return 'No hay API key de Gemini. Agrégala en Ajustes → Asistente IA.';
  }
  return `Error: ${message.slice(0, 150)}`;
}

export const createAiLedgerOperationId = (
  messageId: string,
  action: ChatAction,
  scope: string = action.type,
): string => {
  const input = `${messageId}\u001f${scope}\u001f${JSON.stringify(action)}`;
  let hash = 0x811c9dc5;
  for (let index = 0; index < input.length; index += 1) {
    hash = Math.imul(hash ^ input.charCodeAt(index), 0x01000193);
  }
  const safeMessageId = messageId.replace(/[^A-Za-z0-9._:-]/g, '-').slice(0, 64);
  const safeScope = scope.replace(/[^A-Za-z0-9._:-]/g, '-').slice(0, 48);
  return `ledger-mutation:ai:${safeMessageId}:${safeScope}:${(hash >>> 0).toString(36)}`;
};

export function loadSavedChatMessages(userId?: string | null): UIChatMessage[] {
  if (typeof window === 'undefined') return [WELCOME_MESSAGE];
  try {
    const saved = window.localStorage.getItem(getAiChatStorageKey(userId));
    if (saved) {
      const parsed = JSON.parse(saved) as UIChatMessage[];
      if (Array.isArray(parsed) && parsed.length > 0 && parsed[0]?.role === 'model') {
        return parsed;
      }
    }
  } catch {
    // Fallback to default welcome message
  }
  return [WELCOME_MESSAGE];
}

export function persistChatMessages(messages: UIChatMessage[], userId?: string | null): void {
  if (typeof window === 'undefined') return;
  const storageKey = getAiChatStorageKey(userId);
  try {
    if (messages.length <= 1) {
      window.localStorage.removeItem(storageKey);
    } else {
      window.localStorage.setItem(storageKey, JSON.stringify(messages.slice(-24)));
    }
  } catch {
    // Ignore storage quota errors
  }
}
