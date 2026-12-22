import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import './helpers/topNavigationMock';
import './helpers/copyableHashMock';
import './helpers/home/unsupportedChainStateMock';
import { mockUsePendingTransactions } from './helpers/home/txpoolMock';
import { renderAt } from './helpers/testBed';
import PendingPage from '@/views/Transactions/Pending';
import { formatPoolValue, gasPriceCellLabel } from '@/views/Transactions/Pending';
import type { PoolEntry, TxPoolResult } from '@/services/txpool';

vi.mock('@/config/chains', () => ({
  getChainInfo: (chainId: number) => {
    if (chainId === 1) {
      return { id: 1, name: 'Ethereum', nativeCurrency: { symbol: 'ETH', decimals: 18 } };
    }
    if (chainId === 137) {
      return { id: 137, name: 'Polygon', nativeCurrency: { symbol: 'POL', decimals: 18 } };
    }
    return null;
  },
  getChainName: (chainId: number) => (chainId === 1 ? 'Ethereum' : 'Polygon'),
}));

const HASH_A = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1';
const HASH_B = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb2';
const HASH_C = '0xcccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc3';
const ADDR_1 = '0x1111111111111111111111111111111111111111';
const ADDR_2 = '0x2222222222222222222222222222222222222222';

const GWEI = 1_000_000_000n;

const entry = (overrides: Partial<PoolEntry> & { hash: string }): PoolEntry => ({
  from: ADDR_1,
  to: ADDR_2,
  value: 0n,
  nonce: 0,
  account: ADDR_1,
  accountNonce: 0,
  ...overrides,
});

const okResult = (pending: PoolEntry[], queuedCount: number): TxPoolResult => ({
  status: 'ok',
  chainId: 1,
  pending,
  pendingCount: pending.length,
  queuedCount,
  truncated: false,
});

const renderPending = (path: string) => renderAt(path, '/chain/:chainId/pending', PendingPage);

describe('Pending transactions page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUsePendingTransactions.mockReturnValue({ data: undefined, loading: false });
  });

  it('renders the first-load skeleton and nothing else while the pool fetch runs', async () => {
    mockUsePendingTransactions.mockReturnValue({ data: undefined, loading: true });

    renderPending('/chain/1/pending');

    expect((await screen.findAllByTestId('skeleton')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByTestId('pending-counts')).not.toBeInTheDocument();
    expect(screen.queryByTestId('pending-unsupported')).not.toBeInTheDocument();
    expect(screen.queryByTestId('pending-failed')).not.toBeInTheDocument();
  });

  it('renders the pool table: links, values, gas prices, nonces — and no age column', async () => {
    mockUsePendingTransactions.mockReturnValue({
      data: okResult(
        [
          entry({
            hash: HASH_A,
            value: 500_000_000_000_000_000n,
            gasPrice: 2n * GWEI,
            nonce: 7,
            accountNonce: 7,
          }),
          entry({
            hash: HASH_B,
            from: ADDR_2,
            value: 10n ** 13n,
            maxFeePerGas: 25n * GWEI,
            nonce: 42,
            account: ADDR_2,
            accountNonce: 42,
          }),
          entry({ hash: HASH_C, to: null, gasPrice: 1n * GWEI, nonce: 3, accountNonce: 3 }),
        ],
        2,
      ),
      loading: false,
      fetching: false,
    });

    renderPending('/chain/1/pending');

    expect(await screen.findByTestId('pending-counts')).toHaveTextContent('3 pending · 2 queued');

    const table = screen.getByRole('table');
    expect(within(table).queryByText('Age')).not.toBeInTheDocument();

    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(4);

    expect(
      within(table).getByRole('link', { name: `${HASH_A.slice(0, 10)}...${HASH_A.slice(-8)}` }),
    ).toHaveAttribute('href', `/chain/1/tx/${HASH_A}`);

    expect(
      within(table).getAllByRole('link', { name: `${ADDR_1.slice(0, 8)}...${ADDR_1.slice(-6)}` })
        .length,
    ).toBeGreaterThan(0);
    const addrTwoLinks = within(table).getAllByRole('link', {
      name: `${ADDR_2.slice(0, 8)}...${ADDR_2.slice(-6)}`,
    });
    expect(addrTwoLinks.length).toBe(3);
    for (const link of addrTwoLinks) {
      expect(link).toHaveAttribute('href', `/chain/1/address/${ADDR_2}`);
    }

    expect(within(table).getByText('0.5 ETH')).toBeInTheDocument();
    expect(within(table).getByText('<0.0001 ETH')).toBeInTheDocument();
    expect(within(table).getByText('0 ETH')).toBeInTheDocument();

    expect(within(table).getByText('2 gwei')).toBeInTheDocument();
    expect(within(table).getByText('≤ 25 gwei')).toBeInTheDocument();

    expect(within(table).getByText('42')).toBeInTheDocument();

    expect(within(table).getByText('Contract creation')).toBeInTheDocument();

    expect(screen.getByText(/no age column is shown/i)).toBeInTheDocument();
    expect(screen.getByText(/other nodes may hold different entries/i)).toBeInTheDocument();
  });

  it('shows the truncation note with full counts when the cap bit', async () => {
    const many = Array.from({ length: 250 }, (_, i) =>
      entry({
        hash: `0x${String(i).padStart(4, '0')}${'ab'.repeat(30)}`,
        nonce: i,
        accountNonce: i,
      }),
    );
    mockUsePendingTransactions.mockReturnValue({
      data: {
        status: 'ok',
        chainId: 1,
        pending: many.slice(0, 200),
        pendingCount: 250,
        queuedCount: 1,
        truncated: true,
      },
      loading: false,
    });

    renderPending('/chain/1/pending');

    expect(await screen.findByTestId('pending-truncated')).toHaveTextContent(
      'Showing first 200 of 250 pending transactions',
    );
    expect(screen.getByTestId('pending-counts')).toHaveTextContent('250 pending · 1 queued');
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(201);
  });

  it('renders an explicit empty state for a drained pool, not a table or an error', async () => {
    mockUsePendingTransactions.mockReturnValue({
      data: okResult([], 0),
      loading: false,
    });

    renderPending('/chain/1/pending');

    expect(
      await screen.findByText(/No pending transactions — this node’s pool is empty right now/),
    ).toBeInTheDocument();
    expect(screen.getByTestId('pending-counts')).toHaveTextContent('0 pending · 0 queued');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByTestId('pending-failed')).not.toBeInTheDocument();
  });

  it('renders the explicit unsupported card when the RPC hides its txpool', async () => {
    mockUsePendingTransactions.mockReturnValue({
      data: {
        status: 'unsupported',
        chainId: 1,
        message: 'This RPC does not expose the transaction pool (txpool_* is not supported)',
      },
      loading: false,
    });

    renderPending('/chain/1/pending');

    const card = await screen.findByTestId('pending-unsupported');
    expect(card).toHaveTextContent('Transaction pool unavailable');
    expect(card).toHaveTextContent('This RPC does not expose the transaction pool');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByTestId('pending-failed')).not.toBeInTheDocument();
  });

  it('renders the failure state with its reason and a working Retry', async () => {
    const refetch = vi.fn();
    mockUsePendingTransactions.mockReturnValue({
      data: { status: 'failed', chainId: 1, message: 'Failed to fetch the transaction pool' },
      loading: false,
      refetch,
    });

    renderPending('/chain/1/pending');

    const failed = await screen.findByTestId('pending-failed');
    expect(failed).toHaveTextContent('Failed to fetch the transaction pool');
    expect(screen.queryByTestId('pending-unsupported')).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('treats another chain’s settled result as absent (cross-chain guard)', async () => {
    mockUsePendingTransactions.mockReturnValue({
      data: {
        status: 'ok',
        chainId: 137,
        pending: [entry({ hash: HASH_A })],
        pendingCount: 1,
        queuedCount: 0,
        truncated: false,
      },
      loading: false,
    });

    renderPending('/chain/1/pending');

    expect(await screen.findByTestId('pending-failed')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('early-returns the unsupported-chain state without mounting the pool feed', async () => {
    renderPending('/chain/999/pending');

    expect(await screen.findByTestId('unsupported-chain')).toHaveTextContent('unsupported 999');
    expect(mockUsePendingTransactions).not.toHaveBeenCalled();
  });

  it('renders the page header with the chain context', async () => {
    mockUsePendingTransactions.mockReturnValue({ data: okResult([], 0), loading: false });

    renderPending('/chain/1/pending');

    expect(await screen.findByText('Pending Transactions')).toBeInTheDocument();
    expect(screen.getByText(/Ethereum • Chain ID: 1/)).toBeInTheDocument();
  });
});

describe('formatPoolValue', () => {
  it('formats exact formatUnits output with trailing zeros cut', () => {
    expect(formatPoolValue(500_000_000_000_000_000n, 18, 'ETH')).toBe('0.5 ETH');
    expect(formatPoolValue(1_230_000_000_000_000_000n, 18, 'ETH')).toBe('1.23 ETH');
    expect(formatPoolValue(0n, 18, 'ETH')).toBe('0 ETH');
  });

  it('floors dust below the display cutoff instead of printing a zero', () => {
    expect(formatPoolValue(10n ** 14n, 18, 'ETH')).toBe('0.0001 ETH');
    expect(formatPoolValue(10n ** 13n, 18, 'ETH')).toBe('<0.0001 ETH');
    expect(formatPoolValue(1n, 18, 'ETH')).toBe('<0.0001 ETH');
  });

  it('honors non-18 native decimals', () => {
    expect(formatPoolValue(5_000_000n, 6, 'XTC')).toBe('5 XTC');
    expect(formatPoolValue(1n, 6, 'XTC')).toBe('<0.0001 XTC');
  });
});

describe('gasPriceCellLabel', () => {
  it('shows the 1559 fee cap with ≤, the legacy gas price flat, absence as em dash', () => {
    expect(gasPriceCellLabel(entry({ hash: HASH_A, maxFeePerGas: 25n * GWEI }))).toBe('≤ 25 gwei');
    expect(gasPriceCellLabel(entry({ hash: HASH_B, gasPrice: 2n * GWEI }))).toBe('2 gwei');
    expect(gasPriceCellLabel(entry({ hash: HASH_C }))).toBe('—');
  });

  it('prefers the fee cap when both fields are present', () => {
    expect(
      gasPriceCellLabel(entry({ hash: HASH_A, gasPrice: 2n * GWEI, maxFeePerGas: 30n * GWEI })),
    ).toBe('≤ 30 gwei');
  });
});
