import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { renderAt } from './helpers/testBed';
import { mockUseLatestBlocksFeed } from './helpers/homeFeedLiveHeadGapMock';
import { makeTx, mockUseLatestTransactions } from './helpers/lists/latestTransactionsMock';
import './helpers/topNavigationMock';
import './helpers/copyableHashMock';
import './helpers/ensUnresolvedMock';
import TransactionsList from '@/views/Transactions/List';

vi.mock('@/config/chains', async () =>
  (await import('./helpers/chainsConfigMock')).createChainsConfigMock(
    [
      { id: 1, name: 'Ethereum' },
      { id: 137, name: 'Polygon', supported: false },
    ],
    { getChainSymbol: (chainId: number) => (chainId === 1 ? 'ETH' : 'UNKNOWN') },
  ),
);

vi.mock('@/util/format', async importOriginal => {
  const actual = await importOriginal<typeof import('@/util/format')>();
  return { ...actual, formatRelativeTime: () => '5 min ago' };
});

const renderTransactionsList = (path: string) =>
  renderAt(path, '/chain/:chainId/transactions', TransactionsList);

const serveTwoPages = (pageOneCursor: bigint) =>
  mockUseLatestTransactions.mockImplementation((_chainId, _limit, cursor) =>
    cursor === undefined
      ? {
          data: {
            transactions: [makeTx(18000001, 1)],
            latestBlockNumber: 18000001n,
            hasMore: true,
            nextCursor: pageOneCursor,
          },
          loading: false,
          error: undefined,
        }
      : {
          data: {
            transactions: [makeTx(17999980, 1)],
            latestBlockNumber: 18000001n,
            hasMore: false,
          },
          loading: false,
          error: undefined,
        },
  );

describe('TransactionsList view', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseLatestTransactions.mockReturnValue({
      data: undefined,
      loading: false,
      error: undefined,
    });
    mockUseLatestBlocksFeed.mockReturnValue({ data: undefined });
  });

  it('renders TopNavigation and page header, querying the head page', async () => {
    renderTransactionsList('/chain/1/transactions');

    expect(await screen.findByTestId('top-navigation')).toBeInTheDocument();
    expect(screen.getByText('Transactions')).toBeInTheDocument();
    expect(screen.getByText(/Ethereum/)).toBeInTheDocument();
    expect(mockUseLatestTransactions).toHaveBeenCalledWith(1, 20, undefined);
  });

  it('displays loading skeleton while the query is in flight', async () => {
    mockUseLatestTransactions.mockReturnValue({
      data: undefined,
      loading: true,
      error: undefined,
    });
    renderTransactionsList('/chain/1/transactions');
    expect((await screen.findAllByTestId('skeleton')).length).toBeGreaterThan(0);
  });

  it('displays transactions with status badges after loading', async () => {
    mockUseLatestTransactions.mockReturnValue({
      data: {
        transactions: [makeTx(18000001, 1), makeTx(18000000, 0)],
        latestBlockNumber: 18000001n,
      },
      loading: false,
      error: undefined,
    });
    renderTransactionsList('/chain/1/transactions');

    expect(await screen.findByText('Success')).toBeInTheDocument();
    expect(screen.getByText('Failed')).toBeInTheDocument();
    expect(screen.getAllByText('5 min ago').length).toBe(2);
    expect(screen.getAllByText('1.0000 ETH').length).toBe(2);
    expect(screen.getByText('18,000,001').closest('a')?.getAttribute('href')).toBe(
      '/chain/1/block/18000001',
    );
    expect(screen.getByText('0xtx18000001').closest('a')?.getAttribute('href')).toBe(
      '/chain/1/tx/0xtx18000001',
    );
  });

  it('displays error state when the query fails', async () => {
    mockUseLatestTransactions.mockReturnValue({
      data: undefined,
      loading: false,
      error: new Error('Failed to get transactions'),
      refetch: vi.fn(),
    });
    renderTransactionsList('/chain/1/transactions');

    expect(await screen.findByText(/Failed to get transactions/)).toBeInTheDocument();
    expect(screen.getByText('Retry')).toBeInTheDocument();
  });

  it('shows empty state when the head page is empty', async () => {
    mockUseLatestTransactions.mockReturnValue({
      data: { transactions: [], latestBlockNumber: 18000001n },
      loading: false,
      error: undefined,
    });
    renderTransactionsList('/chain/1/transactions');

    expect(await screen.findByText('No transactions found')).toBeInTheDocument();
  });

  it('shows the unsupported-chain recovery state with CTAs for an invalid chain', async () => {
    renderTransactionsList('/chain/999/transactions');

    expect(await screen.findByText(/Chain not supported/)).toBeInTheDocument();
    expect(screen.getByText(/chain ID 999/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to Mainnet' })).toHaveAttribute('href', '/chain/1');
    expect(screen.getByRole('heading', { name: 'Open a supported chain' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Polygon/ })).toHaveAttribute('href', '/chain/137');
  });

  it('renders Pending only for a block-less (mempool) tx, never for a mined one', async () => {
    mockUseLatestTransactions.mockReturnValue({
      data: {
        transactions: [
          { ...makeTx(18000001, -1), hash: '0xtxminedUnknown' },
          {
            ...makeTx(18000000, -1),
            hash: '0xtxmempool',
            blockNumber: null,
            transactionIndex: null,
          },
          { ...makeTx(18000000, 1), hash: '0xtxsuccess' },
        ],
        latestBlockNumber: 18000001n,
        hasMore: false,
      },
      loading: false,
      error: undefined,
    });
    renderTransactionsList('/chain/1/transactions');

    await screen.findByText('Success');
    const [, mined, mempool, settled] = screen.getAllByRole('row');
    const statusOf = (row: HTMLElement) =>
      (within(row).getAllByRole('cell').pop() as HTMLElement).textContent;

    expect(statusOf(mined)).toBe('Unknown');
    expect(statusOf(mempool)).toBe('Pending');
    expect(statusOf(settled)).toBe('Success');
  });

  it('paginates via the continuation cursor the service returned', async () => {
    const twenty = Array.from({ length: 20 }, (_, i) => makeTx(18000001 - i, 1));
    const nextCursor = 17_999_982_000_005n;
    mockUseLatestTransactions.mockReturnValue({
      data: { transactions: twenty, latestBlockNumber: 18000001n, hasMore: true, nextCursor },
      loading: false,
      error: undefined,
    });
    renderTransactionsList('/chain/1/transactions');

    expect(await screen.findByText(/Page 1/)).toBeInTheDocument();
    expect(screen.getByText('Newer')).toBeDisabled();
    expect(screen.getByText('Older')).not.toBeDisabled();

    fireEvent.click(screen.getByText('Older'));
    expect(await screen.findByText(/Page 2/)).toBeInTheDocument();
    expect(mockUseLatestTransactions).toHaveBeenLastCalledWith(1, 20, nextCursor);
  });

  it('disables Older when the service reports no older transactions', async () => {
    mockUseLatestTransactions.mockReturnValue({
      data: {
        transactions: [makeTx(18000001, 1)],
        latestBlockNumber: 18000001n,
        hasMore: false,
        nextCursor: undefined,
      },
      loading: false,
      error: undefined,
    });
    renderTransactionsList('/chain/1/transactions');

    expect(await screen.findByText('Success')).toBeInTheDocument();
    expect(screen.getByText('Older')).toBeDisabled();
  });

  it('seeds the first page from the ?block= deep link', async () => {
    mockUseLatestTransactions.mockReturnValue({
      data: undefined,
      loading: false,
      error: undefined,
    });
    renderTransactionsList('/chain/1/transactions?block=18000000');

    expect(await screen.findByText('No transactions found')).toBeInTheDocument();
    expect(mockUseLatestTransactions).toHaveBeenCalledWith(1, 20, 18_000_001_000_000n);
  });

  it('Refresh re-anchors at the live head: back to page 1, head refetched, cursors reset', async () => {
    const refetch = vi.fn();
    const nextCursor = 17_999_980_000_000n;
    mockUseLatestTransactions.mockReturnValue({
      data: {
        transactions: [makeTx(18000001, 1)],
        latestBlockNumber: 18000001n,
        hasMore: true,
        nextCursor,
      },
      loading: false,
      fetching: false,
      error: undefined,
      refetch,
    });
    renderTransactionsList('/chain/1/transactions');

    expect(await screen.findByText(/Page 1/)).toBeInTheDocument();

    fireEvent.click(screen.getByText('Older'));
    expect(await screen.findByText(/Page 2/)).toBeInTheDocument();
    expect(mockUseLatestTransactions).toHaveBeenLastCalledWith(1, 20, nextCursor);

    fireEvent.click(screen.getByRole('button', { name: '↻ Refresh' }));
    await waitFor(() =>
      expect(mockUseLatestTransactions).toHaveBeenLastCalledWith(1, 20, undefined),
    );
    expect(refetch).toHaveBeenCalled();
    expect(await screen.findByText(/Page 1/)).toBeInTheDocument();
  });

  it('Refresh keeps the ?block= anchor and re-pulls the seeded page; Show latest clears it', async () => {
    const refetch = vi.fn();
    mockUseLatestTransactions.mockReturnValue({
      data: {
        transactions: [makeTx(18000000, 1)],
        latestBlockNumber: 18000001n,
        hasMore: false,
      },
      loading: false,
      fetching: false,
      error: undefined,
      refetch,
    });
    renderTransactionsList('/chain/1/transactions?block=18000000');

    expect(await screen.findByText('Success')).toBeInTheDocument();
    expect(screen.getByText('Transactions · anchored at Block #18,000,000')).toBeInTheDocument();
    expect(mockUseLatestTransactions).toHaveBeenCalledWith(1, 20, 18_000_001_000_000n);

    fireEvent.click(screen.getByRole('button', { name: '↻ Refresh' }));
    expect(refetch).toHaveBeenCalled();
    await waitFor(() =>
      expect(screen.getByTestId('search-probe').textContent).toBe('block=18000000&page=1'),
    );
    expect(mockUseLatestTransactions).toHaveBeenLastCalledWith(1, 20, 18_000_001_000_000n);

    fireEvent.click(screen.getByRole('button', { name: 'Show latest' }));
    await waitFor(() =>
      expect(mockUseLatestTransactions).toHaveBeenLastCalledWith(1, 20, undefined),
    );
    await waitFor(() => expect(screen.getByTestId('search-probe').textContent).toBe('page=1'));
    expect(
      screen.queryByText('Transactions · anchored at Block #18,000,000'),
    ).not.toBeInTheDocument();
  });

  it('walks a ?page=2 deep link: page 1 chains its cursor into the page-2 query', async () => {
    const pageOneCursor = 17_999_980_000_000n;
    serveTwoPages(pageOneCursor);
    renderTransactionsList('/chain/1/transactions?page=2');

    expect(await screen.findByText(/Page 2/)).toBeInTheDocument();
    expect(mockUseLatestTransactions).toHaveBeenLastCalledWith(1, 20, pageOneCursor);
  });

  it('writes ?page= into the URL on Older and Newer clicks', async () => {
    mockUseLatestTransactions.mockReturnValue({
      data: {
        transactions: [makeTx(18000001, 1)],
        latestBlockNumber: 18000001n,
        hasMore: true,
        nextCursor: 17_999_980_000_000n,
      },
      loading: false,
      error: undefined,
    });
    renderTransactionsList('/chain/1/transactions');

    expect(await screen.findByText(/Page 1/)).toBeInTheDocument();
    expect(screen.getByTestId('search-probe').textContent).toBe('');

    fireEvent.click(screen.getByText('Older'));
    expect(await screen.findByText(/Page 2/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('search-probe').textContent).toBe('page=2'));

    fireEvent.click(screen.getByText('Newer'));
    expect(await screen.findByText(/Page 1/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('search-probe').textContent).toBe('page=1'));
  });

  it('keeps the ?block= anchor when paging writes ?page=', async () => {
    const nextCursor = 17_999_980_000_000n;
    mockUseLatestTransactions.mockReturnValue({
      data: {
        transactions: [makeTx(18000000, 1)],
        latestBlockNumber: 18000001n,
        hasMore: true,
        nextCursor,
      },
      loading: false,
      error: undefined,
    });
    renderTransactionsList('/chain/1/transactions?block=18000000');

    expect(await screen.findByText(/Page 1/)).toBeInTheDocument();
    expect(mockUseLatestTransactions).toHaveBeenCalledWith(1, 20, 18_000_001_000_000n);

    fireEvent.click(screen.getByText('Older'));
    expect(await screen.findByText(/Page 2/)).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByTestId('search-probe').textContent).toBe('block=18000000&page=2'),
    );
    expect(mockUseLatestTransactions).toHaveBeenLastCalledWith(1, 20, nextCursor);
  });

  it('pins the URL to the deepest reachable page when a deep link overshoots', async () => {
    const pageOneCursor = 17_999_980_000_000n;
    serveTwoPages(pageOneCursor);
    renderTransactionsList('/chain/1/transactions?page=5');

    expect(await screen.findByText(/Page 2/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('search-probe').textContent).toBe('page=2'));
  });

  it('falls back to page 1 when ?page= is garbage', async () => {
    mockUseLatestTransactions.mockReturnValue({
      data: {
        transactions: [makeTx(18000001, 1)],
        latestBlockNumber: 18000001n,
        hasMore: true,
        nextCursor: 17_999_980_000_000n,
      },
      loading: false,
      error: undefined,
    });
    renderTransactionsList('/chain/1/transactions?page=abc');

    expect(await screen.findByText(/Page 1/)).toBeInTheDocument();
    expect(mockUseLatestTransactions).toHaveBeenCalledWith(1, 20, undefined);
  });

  it('renders a pending row with Pending text and no block link', async () => {
    mockUseLatestTransactions.mockReturnValue({
      data: {
        transactions: [{ ...makeTx(18000001, -1), blockNumber: null }],
        latestBlockNumber: 18000001n,
        hasMore: false,
      },
      loading: false,
      error: undefined,
    });
    renderTransactionsList('/chain/1/transactions');

    const pendings = await screen.findAllByText('Pending');
    expect(pendings.length).toBe(2);
    for (const el of pendings) {
      expect(el.closest('a')).toBeNull();
    }
    expect(screen.queryByText('0')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '0' })).not.toBeInTheDocument();
  });

  it('flags stale data when the polled live head passes the page snapshot', async () => {
    mockUseLatestTransactions.mockReturnValue({
      data: {
        transactions: [makeTx(18000001, 1)],
        latestBlockNumber: 18000001n,
        hasMore: false,
      },
      loading: false,
      fetching: false,
      error: undefined,
      refetch: vi.fn(),
    });
    mockUseLatestBlocksFeed.mockReturnValue({ data: { latestBlockNumber: 18000011n } });
    renderTransactionsList('/chain/1/transactions');

    expect(await screen.findByText(/10 new blocks/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeInTheDocument();
  });

  it('renders no staleness hint while the live head matches the page snapshot', async () => {
    mockUseLatestTransactions.mockReturnValue({
      data: {
        transactions: [makeTx(18000001, 1)],
        latestBlockNumber: 18000001n,
        hasMore: false,
      },
      loading: false,
      error: undefined,
    });
    mockUseLatestBlocksFeed.mockReturnValue({ data: { latestBlockNumber: 18000001n } });
    renderTransactionsList('/chain/1/transactions');

    expect(await screen.findByText('Success')).toBeInTheDocument();
    expect(screen.queryByText(/new blocks/)).not.toBeInTheDocument();
  });

  it('displays dust values with the shared <0.0001 floor', async () => {
    mockUseLatestTransactions.mockReturnValue({
      data: {
        transactions: [
          { ...makeTx(18000001, 1), value: '1' },
          { ...makeTx(18000000, 1), value: '0' },
        ],
        latestBlockNumber: 18000001n,
        hasMore: false,
      },
      loading: false,
      error: undefined,
    });
    renderTransactionsList('/chain/1/transactions');

    expect(await screen.findByText('<0.0001 ETH')).toBeInTheDocument();
    expect(screen.getByText('0 ETH')).toBeInTheDocument();
    expect(screen.queryByText('0.0000 ETH')).not.toBeInTheDocument();
  });
});
