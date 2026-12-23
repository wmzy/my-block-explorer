import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent, within } from '@testing-library/react';
import { MemoryRouter, createRoutes } from '@native-router/react';
import '@testing-library/jest-dom';

import { BalanceChangesCard } from '@/views/Transactions/detail/BalanceChangesCard';
import { StateDiffCard } from '@/views/Transactions/detail/StateDiffCard';
import { createRpcClient } from '@/util/realTimeData';
import { useStorageLayout } from '@/services/contracts';
import { useTokenMetadata } from '@/services/tokenMetadata';
import { useNativeUsdPrice, useTokenUsdPrices } from '@/services/prices';
import { resetStateDiffFor, STATE_DIFF_BUDGET_MS } from '@/util/stateDiffRpc';
import type { DecodedTokenTransfer } from '@/util/tokenTransferDecode';

vi.mock('@/util/realTimeData', () => ({
  createRpcClient: vi.fn(),
}));

vi.mock('@/services/contracts', () => ({
  useStorageLayout: vi.fn(),
}));

vi.mock('@/services/tokenMetadata', () => ({
  useTokenMetadata: vi.fn(),
}));

vi.mock('@/services/prices', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/prices')>();
  return { ...actual, useNativeUsdPrice: vi.fn(), useTokenUsdPrices: vi.fn() };
});

const TX_HASH = `0x${'ab'.repeat(32)}`;
const TX_B = `0x${'cd'.repeat(32)}`;
const SENDER = '0x1111111111111111111111111111111111111111';
const TARGET = '0x2222222222222222222222222222222222222222';
const RECEIVER = '0x3333333333333333333333333333333333333333';
const USDT = '0xdAC17F958D2ee523a2206206994597C13D831ec7';
const NFT = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const SLOT0 = `0x${'0'.repeat(64)}`;
const word = (value: number | bigint): string => `0x${value.toString(16).padStart(64, '0')}`;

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

const transfers: DecodedTokenTransfer[] = [
  { kind: 'erc20', token: USDT, from: TARGET, to: RECEIVER, value: '103870000' },
  { kind: 'erc721', token: NFT, from: SENDER, to: RECEIVER, tokenId: '12345' },
];

const metadataFixture = () =>
  new Map([
    [USDT.toLowerCase(), { symbol: 'USDT', decimals: 6 }],
    [NFT.toLowerCase(), { symbol: 'BAYC', decimals: null }],
  ]);

const pricedNative = () => ({ usd: 2000, fetchedAt: Date.now() });
const pricedTokens = () => new Map([[USDT.toLowerCase(), { usd: 1, fetchedAt: Date.now() }]]);

const methodMissing = (message: string, code = -32601): Error =>
  Object.assign(new Error(message), { code });

const Blank = () => null;
const routes = createRoutes([
  { path: '/chain/:chainId/address/:address', component: () => Promise.resolve(Blank) },
  { path: '/chain/:chainId/contract/:address', component: () => Promise.resolve(Blank) },
  { path: '/chain/:chainId/tx/:txHash', component: () => Promise.resolve(Blank) },
]);

const requestMock = vi.fn<(...args: unknown[]) => Promise<unknown>>();

const renderCard = (txHash: string = TX_HASH) =>
  render(
    <MemoryRouter routes={routes} initialEntries={['/chain/1/tx/0xdeadbeef']}>
      <BalanceChangesCard chainId={1} txHash={txHash} transfers={transfers} />
    </MemoryRouter>,
  );

const expand = () => fireEvent.click(screen.getByTestId('balance-changes-header'));

describe('BalanceChangesCard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetStateDiffFor(1, TX_HASH);
    resetStateDiffFor(1, TX_B);
    vi.mocked(createRpcClient).mockResolvedValue({ request: requestMock } as never);
    vi.mocked(useStorageLayout).mockReturnValue({
      data: undefined,
      loading: false,
      error: null,
    } as never);
    vi.mocked(useTokenMetadata).mockReturnValue(metadataFixture());
    vi.mocked(useNativeUsdPrice).mockReturnValue(pricedNative());
    vi.mocked(useTokenUsdPrices).mockReturnValue(pricedTokens());
  });

  it('fetches lazily on first expand and renders native, token and USD cells', async () => {
    requestMock.mockResolvedValue(prestateFixture());
    renderCard();

    expect(vi.mocked(createRpcClient)).not.toHaveBeenCalled();
    expect(requestMock).not.toHaveBeenCalled();
    expect(screen.getByText('Balance Changes')).toBeInTheDocument();
    expect(screen.queryByTestId('balance-changes-row')).not.toBeInTheDocument();

    expand();

    expect(await screen.findByText('3 addresses · 5 changes')).toBeVisible();
    expect(requestMock).toHaveBeenCalledTimes(1);
    expect(requestMock).toHaveBeenCalledWith({
      method: 'debug_traceTransaction',
      params: [TX_HASH, { tracer: 'prestateTracer', tracerConfig: { diffMode: true } }],
    });

    const rows = screen.getAllByTestId('balance-changes-row');
    expect(rows).toHaveLength(5);

    // Sender: 2 ETH → 1 ETH, plus an ERC-721 out.
    const [senderNative, senderNft, targetToken, receiverToken, receiverNft] = rows;
    expect(within(senderNative).getByRole('link', { name: '0x111111…111111' })).toHaveAttribute(
      'href',
      `/chain/1/address/${SENDER}`,
    );
    expect(within(senderNative).getByText('ETH')).toBeVisible();
    expect(within(senderNative).getByText('−1.0000 ETH')).toHaveAttribute(
      'title',
      '-1000000000000000000 wei',
    );
    expect(within(senderNative).getByText('2.0000 ETH')).toHaveAttribute(
      'title',
      '2000000000000000000 wei',
    );
    expect(within(senderNative).getByText('1.0000 ETH')).toHaveAttribute(
      'title',
      '1000000000000000000 wei',
    );
    expect(within(senderNative).getByText('$2,000.00')).toBeVisible();

    expect(within(senderNft).getByRole('link', { name: 'BAYC #12345' })).toHaveAttribute(
      'href',
      `/chain/1/contract/${NFT}`,
    );
    expect(within(senderNft).getByText('−1')).toBeVisible();
    expect(within(senderNft).getAllByText('—')).toHaveLength(2);
    expect(
      within(senderNft).getByTitle(
        'Token balances before and after are not read; only the change is.',
      ),
    ).toBeVisible();

    // Target only changed storage, so its one row is the ERC-20 it sent.
    expect(within(targetToken).getByRole('link', { name: '0x222222…222222' })).toHaveAttribute(
      'href',
      `/chain/1/address/${TARGET}`,
    );
    expect(within(targetToken).getByRole('link', { name: 'USDT' })).toHaveAttribute(
      'href',
      `/chain/1/contract/${USDT.toLowerCase()}`,
    );
    expect(within(targetToken).getByText('−103.8700 USDT')).toHaveAttribute(
      'title',
      '-103870000 base units',
    );
    expect(within(targetToken).getByText('$103.87')).toBeVisible();
    expect(within(targetToken).getAllByText('—')).toHaveLength(1);

    // Receiver is log-only and keeps transfer order: ERC-20 first, ERC-721 second.
    expect(within(receiverToken).getByRole('link', { name: '0x333333…333333' })).toHaveAttribute(
      'href',
      `/chain/1/address/${RECEIVER}`,
    );
    expect(within(receiverToken).getByText('+103.8700 USDT')).toBeVisible();
    expect(within(receiverToken).getByText('$103.87')).toBeVisible();
    expect(within(receiverNft).getByText('BAYC #12345')).toBeVisible();
    expect(within(receiverNft).getByText('+1')).toBeVisible();

    expect(screen.getByTestId('balance-changes-caveat')).toHaveTextContent(
      'Only balances this transaction touched. Token rows are net changes from Transfer events; token balances before and after are not read.',
    );
    expect(screen.getByText('Address')).toBeVisible();
    expect(screen.getByText('Before → After')).toBeVisible();
  });

  it('keeps three significant digits below the 4-decimal floor instead of "<0.0001"', async () => {
    const BURN = '0x0000000000000000000000000000000000000000';
    requestMock.mockResolvedValue({
      pre: { [SENDER]: { balance: '0x2386f26fc10000', nonce: 5 }, [BURN]: { balance: '0x0' } },
      post: { [SENDER]: { balance: '0x23678af6440ca0', nonce: 6 }, [BURN]: { balance: '0x52e27' } },
    });
    render(
      <MemoryRouter routes={routes} initialEntries={['/chain/1/tx/0xdeadbeef']}>
        <BalanceChangesCard chainId={1} txHash={TX_HASH} transfers={[]} />
      </MemoryRouter>,
    );

    expand();

    const rows = await screen.findAllByTestId('balance-changes-row');
    const [sender, burn] = rows;
    const fee = within(sender).getByText('−0.0000345 ETH');
    const burned = within(burn).getByText('+0.000000000000339 ETH');
    expect(fee).toHaveAttribute('title', '-34529280324448 wei');
    expect(burned).toHaveAttribute('title', '339495 wei');
    expect(within(burn).getByText('0 ETH')).toBeVisible();
    expect(within(burn).getByText('0.000000000000339 ETH')).toHaveAttribute('title', '339495 wei');
    expect(screen.queryByText(/<0\.0001/)).not.toBeInTheDocument();
  });

  it('renders — instead of USD when no price is known', async () => {
    requestMock.mockResolvedValue(prestateFixture());
    vi.mocked(useNativeUsdPrice).mockReturnValue(null);
    vi.mocked(useTokenUsdPrices).mockReturnValue(new Map());
    renderCard();

    expand();

    await screen.findByText('3 addresses · 5 changes');
    const rows = screen.getAllByTestId('balance-changes-row');
    for (const row of rows) {
      const cells = within(row).getAllByRole('cell');
      expect(cells[cells.length - 1]).toHaveTextContent('—');
    }
    expect(screen.queryByText(/\$/)).not.toBeInTheDocument();
  });

  it('keeps raw units and — for a token whose decimals are unknown', async () => {
    requestMock.mockResolvedValue(prestateFixture());
    vi.mocked(useTokenMetadata).mockReturnValue(
      new Map([[USDT.toLowerCase(), { symbol: 'USDT', decimals: null }]]),
    );
    renderCard();

    expand();

    await screen.findByText('3 addresses · 5 changes');
    const rows = screen.getAllByTestId('balance-changes-row');
    expect(within(rows[2]).getByText('−103870000 (raw units)')).toBeVisible();
    expect(within(rows[2]).getAllByRole('cell')[4]).toHaveTextContent('—');
    expect(within(rows[3]).getByText('+103870000 (raw units)')).toBeVisible();
    expect(within(rows[3]).getAllByRole('cell')[3]).toHaveTextContent('—');
    // The priced native row and the ERC-721 rows are unaffected.
    expect(within(rows[0]).getByText('$2,000.00')).toBeVisible();
    expect(within(rows[1]).getAllByRole('cell')[3]).toHaveTextContent('—');
  });

  it('marks the whole card unavailable when tracing is unsupported, without token-only rows', async () => {
    requestMock.mockRejectedValueOnce(
      methodMissing('the method debug_traceTransaction does not exist/is not available'),
    );
    requestMock.mockRejectedValueOnce(
      methodMissing('the method trace_replayTransaction does not exist/is not available'),
    );
    renderCard();

    expand();

    const info = await screen.findByTestId('balance-changes-unsupported');
    expect(info).toHaveTextContent(
      'Balance changes unavailable — this RPC does not support state tracing. Token rows are not shown on their own because native changes cannot be read.',
    );
    expect(screen.queryByTestId('balance-changes-row')).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByTestId('balance-changes-caveat')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });

  it('degrades other failures to an error state whose Retry refetches', async () => {
    requestMock.mockRejectedValueOnce(methodMissing('debug_traceTransaction not available'));
    requestMock.mockRejectedValueOnce(new Error('transaction not found'));
    renderCard();

    expand();
    expect(await screen.findByText('Failed to fetch balance changes from this RPC.')).toBeVisible();

    requestMock.mockResolvedValueOnce(prestateFixture());
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText('3 addresses · 5 changes')).toBeVisible();
    expect(screen.getAllByTestId('balance-changes-row')).toHaveLength(5);
    expect(requestMock).toHaveBeenCalledTimes(3);
  });

  it('reports no changes when the transaction touched no balances', async () => {
    requestMock.mockResolvedValue({
      pre: {
        [TARGET]: { balance: '0x0', nonce: 0, code: '0x6080', storage: { [SLOT0]: word(1) } },
      },
      post: { [TARGET]: { balance: '0x0', storage: { [SLOT0]: word(2) } } },
    });
    render(
      <MemoryRouter routes={routes} initialEntries={['/chain/1/tx/0xdeadbeef']}>
        <BalanceChangesCard chainId={1} txHash={TX_HASH} transfers={[]} />
      </MemoryRouter>,
    );

    expand();

    expect(await screen.findByTestId('balance-changes-empty')).toHaveTextContent(
      'No balance changes reported.',
    );
    expect(screen.getByText('0 addresses · 0 changes')).toBeVisible();
    expect(screen.queryByTestId('balance-changes-caveat')).not.toBeInTheDocument();
  });

  it('settles a hung provider into a retryable timeout once the budget expires', async () => {
    vi.useFakeTimers();
    try {
      requestMock.mockReturnValue(new Promise(() => {}));
      renderCard();

      expand();
      expect(screen.getByText('Fetching balance changes…')).toBeVisible();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(STATE_DIFF_BUDGET_MS);
      });

      expect(
        screen.getByText('This RPC did not return balance changes within 10 seconds.'),
      ).toBeVisible();
      expect(vi.getTimerCount()).toBe(0);

      requestMock.mockResolvedValueOnce(prestateFixture());
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      });

      expect(screen.getByText('3 addresses · 5 changes')).toBeVisible();
    } finally {
      vi.useRealTimers();
    }
  });

  it('resets to idle when the tx hash changes', async () => {
    requestMock.mockResolvedValue(prestateFixture());
    const { rerender } = renderCard();

    expand();
    expect(await screen.findByText('3 addresses · 5 changes')).toBeVisible();
    expect(screen.getByTestId('balance-changes-header')).toHaveAttribute('aria-expanded', 'true');

    rerender(
      <MemoryRouter routes={routes} initialEntries={['/chain/1/tx/0xdeadbeef']}>
        <BalanceChangesCard chainId={1} txHash={TX_B} transfers={transfers} />
      </MemoryRouter>,
    );

    expect(screen.getByTestId('balance-changes-header')).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('balance-changes-row')).not.toBeInTheDocument();

    expand();
    expect(await screen.findByText('3 addresses · 5 changes')).toBeVisible();
    expect(requestMock).toHaveBeenLastCalledWith({
      method: 'debug_traceTransaction',
      params: [TX_B, { tracer: 'prestateTracer', tracerConfig: { diffMode: true } }],
    });
  });

  it('shares one state-diff request with the State Changes card', async () => {
    requestMock.mockResolvedValue(prestateFixture());
    render(
      <MemoryRouter routes={routes} initialEntries={['/chain/1/tx/0xdeadbeef']}>
        <StateDiffCard chainId={1} txHash={TX_HASH} />
        <BalanceChangesCard chainId={1} txHash={TX_HASH} transfers={transfers} />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByTestId('state-diff-header'));
    fireEvent.click(screen.getByTestId('balance-changes-header'));

    expect(await screen.findByText('3 addresses · 5 changes')).toBeVisible();
    expect(
      await screen.findByText(
        '2 accounts · 1 storage slots · debug_traceTransaction · prestateTracer',
      ),
    ).toBeVisible();
    expect(screen.getAllByTestId('balance-changes-row')).toHaveLength(5);
    expect(screen.getAllByTestId('state-diff-account')).toHaveLength(2);

    const traceCalls = requestMock.mock.calls.filter(
      call => (call[0] as { method?: string } | undefined)?.method === 'debug_traceTransaction',
    );
    expect(traceCalls).toHaveLength(1);
    expect(requestMock).toHaveBeenCalledTimes(1);
  });
});
