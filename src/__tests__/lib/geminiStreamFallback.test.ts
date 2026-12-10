import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sendChatMessageStream } from '../../lib/gemini';
import type { ChatFinancialData } from '../../lib/gemini';

const generateContentStreamMock = vi.fn();
const generateContentMock = vi.fn();

vi.mock('../../lib/geminiClient', () => ({
  getGeminiClient: async () => ({
    models: {
      generateContentStream: generateContentStreamMock,
      generateContent: generateContentMock,
    },
  }),
  isGeminiKeyConfigured: () => true,
  isAiEnabled: () => true,
  getGeminiApiKey: () => 'AIzaSyTESTKEY1234567890123456789012345',
  setGeminiApiKey: vi.fn(),
  getGeminiModel: () => 'gemini-2.5-flash',
  setGeminiModel: vi.fn(),
}));

const financialData: ChatFinancialData = {
  transactions: [],
  accounts: [],
  categories: { expense: ['Otros'], income: ['Salario'] },
};

describe('B2 — sendChatMessageStream acota el fallback no-streaming', () => {
  beforeEach(() => {
    generateContentStreamMock.mockReset();
    generateContentMock.mockReset();
  });

  it('NO hace fallback a generateContent ante errores de autenticación 401/403 o cuota 429', async () => {
    for (const errMsg of ['401 API_KEY_INVALID', '403 PERMISSION_DENIED', '429 RATE_LIMIT']) {
      generateContentStreamMock.mockRejectedValueOnce(new Error(errMsg));

      await expect(
        sendChatMessageStream('hola', [], financialData, vi.fn()),
      ).rejects.toThrow(errMsg);

      expect(generateContentMock).not.toHaveBeenCalled();
    }
  });

  it('NO hace fallback si el stream ya emitió deltas parciales antes de fallar', async () => {
    async function* partialThenThrow() {
      yield { text: 'Hola parcial' };
      throw new Error('stream interrupted');
    }
    generateContentStreamMock.mockResolvedValueOnce(partialThenThrow());
    const onDelta = vi.fn();

    await expect(
      sendChatMessageStream('hola', [], financialData, onDelta),
    ).rejects.toThrow('stream interrupted');

    expect(onDelta).toHaveBeenCalledWith('Hola parcial');
    expect(generateContentMock).not.toHaveBeenCalled();
  });
});
