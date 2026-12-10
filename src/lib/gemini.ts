/**
 * Servicio de IA con Google Gemini (Free Tier).
 * Fachada retrocompatible que delega tipos, contexto, acciones y prompts
 * en `src/lib/geminiChat/*`.
 */

import type { FunctionCall, GenerateContentResponse } from '@google/genai';
import { logger } from '../utils/logger';
import { getGeminiClient, isAiEnabled } from './geminiClient';
import {
  parseActionFromFunctionCall,
  parseActionFromInteractionPayload,
  parseActionFromResponse,
} from './geminiChat/chatActions';
import {
  buildChatRequest,
  extractGenerateContentTokenUsage,
} from './geminiChat/chatPrompts';
import type {
  ChatAction,
  ChatFinancialData,
  ChatMessage,
  FinancialContextOptions,
  TokenUsage,
} from './geminiChat/chatTypes';
import { buildFinancialContext } from './geminiChat/financialContext';

export type {
  ChatAction,
  ChatFinancialData,
  ChatMessage,
  FinancialContextOptions,
  TokenUsage,
};

export {
  buildFinancialContext,
  parseActionFromFunctionCall,
  parseActionFromInteractionPayload,
  parseActionFromResponse,
};

export function isGeminiConfigured(): boolean {
  return isAiEnabled();
}

const RETRY_DELAYS = [10_000, 30_000, 60_000];
const OVERLOAD_DELAYS = [2_000, 4_000, 8_000];

function getRetryPlan(error: unknown, attempt: number): { waitMs: number; label: string } | null {
  if (attempt >= RETRY_DELAYS.length) return null;
  const errMsg = error instanceof Error ? error.message : String(error);
  const is429 = errMsg.includes('429') || errMsg.includes('quota') || errMsg.includes('RATE_LIMIT');
  const isOverloaded = /\b50[0-9]\b/.test(errMsg)
    || /unavailable|overloaded|high demand/i.test(errMsg);
  if (!is429 && !isOverloaded) return null;

  const retryMatch = errMsg.match(/retryDelay[":]+(\d+)/);
  const suggestedDelay = retryMatch ? parseInt(retryMatch[1], 10) * 1000 : RETRY_DELAYS[attempt];
  const overloadOnly = isOverloaded && !is429;
  const waitMs = overloadOnly
    ? OVERLOAD_DELAYS[Math.min(attempt, OVERLOAD_DELAYS.length - 1)]
    : Math.max(suggestedDelay, RETRY_DELAYS[attempt]);

  return {
    waitMs,
    label: overloadOnly ? 'sobrecargado (503)' : 'rate limit (429)',
  };
}

/**
 * Envía un mensaje al chatbot con contexto financiero vía models.generateContent.
 */
export async function sendChatMessage(
  message: string,
  history: ChatMessage[],
  financialData: ChatFinancialData
): Promise<{ text: string; action?: ChatAction; tokenUsage?: TokenUsage }> {
  const client = await getGeminiClient();
  const request = buildChatRequest(message, history, financialData);

  for (let attempt = 0; attempt <= RETRY_DELAYS.length; attempt++) {
    try {
      const response = await client.models.generateContent(request);
      const call = response.functionCalls?.[0];
      const action = call ? parseActionFromFunctionCall(call) : undefined;
      const text = (response.text ?? '').trim()
        || (action ? 'Perfecto. Revisa y confirma la accion propuesta.' : '');
      const tokenUsage = extractGenerateContentTokenUsage(response);

      return { text: text || 'No pude generar una respuesta. Intenta de nuevo.', action, tokenUsage };
    } catch (error: unknown) {
      const plan = getRetryPlan(error, attempt);
      if (!plan) throw error;
      logger.warn(
        `Gemini ${plan.label}. Esperando ${Math.round(plan.waitMs / 1000)}s...`,
        { attempt: attempt + 1, maxRetries: RETRY_DELAYS.length },
      );
      await new Promise(resolve => setTimeout(resolve, plan.waitMs));
    }
  }

  throw new Error('No se pudo obtener respuesta después de varios intentos');
}

async function consumeGeminiStream(
  stream: AsyncIterable<GenerateContentResponse>,
  onTextDelta: (fullText: string) => void,
) {
  let fullText = '';
  let firstCall: FunctionCall | undefined;
  let lastUsage: GenerateContentResponse['usageMetadata'] | undefined;

  for await (const chunk of stream) {
    const chunkText = chunk.text ?? '';
    if (chunkText) {
      fullText += chunkText;
      onTextDelta(fullText);
    }
    if (!firstCall && chunk.functionCalls?.[0]) firstCall = chunk.functionCalls[0];
    if (chunk.usageMetadata) lastUsage = chunk.usageMetadata;
  }

  return { fullText, firstCall, lastUsage };
}

function isStreamFallbackEligibleError(error: unknown): boolean {
  if (error instanceof DOMException && error.name === 'AbortError') return false;
  const message = error instanceof Error ? error.message : String(error);
  return !/\b(401|403|429)\b|API_KEY_INVALID|PERMISSION_DENIED|RATE_LIMIT|quota|configurada|api key/i.test(message);
}

/**
 * Variante en streaming de sendChatMessage usando models.generateContentStream
 * con fallback acotado a sendChatMessage cuando falla antes de emitir deltas.
 */
export async function sendChatMessageStream(
  message: string,
  history: ChatMessage[],
  financialData: ChatFinancialData,
  onTextDelta: (fullText: string) => void,
): Promise<{ text: string; action?: ChatAction; tokenUsage?: TokenUsage }> {
  let hasEmittedDelta = false;
  const trackedDelta = (fullText: string) => {
    if (fullText) hasEmittedDelta = true;
    onTextDelta(fullText);
  };

  try {
    const client = await getGeminiClient();
    const request = buildChatRequest(message, history, financialData);
    const stream = await client.models.generateContentStream(request);
    const { fullText, firstCall, lastUsage } = await consumeGeminiStream(stream, trackedDelta);

    const action = firstCall ? parseActionFromFunctionCall(firstCall) : undefined;
    const trimmed = fullText.trim();
    if (!trimmed && !firstCall) {
      return sendChatMessage(message, history, financialData);
    }

    const text = trimmed || (action ? 'Perfecto. Revisa y confirma la accion propuesta.' : '');
    const tokenUsage = lastUsage
      ? extractGenerateContentTokenUsage({ usageMetadata: lastUsage } as GenerateContentResponse)
      : undefined;

    return { text: text || 'No pude generar una respuesta. Intenta de nuevo.', action, tokenUsage };
  } catch (error) {
    if (hasEmittedDelta || !isStreamFallbackEligibleError(error)) {
      throw error;
    }
    logger.warn('[gemini] streaming falló, usando generateContent (fallback)', {
      error: error instanceof Error ? error.message : String(error),
    });
    return sendChatMessage(message, history, financialData);
  }
}
