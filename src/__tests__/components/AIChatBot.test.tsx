import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AIChatBot } from '../../components/chat/AIChatBot';
import { parseActionFromResponse, sendChatMessageStream } from '../../lib/gemini';
import type { Account, Categories, Transaction } from '../../types/finance';

const financeDomainMocks = vi.hoisted(() => ({
  addTransaction: vi.fn(),
  updateTransaction: vi.fn(),
  addCategory: vi.fn(),
  transactions: [] as Transaction[],
  balanceTransactions: [] as Transaction[],
  balancesReady: true,
  accounts: [] as Account[],
  categories: { income: [], expense: [] } as Categories,
}));

vi.mock('../../lib/gemini', () => ({
  sendChatMessage: vi.fn(),
  sendChatMessageStream: vi.fn(),
  isGeminiConfigured: () => true,
  parseActionFromResponse: vi.fn(),
}));

vi.mock('../../hooks/useFinanceSelectors', () => ({
  useTransactionDomain: () => ({
    transactions: financeDomainMocks.transactions,
    balanceTransactions: financeDomainMocks.balanceTransactions,
    balancesReady: financeDomainMocks.balancesReady,
    addTransaction: financeDomainMocks.addTransaction,
    updateTransaction: financeDomainMocks.updateTransaction,
  }),
  useAccountDomain: () => ({ accounts: financeDomainMocks.accounts }),
  useCategoryDomain: () => ({
    categories: financeDomainMocks.categories,
    addCategory: financeDomainMocks.addCategory,
  }),
}));

const sendChatMessageMock = vi.mocked(sendChatMessageStream);
const parseActionFromResponseMock = vi.mocked(parseActionFromResponse);

type StreamResult = Awaited<ReturnType<typeof sendChatMessageStream>>;
type DeltaFn = (fullText: string) => void;

/**
 * Hace que el mock de streaming invoque onTextDelta con el texto final (ejerce
 * la ruta incremental del componente) y luego resuelva con el resultado dado.
 */
function resolveStream(result: StreamResult) {
  return async (_t: string, _h: unknown, _d: unknown, onDelta: DeltaFn) => {
    if (result.text) onDelta(result.text);
    return result;
  };
}
const decorativeAssistantClasses =
  /bg-gradient|animate-(?:shimmer|pulse|bounce)|(?:group-hover|hover|active):scale|backdrop-blur|\brotate-|ease-(?:bounce|elastic)/;

function getClassText(root: HTMLElement) {
  return [root, ...Array.from(root.querySelectorAll('*'))]
    .map((element) => element.getAttribute('class') ?? '')
    .join(' ');
}

function sendAssistantMessage(text: string) {
  fireEvent.change(screen.getByRole('textbox', { name: 'Mensaje para el asistente' }), {
    target: { value: text },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Enviar mensaje' }));
}

function mockParsedCategoryAction() {
  sendChatMessageMock.mockImplementation(resolveStream({ text: 'Respuesta con acción' }));
  parseActionFromResponseMock.mockReturnValue({
    text: 'Crear categoría Mascotas',
    action: {
      type: 'add_category',
      data: { categoryType: 'expense', name: 'Mascotas' },
    },
  });
}

function mockParsedTransactionAction() {
  sendChatMessageMock.mockImplementation(resolveStream({ text: 'Respuesta con acción' }));
  parseActionFromResponseMock.mockReturnValue({
    text: 'Registrar almuerzo',
    action: {
      type: 'add_transaction',
      data: {
        txType: 'expense',
        amount: 35_000,
        category: 'Alimentación',
        description: 'Almuerzo',
        accountId: 'savings',
        accountName: 'Ahorros',
        paid: true,
      },
    },
  });
}

const savingsAccount: Account = {
  id: 'savings',
  name: 'Ahorros',
  type: 'savings',
  isDefault: true,
  initialBalance: 100_000,
};

const ledgerTransaction = (
  id: string,
  amount: number,
  date: string,
): Transaction => ({
  id,
  type: 'income',
  amount,
  category: 'Ingresos',
  description: id,
  date: new Date(date),
  paid: true,
  accountId: 'savings',
});

function ControlledChat() {
  const [open, setOpen] = React.useState(true);
  const triggerRef = React.useRef<HTMLButtonElement>(null);

  return (
    <>
      <button ref={triggerRef} type="button">Abrir asistente IA</button>
      <AIChatBot
        isOpen={open}
        onClose={() => setOpen(false)}
        returnFocusRef={triggerRef}
      />
    </>
  );
}

describe('AIChatBot shell control', () => {
  beforeEach(() => {
    window.localStorage.clear();
    sendChatMessageMock.mockReset();
    parseActionFromResponseMock.mockReset();
    financeDomainMocks.addTransaction.mockReset();
    financeDomainMocks.updateTransaction.mockReset();
    financeDomainMocks.addCategory.mockReset();
    financeDomainMocks.transactions = [];
    financeDomainMocks.balanceTransactions = [];
    financeDomainMocks.balancesReady = true;
    financeDomainMocks.accounts = [];
    financeDomainMocks.categories = { income: [], expense: [] };
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: vi.fn(),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps conversation input state while controlled visibility changes', () => {
    const returnFocusRef = React.createRef<HTMLElement>();
    const { rerender } = render(
      <AIChatBot isOpen onClose={vi.fn()} returnFocusRef={returnFocusRef} />,
    );
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'Saldo de este mes' },
    });

    rerender(
      <AIChatBot isOpen={false} onClose={vi.fn()} returnFocusRef={returnFocusRef} />,
    );
    expect(screen.queryByRole('textbox')).toBeNull();

    rerender(
      <AIChatBot isOpen onClose={vi.fn()} returnFocusRef={returnFocusRef} />,
    );
    expect(screen.getByRole('textbox')).toHaveValue('Saldo de este mes');
  });

  it('opens a named non-modal dialog and focuses its composer', async () => {
    render(<ControlledChat />);
    const dialog = screen.getByRole('dialog', { name: 'Asistente MoneyTrack' });
    expect(dialog).toHaveAttribute('aria-modal', 'false');
    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: 'Mensaje para el asistente' }))
        .toHaveFocus();
    });
  });

  it.each(['button', 'Escape'])(
    'closes through %s and restores the persistent trigger',
    async (method) => {
      render(<ControlledChat />);

      if (method === 'button') {
        fireEvent.click(screen.getByRole('button', { name: 'Cerrar chat' }));
      } else {
        fireEvent.keyDown(
          screen.getByRole('textbox', { name: 'Mensaje para el asistente' }),
          { key: 'Escape' },
        );
      }

      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name: 'Asistente MoneyTrack' }))
          .toBeNull();
      });
      expect(screen.getByRole('button', { name: 'Abrir asistente IA' }))
        .toHaveFocus();
    },
  );

  it('keeps title and composer fixed around one bounded message scroller', () => {
    render(<ControlledChat />);
    const dialog = screen.getByRole('dialog', { name: 'Asistente MoneyTrack' });

    expect(dialog).toHaveClass(
      'absolute',
      'inset-x-3',
      'top-3',
      'bottom-[calc(var(--shell-nav-h,72px)+env(safe-area-inset-bottom))]',
      'sm:left-auto',
      'sm:right-4',
      'sm:bottom-4',
      'sm:w-[420px]',
    );
    expect(dialog.querySelector('[data-assistant-titlebar]')).toHaveClass('shrink-0');
    expect(dialog.querySelector('[data-assistant-messages]'))
      .toHaveClass('flex-1', 'min-h-0', 'overflow-y-auto');
    expect(dialog.querySelector('[data-assistant-composer]')).toHaveClass('shrink-0');
  });

  it('uses semantic surfaces without decorative assistant gradients or motion', () => {
    const { container } = render(<ControlledChat />);
    const assistant = container.querySelector('[role="dialog"]')!;
    const classText = getClassText(assistant as HTMLElement);

    expect(classText).not.toMatch(decorativeAssistantClasses);
    expect(classText).not.toContain('animate-spin');
    expect(assistant).toHaveClass(
      'bg-card',
      'text-card-foreground',
      'border-border',
      'duration-200',
    );
  });

  it('keeps expanded token details free of decorative motion', async () => {
    sendChatMessageMock.mockImplementation(resolveStream({
      text: 'Respuesta con tokens',
      tokenUsage: {
        promptTokens: 120,
        responseTokens: 40,
        thinkingTokens: 10,
        totalTokens: 170,
      },
    }));
    parseActionFromResponseMock.mockReturnValue({ text: 'Resumen listo' });
    render(<ControlledChat />);

    sendAssistantMessage('Muéstrame el resumen');
    await screen.findByText('Resumen listo');
    fireEvent.click(screen.getByRole('button', { name: 'Ver uso de tokens' }));
    expect(await screen.findByText('Entrada')).toBeInTheDocument();
    expect(screen.getByText('170 tokens usados')).toBeInTheDocument();

    const classText = getClassText(screen.getByRole('dialog'));
    expect(classText).not.toMatch(decorativeAssistantClasses);
    expect(classText).not.toContain('animate-spin');
  });

  it('accumulates measured token usage across the current chat', async () => {
    sendChatMessageMock
      .mockImplementationOnce(resolveStream({
        text: 'Primera respuesta',
        tokenUsage: { promptTokens: 80, responseTokens: 20, totalTokens: 100 },
      }))
      .mockImplementationOnce(resolveStream({
        text: 'Segunda respuesta',
        tokenUsage: { promptTokens: 45, responseTokens: 15, totalTokens: 60 },
      }));
    parseActionFromResponseMock
      .mockReturnValueOnce({ text: 'Primera respuesta' })
      .mockReturnValueOnce({ text: 'Segunda respuesta' });
    render(<ControlledChat />);

    sendAssistantMessage('Primera consulta');
    await screen.findByText('Primera respuesta');
    sendAssistantMessage('Segunda consulta');
    await screen.findByText('Segunda respuesta');

    expect(screen.getByText('160 tokens usados')).toBeInTheDocument();
  });

  it('keeps parsed action confirmation free of decorative motion', async () => {
    mockParsedCategoryAction();
    render(<ControlledChat />);

    sendAssistantMessage('Crea una categoría para mascotas');
    expect(await screen.findByRole('button', { name: 'Confirmar' }))
      .toHaveClass('bg-primary-solid', 'text-primary-foreground');

    const classText = getClassText(screen.getByRole('dialog'));
    expect(classText).not.toMatch(decorativeAssistantClasses);
    expect(classText).not.toContain('animate-spin');
  });

  it('executes a parsed write only after explicit confirmation', async () => {
    mockParsedCategoryAction();
    render(<ControlledChat />);

    sendAssistantMessage('Crea una categoría para mascotas');
    const confirm = await screen.findByRole('button', { name: 'Confirmar' });
    expect(financeDomainMocks.addCategory).not.toHaveBeenCalled();

    fireEvent.click(confirm);

    await waitFor(() => {
      expect(financeDomainMocks.addCategory).toHaveBeenCalledWith('expense', 'Mascotas');
    });
    expect(financeDomainMocks.addCategory).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('Acción ejecutada ✓')).toBeInTheDocument();
  });

  it('translates a network failure and retries the exact request without duplicating it', async () => {
    sendChatMessageMock
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockImplementationOnce(resolveStream({
        text: 'Respuesta recuperada',
        tokenUsage: { promptTokens: 30, responseTokens: 10, totalTokens: 40 },
      }));
    parseActionFromResponseMock.mockReturnValue({ text: 'Conexión recuperada' });
    render(<ControlledChat />);

    sendAssistantMessage('¿Cómo voy este mes?');

    expect(await screen.findByText('No se pudo conectar con Gemini')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('Conexión recuperada')).toBeInTheDocument();
    expect(sendChatMessageMock).toHaveBeenCalledTimes(2);
    // Mismos argumentos de petición en el reintento (texto, historial, datos);
    // el 4º argumento es el callback onTextDelta, un closure distinto por llamada.
    expect(sendChatMessageMock.mock.calls[1].slice(0, 3))
      .toEqual(sendChatMessageMock.mock.calls[0].slice(0, 3));
    expect(screen.getAllByText('¿Cómo voy este mes?')).toHaveLength(1);
    expect(screen.queryByText('No se pudo conectar con Gemini')).toBeNull();
  });

  it('uses the complete balance history and refuses an unresolved financial context', async () => {
    const paginated = ledgerTransaction('recent', 10_000, '2026-08-24');
    const historical = ledgerTransaction('historical', 90_000, '2025-01-01');
    financeDomainMocks.transactions = [paginated];
    financeDomainMocks.balanceTransactions = [paginated, historical];
    sendChatMessageMock.mockImplementation(resolveStream({ text: 'Contexto completo' }));
    parseActionFromResponseMock.mockReturnValue({ text: 'Contexto completo' });
    const { unmount } = render(<ControlledChat />);

    sendAssistantMessage('¿Cuál es mi saldo?');
    await screen.findByText('Contexto completo');
    expect(sendChatMessageMock).toHaveBeenCalledWith(
      '¿Cuál es mi saldo?',
      expect.any(Array),
      expect.objectContaining({ transactions: [paginated, historical] }),
      expect.any(Function),
    );

    unmount();
    sendChatMessageMock.mockClear();
    financeDomainMocks.balancesReady = false;
    render(<ControlledChat />);
    sendAssistantMessage('¿Cuál es mi saldo?');

    expect(await screen.findByText(/historial financiero completo/i)).toBeInTheDocument();
    expect(sendChatMessageMock).not.toHaveBeenCalled();
  });

  it('passes one stable AI operation ID and ignores a double confirmation while pending', async () => {
    financeDomainMocks.accounts = [savingsAccount];
    financeDomainMocks.categories = { income: [], expense: ['Alimentación'] };
    mockParsedTransactionAction();
    let resolveWrite!: () => void;
    const pendingWrite = new Promise<void>((resolve) => { resolveWrite = resolve; });
    financeDomainMocks.addTransaction.mockReturnValue(pendingWrite);
    render(<ControlledChat />);

    sendAssistantMessage('Gasté 35 mil en almuerzo');
    const confirm = await screen.findByRole('button', { name: 'Confirmar' });
    act(() => {
      confirm.click();
      confirm.click();
    });

    expect(financeDomainMocks.addTransaction).toHaveBeenCalledTimes(1);
    expect(financeDomainMocks.addTransaction).toHaveBeenCalledWith(
      expect.objectContaining({
        operationId: expect.stringMatching(/^ledger-mutation:ai:/),
        mutationSource: 'ai',
      }),
    );

    await act(async () => {
      resolveWrite();
      await pendingWrite;
    });
    expect(await screen.findByText('Acción ejecutada ✓')).toBeInTheDocument();
  });

  it('does not create a missing category when the financial commit fails', async () => {
    financeDomainMocks.accounts = [savingsAccount];
    mockParsedTransactionAction();
    financeDomainMocks.addTransaction.mockRejectedValue(new Error('commit rechazado'));
    render(<ControlledChat />);

    sendAssistantMessage('Gasté 35 mil en almuerzo');
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar' }));

    expect(await screen.findByText(/commit rechazado/i)).toBeInTheDocument();
    expect(financeDomainMocks.addCategory).not.toHaveBeenCalled();
  });

  it('reports a committed transaction truthfully and retries it with the same operation ID after category failure', async () => {
    financeDomainMocks.accounts = [savingsAccount];
    mockParsedTransactionAction();
    financeDomainMocks.addTransaction.mockResolvedValue(undefined);
    financeDomainMocks.addCategory
      .mockRejectedValueOnce(new Error('categoría rechazada'))
      .mockResolvedValueOnce(undefined);
    render(<ControlledChat />);

    sendAssistantMessage('Gasté 35 mil en almuerzo');
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar' }));

    expect(await screen.findByText(/movimiento financiero sí quedó registrado/i))
      .toBeInTheDocument();
    expect(financeDomainMocks.addTransaction).toHaveBeenCalledTimes(1);
    expect(financeDomainMocks.addCategory).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    expect(await screen.findByText('Acción ejecutada ✓')).toBeInTheDocument();
    expect(financeDomainMocks.addTransaction).toHaveBeenCalledTimes(2);
    expect(financeDomainMocks.addCategory).toHaveBeenCalledTimes(2);
    expect(financeDomainMocks.addTransaction.mock.calls[0][0].operationId)
      .toBe(financeDomainMocks.addTransaction.mock.calls[1][0].operationId);
  });

  it('does not claim that nothing changed when category retry is cancelled after commit', async () => {
    financeDomainMocks.accounts = [savingsAccount];
    mockParsedTransactionAction();
    financeDomainMocks.addTransaction.mockResolvedValue(undefined);
    financeDomainMocks.addCategory.mockRejectedValue(new Error('categoría rechazada'));
    render(<ControlledChat />);

    sendAssistantMessage('Gasté 35 mil en almuerzo');
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar' }));
    await screen.findByText(/movimiento financiero sí quedó registrado/i);
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));

    expect(await screen.findByText(/movimiento financiero permanece registrado/i))
      .toBeInTheDocument();
    expect(screen.queryByText(/no se realizó ningún cambio/i)).toBeNull();
  });

  it('rejects a parsed write without mutating financial domains', async () => {
    mockParsedCategoryAction();
    render(<ControlledChat />);

    sendAssistantMessage('Crea una categoría para mascotas');
    fireEvent.click(await screen.findByRole('button', { name: 'Cancelar' }));

    expect(await screen.findByText(/no se realizó ningún cambio/i)).toBeInTheDocument();
    expect(financeDomainMocks.addCategory).not.toHaveBeenCalled();
    expect(financeDomainMocks.addTransaction).not.toHaveBeenCalled();
    expect(financeDomainMocks.updateTransaction).not.toHaveBeenCalled();
  });

  it('uses animate-spin only while a real assistant request is loading', async () => {
    let resolveRequest!: (value: { text: string }) => void;
    const pendingRequest = new Promise<{ text: string }>((resolve) => {
      resolveRequest = resolve;
    });
    sendChatMessageMock.mockReturnValue(pendingRequest);
    parseActionFromResponseMock.mockReturnValue({ text: 'Carga terminada' });
    render(<ControlledChat />);

    sendAssistantMessage('Analiza mis gastos');
    await screen.findByText('Pensando...');

    const dialog = screen.getByRole('dialog');
    const classText = getClassText(dialog);
    const spinners = dialog.querySelectorAll('.animate-spin');
    expect(classText).not.toMatch(decorativeAssistantClasses);
    expect(spinners).toHaveLength(1);
    expect(spinners[0].parentElement).toHaveTextContent('Pensando...');

    await act(async () => {
      resolveRequest({ text: 'Respuesta final' });
      await pendingRequest;
    });
    await screen.findByText('Carga terminada');
  });

  it('streams partial text into the dialog before resolution without an extra spinner', async () => {
    let resolveRequest!: (value: { text: string }) => void;
    const pending = new Promise<{ text: string }>((resolve) => { resolveRequest = resolve; });
    let emitDelta!: DeltaFn;
    sendChatMessageMock.mockImplementation((_t, _h, _d, onDelta: DeltaFn) => {
      emitDelta = onDelta;
      return pending;
    });
    parseActionFromResponseMock.mockReturnValue({ text: 'Respuesta completa streameada' });
    render(<ControlledChat />);

    sendAssistantMessage('Analiza mis gastos');
    await screen.findByText('Pensando...');

    // Llega el primer token: el texto parcial aparece y el loader desaparece.
    act(() => emitDelta('Parcial en vivo'));
    expect(await screen.findByText('Parcial en vivo')).toBeInTheDocument();
    const dialog = screen.getByRole('dialog');
    expect(dialog.querySelectorAll('.animate-spin')).toHaveLength(0);
    expect(screen.queryByText('Pensando...')).toBeNull();

    await act(async () => {
      resolveRequest({ text: 'Respuesta completa streameada' });
      await pending;
    });
    expect(await screen.findByText('Respuesta completa streameada')).toBeInTheDocument();
  });

  it('reinforces the wait message to "Razonando…" after the reasoning threshold', async () => {
    vi.useFakeTimers();
    try {
      const pending = new Promise<{ text: string }>(() => {});
      sendChatMessageMock.mockReturnValue(pending);
      parseActionFromResponseMock.mockReturnValue({ text: 'nunca' });
      render(<ControlledChat />);

      fireEvent.change(screen.getByRole('textbox', { name: 'Mensaje para el asistente' }), {
        target: { value: 'Pregunta compleja' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Enviar mensaje' }));

      // Antes del umbral se ve "Pensando...".
      expect(screen.getByText('Pensando...')).toBeInTheDocument();

      act(() => { vi.advanceTimersByTime(8000); });

      expect(screen.getByText('Razonando…')).toBeInTheDocument();
      expect(screen.getByText('Esto puede tardar un poco')).toBeInTheDocument();

      const classText = getClassText(screen.getByRole('dialog'));
      expect(classText).not.toMatch(decorativeAssistantClasses);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the rendered error state free of decorative motion', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    sendChatMessageMock.mockRejectedValue(new Error('fallo visual controlado'));
    render(<ControlledChat />);

    sendAssistantMessage('Provoca un error controlado');
    await screen.findByText('Error: fallo visual controlado');

    const classText = getClassText(screen.getByRole('dialog'));
    expect(classText).not.toMatch(decorativeAssistantClasses);
    expect(classText).not.toContain('animate-spin');
  });

  it('allows inline editing of a proposed transaction action before confirming', async () => {
    const secondAccount: Account = {
      id: 'nequi',
      name: 'Nequi',
      type: 'savings',
      isDefault: false,
      initialBalance: 50_000,
    };
    financeDomainMocks.accounts = [savingsAccount, secondAccount];
    financeDomainMocks.categories = { income: [], expense: ['Alimentación', 'Transporte'] };
    mockParsedTransactionAction();
    financeDomainMocks.addTransaction.mockResolvedValue(undefined);
    render(<ControlledChat />);

    sendAssistantMessage('Gasté 35 mil en almuerzo');
    const editBtn = await screen.findByRole('button', { name: 'Editar' });
    fireEvent.click(editBtn);

    fireEvent.change(screen.getByLabelText('Editar monto de la acción'), { target: { value: '48000' } });
    fireEvent.change(screen.getByLabelText('Editar categoría de la acción'), { target: { value: 'Transporte' } });
    fireEvent.change(screen.getByLabelText('Editar cuenta de la acción'), { target: { value: 'nequi' } });

    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));

    await waitFor(() => {
      expect(financeDomainMocks.addTransaction).toHaveBeenCalledWith(
        expect.objectContaining({
          amount: 48_000,
          category: 'Transporte',
          accountId: 'nequi',
        }),
      );
    });
  });

  it('executes a proposed transfer action between two accounts', async () => {
    const secondAccount: Account = {
      id: 'nequi',
      name: 'Nequi',
      type: 'savings',
      isDefault: false,
      initialBalance: 50_000,
    };
    financeDomainMocks.accounts = [savingsAccount, secondAccount];
    sendChatMessageMock.mockImplementation(resolveStream({ text: 'Propuesta de transferencia' }));
    parseActionFromResponseMock.mockReturnValue({
      text: 'Te propongo transferir a Nequi',
      action: {
        type: 'add_transfer',
        data: {
          fromAccountId: 'savings',
          fromAccountName: 'Ahorros',
          toAccountId: 'nequi',
          toAccountName: 'Nequi',
          amount: 80_000,
          description: 'Recarga Nequi',
        },
      },
    });
    financeDomainMocks.addTransaction.mockResolvedValue(undefined);
    render(<ControlledChat />);

    sendAssistantMessage('Pasa 80 mil a Nequi');
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar' }));

    await waitFor(() => {
      expect(financeDomainMocks.addTransaction).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'transfer',
          amount: 80_000,
          accountId: 'savings',
          toAccountId: 'nequi',
        }),
      );
    });
  });

  it('persists conversation history in localStorage and clears it on reset', async () => {
    sendChatMessageMock.mockImplementation(resolveStream({ text: 'Respuesta persistida' }));
    parseActionFromResponseMock.mockReturnValue({ text: 'Respuesta persistida' });
    const { unmount } = render(<ControlledChat />);

    sendAssistantMessage('Guarda esta charla');
    await screen.findByText('Respuesta persistida');
    unmount();

    render(<ControlledChat />);
    expect(screen.getByText('Guarda esta charla')).toBeInTheDocument();
    expect(screen.getByText('Respuesta persistida')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Limpiar conversación' }));
    expect(screen.queryByText('Guarda esta charla')).toBeNull();
  });

  it('H4: aisla el historial del chat por userId y limpia la memoria al cambiar de usuario', async () => {
    sendChatMessageMock.mockImplementation(resolveStream({ text: 'Respuesta secreta de A' }));
    parseActionFromResponseMock.mockReturnValue({ text: 'Respuesta secreta de A' });
    const returnFocusRef = React.createRef<HTMLButtonElement>();

    const { rerender } = render(
      <AIChatBot isOpen userId="user-a" onClose={vi.fn()} returnFocusRef={returnFocusRef} />,
    );

    sendAssistantMessage('Saldo secreto usuario A');
    await screen.findByText('Respuesta secreta de A');

    rerender(
      <AIChatBot isOpen userId="user-b" onClose={vi.fn()} returnFocusRef={returnFocusRef} />,
    );

    expect(screen.queryByText('Saldo secreto usuario A')).toBeNull();
    expect(screen.queryByText('Respuesta secreta de A')).toBeNull();
  });

  it('B2: ignora deltas y resolución tardía de un stream en vuelo después de Limpiar conversación', async () => {
    let emitDelta!: (txt: string) => void;
    let resolvePending!: (res: StreamResult) => void;
    sendChatMessageMock.mockImplementationOnce(
      (_t, _h, _d, onDelta) => new Promise<StreamResult>(resolve => {
        emitDelta = onDelta;
        resolvePending = resolve;
      }),
    );
    parseActionFromResponseMock.mockReturnValue({ text: 'Respuesta tardía' });

    render(<ControlledChat />);
    sendAssistantMessage('Consulta en vuelo');

    // El usuario limpia el chat antes de que llegue ningún delta
    fireEvent.click(screen.getByRole('button', { name: 'Limpiar conversación' }));

    await act(async () => {
      emitDelta('Delta tardío');
      resolvePending({ text: 'Respuesta tardía' });
      await Promise.resolve();
    });

    expect(screen.queryByText('Delta tardío')).toBeNull();
    expect(screen.queryByText('Respuesta tardía')).toBeNull();
  });
});
