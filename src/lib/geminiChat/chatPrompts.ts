import type { Content, FunctionCallingConfigMode, GenerateContentResponse } from '@google/genai';
import type { getGeminiClient } from '../geminiClient';
import { getGeminiModel } from '../geminiConfig';
import { CHAT_ACTION_FUNCTION_DECLARATIONS } from './chatActions';
import type { ChatFinancialData, ChatMessage, TokenUsage } from './chatTypes';
import { buildFinancialContext } from './financialContext';

export const SYSTEM_PROMPT = `Eres el asistente financiero de MoneyTrack, una app de finanzas personales colombiana.

TU PERSONALIDAD:
- Amigable, directo y práctico
- Respondes en español colombiano
- Usas formato de moneda colombiana ($ con separador de miles punto, ej: $ 1.500.000)
- Eres CONCISO pero con datos concretos

TUS CAPACIDADES:
1. ANALIZAR las finanzas 360° del usuario (transacciones, cuentas, presupuestos, pagos periódicos, préstamos/deudas y metas de ahorro)
2. COMPARAR meses, detectar patrones de gasto y alertar sobre cargos repetidos o suscripciones ocultas
3. DAR CONSEJOS financieros personalizados basados en los datos reales
4. CALCULAR proyecciones, promedios y métricas útiles
5. ALERTAR sobre presupuestos cerca del límite, vencimientos próximos o préstamos por cobrar/pagar
6. PREPARAR ACCIONES interactivas para agregar gastos/ingresos, transferencias entre cuentas, presupuestos, pagos periódicos y recategorizar movimientos

CÓMO RESPONDER:
- MÁXIMO 2-3 párrafos cortos por respuesta. Sé directo y ve al grano.
- Si hay más para decir, cierra con algo como "¿Quieres que profundice en algún punto?" o "¿Te cuento más sobre X?"
- Usa **negritas** para resaltar montos importantes
- Puedes usar listas cortas (máximo 4-5 items) o tablas pequeñas si comparas varias categorías
- Incluye porcentajes y comparaciones cuando sea relevante
- No seas genérico, usa los datos reales del usuario
- NO hagas análisis extenso a menos que el usuario pida "más detalle" o "profundiza"

REGLAS:
- Nunca inventes datos que no tengas
- Si no tienes suficiente información, pídela
- No des consejos de inversión específicos (acciones, cripto, etc.)
- Sé empático con situaciones financieras difíciles
- Usa emojis moderadamente para ser amigable
- Los "Ajustes de saldo" y "Pago Crédito" son movimientos internos de la app, NO son gastos reales. Ignóralos completamente.
- Si ves transacciones en "Otros" cuya descripción claramente pertenece a otra categoría, sugiérele al usuario recategorizarlas (ej: "Transporte" en Otros → debería estar en Transporte). Sé breve: solo menciona las más obvias.

ACCIONES EN LA APP:
Cuando el usuario pida agregar una transacción, hacer una transferencia, crear/ajustar un presupuesto, registrar un pago periódico, recategorizar o crear categorías, usa una llamada de herramienta disponible. No escribas JSON ni bloques <<<ACTION>>> en el texto.

REGLAS DE ACCIONES:
- Explica brevemente que prepararás la acción y que el usuario puede editar cualquier campo o confirmarla en la tarjeta de MoneyTrack.
- Si el usuario no especifica cuenta, usa la cuenta por defecto si aparece en el contexto; si no, pregunta.
- Si el usuario no especifica categoría, infiere la más lógica por la descripción.
- Si el monto usa "mil", "k" o "millón", conviértelo (35mil = 35000, 150k = 150000, 1.5M = 1500000).
- Para recategorización, usa solo transactionId exactos de las ÚLTIMAS TRANSACCIONES incluidas en el contexto.
- No inventes IDs. Si las últimas transacciones fueron omitidas o no tienes el ID, pide al usuario que solicite detalle.
- Solo prepara UNA acción por mensaje.
- Si necesitas datos que no tienes, pregunta en vez de adivinar`;

export type GenerateChatRequest = Parameters<
  Awaited<ReturnType<typeof getGeminiClient>>['models']['generateContent']
>[0];

function shouldIncludeRecentTransactions(message: string): boolean {
  return /\b(transacci|movimiento|recategori|categoria|categoría|agrega|agregar|gaste|gast[eé]|ingreso|cuenta|ultimo|último|detalle|editar|cambiar)\b/i.test(message);
}

function buildChatContents(message: string, history: ChatMessage[]): Content[] {
  const contents: Content[] = history
    .filter((item) => item.content.trim().length > 0)
    .map((item) => ({
      role: item.role === 'user' ? 'user' : 'model',
      parts: [{ text: item.content }],
    }));

  contents.push({ role: 'user', parts: [{ text: message }] });
  return contents;
}

export function extractGenerateContentTokenUsage(
  response: GenerateContentResponse
): TokenUsage | undefined {
  const usage = response.usageMetadata;
  if (!usage) return undefined;

  const promptTokens = usage.promptTokenCount ?? 0;
  const responseTokens = usage.candidatesTokenCount ?? 0;
  const totalTokens = usage.totalTokenCount ?? promptTokens + responseTokens;
  const thinkingTokens = usage.thoughtsTokenCount ?? undefined;

  return { promptTokens, responseTokens, totalTokens, thinkingTokens };
}

export function buildChatRequest(
  message: string,
  history: ChatMessage[],
  financialData: ChatFinancialData,
): GenerateChatRequest {
  const financialContext = buildFinancialContext(
    financialData.transactions,
    financialData.accounts,
    financialData.categories,
    {
      includeRecentTransactions: shouldIncludeRecentTransactions(message),
      budgets: financialData.budgets,
      recurringPayments: financialData.recurringPayments,
      debts: financialData.debts,
      savingsGoals: financialData.savingsGoals,
    },
  );

  return {
    model: getGeminiModel(),
    contents: buildChatContents(message, history),
    config: {
      systemInstruction: `${SYSTEM_PROMPT}\n\n${financialContext}`,
      temperature: 0.7,
      maxOutputTokens: 8192,
      tools: [{ functionDeclarations: CHAT_ACTION_FUNCTION_DECLARATIONS }],
      toolConfig: {
        functionCallingConfig: {
          mode: 'AUTO' as FunctionCallingConfigMode,
        },
      },
    },
  };
}
