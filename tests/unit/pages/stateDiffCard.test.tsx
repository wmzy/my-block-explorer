import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent, within } from '@testing-library/react';
import { MemoryRouter, createRoutes } from '@native-router/react';
import '@testing-library/jest-dom';

import { StateDiffCard } from '@/views/Transactions/detail/StateDiffCard';
import { createRpcClient } from '@/util/realTimeData';
import { useStorageLayout } from '@/services/contracts';
import { resetStateDiffFor, STATE_DIFF_BUDGET_MS } from '@/util/stateDiffRpc';

vi.mock('@/util/realTimeData', () => ({
  createRpcClient: vi.fn(),
}));

vi.mock('@/services/contracts', () => ({
  useStorageLayout: vi.fn(),
}));

const TX_HASH = `0x${'ab'.repeat(32)}`;
const SENDER = '0x1111111111111111111111111111111111111111';
const TARGET = '0x2222222222222222222222222222222222222222';

const word = (value: number | bigint): string => `0x${value.toString(16).padStart(64, '0')}`;
const SLOT0 = word(0);
const COMPUTED_SLOT = `0x${'ab'.repeat(32)}`;
const ZERO = word(0);

const prestateFixture = () => ({
  pre: {
    [SENDER]: { balance: '0x1bc16d674ec80000', nonce: 5 },
    [TARGET]: { balance: '0x0', nonce: 0, code: '0x6080', storage: { [SLOT0]: word(1) } },
  },
  post: {
    [SENDER]: { balance: '0xde0b6b3a7640000', nonce: 6 },
    [TARGET]: { balance: '0x0', storage: { [SLOT0]: word(2) } },
  },
});

const replayFixture = () => ({
  trace: [],
  vmTrace: null,
  stateDiff: {
    [TARGET]: {
      balance: { '+': '0x0' },
      nonce: { '+': '0x0' },
      code: { '+': '0x6080' },
      storage: { [SLOT0]: { '+': word(42) } },
    },
  },
});

const counterLayout = {
  found: true,
  layout: {
    storage: [
      { astId: 1, contract: 'Counter', label: 'counter', offset: 0, slot: '0', type: 't_uint256' },
    ],
    types: { t_uint256: { encoding: 'inplace', label: 'uint256', numberOfBytes: '32' } },
  },
};

const methodMissing = (message: string, code = -32601): Error =>
  Object.assign(new Error(message), { code });

const Blank = () => null;
const routes = createRoutes([
  { path: '/chain/:chainId/address/:address', component: () => Promise.resolve(Blank) },
  { path: '/chain/:chainId/tx/:txHash', component: () => Promise.resolve(Blank) },
]);

const requestMock = vi.fn<(...args: unknown[]) => Promise<unknown>>();

const renderCard = (txHash: string = TX_HASH) =>
  render(
    <MemoryRouter routes={routes} initialEntries={['/chain/1/tx/0xdeadbeef']}>
      <StateDiffCard chainId={1} txHash={txHash} />
    </MemoryRouter>,
  );

const expand = () => fireEvent.click(screen.getByTestId('state-diff-header'));

const giveLayout = (layout: typeof counterLayout | undefined) => {
  vi.mocked(useStorageLayout).mockImplementation(((_chainId: number, address: string) =>
    address === TARGET && layout !== undefined
      ? { data: layout, loading: false, error: null }
      : { data: undefined, loading: false, error: null }) as never);
};

describe('StateDiffCard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetStateDiffFor(1, TX_HASH);
    vi.mocked(createRpcClient).mockResolvedValue({ request: requestMock } as never);
    giveLayout(undefined);
  });

  it('fetches lazily on first expand and renders balances, nonces and typed storage rows', async () => {
    requestMock.mockResolvedValue(prestateFixture());
    giveLayout(counterLayout);
    renderCard();

    expect(vi.mocked(createRpcClient)).not.toHaveBeenCalled();
    expect(requestMock).not.toHaveBeenCalled();
    expect(screen.queryByText('State Changes')).toBeInTheDocument();

    expand();

    expect(vi.mocked(createRpcClient)).toHaveBeenCalledWith(1);
    expect(await screen.findByText('2.0000 ETH')).toBeVisible();
    expect(requestMock).toHaveBeenCalledTimes(1);
    expect(requestMock).toHaveBeenCalledWith({
      method: 'debug_traceTransaction',
      params: [TX_HASH, { tracer: 'prestateTracer', tracerConfig: { diffMode: true } }],
    });

    const headerMeta = screen.getByText(
      '2 accounts · 1 storage slots · debug_traceTransaction · prestateTracer',
    );
    expect(headerMeta).toBeVisible();

    const [sender, target] = screen.getAllByTestId('state-diff-account');
    expect(within(sender).getByRole('link', { name: '0x111111…111111' })).toHaveAttribute(
      'href',
      `/chain/1/address/${SENDER}`,
    );
    expect(within(sender).getByText('2.0000 ETH')).toHaveAttribute(
      'title',
      '2000000000000000000 wei',
    );
    expect(within(sender).getByText('1.0000 ETH')).toBeVisible();
    expect(within(sender).getByText('(−1.0000 ETH)')).toBeVisible();
    expect(within(sender).getByText('5 → 6')).toBeVisible();

    expect(within(target).getByRole('link', { name: '0x222222…222222' })).toHaveAttribute(
      'href',
      `/chain/1/address/${TARGET}`,
    );
    const slot = within(target).getByTestId('state-diff-slot');
    expect(within(slot).getByText('slot 0')).toBeVisible();
    expect(within(slot).getByText('counter (uint256)')).toBeVisible();
    expect(within(slot).getByText('1')).toBeVisible();
    expect(within(slot).getByText('2')).toBeVisible();

    expect(screen.getByTestId('state-diff-caveat')).toHaveTextContent(
      'Re-executed by the node from its own state; historical transactions need archive state. Storage rows depend on the node’s tracer — a node with storage capture disabled reports none.',
    );
  });

  it('labels slots without a layout member as computed only when a layout is known', async () => {
    requestMock.mockResolvedValue({
      pre: { [TARGET]: { storage: { [COMPUTED_SLOT]: ZERO } } },
      post: { [TARGET]: { storage: { [COMPUTED_SLOT]: word(7) } } },
    });
    giveLayout(counterLayout);
    renderCard();

    expand();

    const slot = await screen.findByTestId('state-diff-slot');
    expect(within(slot).getByText('computed slot')).toBeVisible();
    expect(within(slot).getByText('slot 0xababab…abab')).toBeVisible();
    expect(within(slot).getByText('0x0')).toBeVisible();
    expect(within(slot).getByText('0x7')).toBeVisible();
  });

  it('shows raw words without a computed-slot label when no layout is available', async () => {
    requestMock.mockResolvedValue({
      pre: { [TARGET]: { storage: { [SLOT0]: ZERO } } },
      post: { [TARGET]: { storage: { [SLOT0]: word(7) } } },
    });
    renderCard();

    expand();

    const slot = await screen.findByTestId('state-diff-slot');
    expect(within(slot).queryByText('computed slot')).not.toBeInTheDocument();
    expect(within(slot).getByText('slot 0')).toBeVisible();
    expect(within(slot).getByText('0x0')).toBeVisible();
    expect(within(slot).getByText('0x7')).toBeVisible();
  });

  it('falls back to trace_replayTransaction when the prestate tracer fails', async () => {
    requestMock.mockRejectedValueOnce(new Error('gateway timeout'));
    requestMock.mockResolvedValueOnce(replayFixture());
    giveLayout(counterLayout);
    renderCard();

    expand();

    expect(await screen.findByText('deployed · 2 bytes')).toBeVisible();
    expect(requestMock).toHaveBeenNthCalledWith(2, {
      method: 'trace_replayTransaction',
      params: [TX_HASH, ['stateDiff']],
    });
    const headerMeta = screen.getByText('1 accounts · 1 storage slots · trace_replayTransaction');
    expect(headerMeta).toBeVisible();
    const [target] = screen.getAllByTestId('state-diff-account');
    expect(within(target).getByText('created')).toBeVisible();
    const slot = within(target).getByTestId('state-diff-slot');
    expect(within(slot).getByText('0')).toBeVisible();
    expect(within(slot).getByText('42')).toBeVisible();
  });

  it('renders the honest not-supported state when neither method is available', async () => {
    requestMock.mockRejectedValueOnce(
      methodMissing('the method debug_traceTransaction does not exist/is not available'),
    );
    requestMock.mockRejectedValueOnce(
      methodMissing('the method trace_replayTransaction does not exist/is not available'),
    );
    renderCard();

    expand();

    const info = await screen.findByTestId('state-diff-unsupported');
    expect(info).toHaveTextContent(
      'State changes not supported by this RPC — the endpoint implements neither debug_traceTransaction (prestateTracer) nor trace_replayTransaction. Everything else on this page is unaffected.',
    );
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });

  it('counts a missing tracer plus a missing replay method as not supported', async () => {
    requestMock.mockRejectedValueOnce(
      Object.assign(new Error('tracer not found'), { code: -32602 }),
    );
    requestMock.mockRejectedValueOnce(methodMissing('method not available'));
    renderCard();

    expand();

    expect(await screen.findByTestId('state-diff-unsupported')).toBeVisible();
  });

  it('keeps a retryable error when the replay method exists but fails', async () => {
    requestMock.mockRejectedValueOnce(methodMissing('debug_traceTransaction not available'));
    requestMock.mockRejectedValueOnce(new Error('transaction not found'));
    renderCard();

    expand();

    expect(await screen.findByText('Failed to fetch state changes from this RPC.')).toBeVisible();
    expect(screen.queryByTestId('state-diff-unsupported')).not.toBeInTheDocument();
  });

  it('degrades other failures to an error state whose Retry refetches', async () => {
    requestMock.mockRejectedValueOnce(new Error('unexpected result'));
    requestMock.mockRejectedValueOnce(new Error('gateway timeout'));
    renderCard();

    expand();
    expect(await screen.findByText('Failed to fetch state changes from this RPC.')).toBeVisible();

    requestMock.mockResolvedValueOnce(prestateFixture());
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText('2.0000 ETH')).toBeVisible();
    expect(requestMock).toHaveBeenCalledTimes(3);
  });

  it('reports an empty diff honestly', async () => {
    requestMock.mockResolvedValueOnce({ pre: {}, post: {} });
    renderCard();

    expand();

    expect(await screen.findByTestId('state-diff-empty')).toHaveTextContent(
      'No state changes reported.',
    );
    expect(screen.queryByTestId('state-diff-caveat')).not.toBeInTheDocument();
  });

  it('settles a hung provider into a retryable timeout once the budget expires', async () => {
    vi.useFakeTimers();
    try {
      requestMock.mockReturnValue(new Promise(() => {}));
      renderCard();

      expand();
      expect(screen.getByText('Fetching state changes…')).toBeVisible();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(STATE_DIFF_BUDGET_MS);
      });

      expect(
        screen.getByText('This RPC did not return state changes within 10 seconds.'),
      ).toBeVisible();
      expect(vi.getTimerCount()).toBe(0);

      requestMock.mockResolvedValueOnce(prestateFixture());
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      });

      expect(screen.getByText('2.0000 ETH')).toBeVisible();
    } finally {
      vi.useRealTimers();
    }
  });

  it('resets to idle when the tx hash changes (the tx route reuses this card)', async () => {
    const TX_B = `0x${'cd'.repeat(32)}`;
    requestMock.mockResolvedValue(prestateFixture());
    const { rerender } = renderCard();

    expand();
    expect(await screen.findByText('2.0000 ETH')).toBeVisible();
    expect(screen.getByTestId('state-diff-header')).toHaveAttribute('aria-expanded', 'true');

    rerender(
      <MemoryRouter routes={routes} initialEntries={['/chain/1/tx/0xdeadbeef']}>
        <StateDiffCard chainId={1} txHash={TX_B} />
      </MemoryRouter>,
    );

    expect(screen.getByTestId('state-diff-header')).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('2.0000 ETH')).not.toBeInTheDocument();

    expand();
    expect(await screen.findByText('2.0000 ETH')).toBeVisible();
    expect(requestMock).toHaveBeenLastCalledWith({
      method: 'debug_traceTransaction',
      params: [TX_B, { tracer: 'prestateTracer', tracerConfig: { diffMode: true } }],
    });
  });
});
