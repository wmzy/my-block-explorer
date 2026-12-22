import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { renderAt } from './helpers/testBed';
import { mockUseLatestBlocksFeed } from './helpers/homeFeedLiveHeadGapMock';
import { makeTx, mockUseLatestTransactions } from './helpers/lists/latestTransactionsMock';
import './helpers/topNavigationMock';
import './helpers/copyableHashMock';
import './helpers/ensUnresolvedMock';
import TransactionsList from '@/views/Transactions/List';

vi.mock('@/config/chains', () => ({
  getChainInfo: (chainId: number) =>
    chainId === 1 ? { id: 1, name: 'Ethereum', nativeCurrency: { symbol: 'ETH' } } : null,
  getChainName: (chainId: number) => (chainId === 1 ? 'Ethereum' : 'Unknown'),
  getChainSymbol: (chainId: number) => (chainId === 1 ? 'ETH' : 'UNKNOWN'),
  isChainSupported: (chainId: number) => chainId === 1,
  getSortedChains: () => [{ id: 1, name: 'Ethereum' }],
}));

vi.mock('@/util/format', async importOriginal => {
  const actual = await importOriginal<typeof import('@/util/format')>();
  return { ...actual, formatRelativeTime: () => '5 min ago' };
});

const renderTransactionsList = (path: string) =>
  renderAt(path, '/chain/:chainId/transactions', TransactionsList);

describe('TransactionsList anchor notices', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseLatestTransactions.mockReturnValue({
      data: undefined,
      loading: false,
      error: undefined,
    });
    mockUseLatestBlocksFeed.mockReturnValue({ data: undefined });
  });

  it('notifies once about a malformed ?block=, strips it from the URL, and walks the head', async () => {
    mockUseLatestTransactions.mockReturnValue({
      data: { transactions: [], latestBlockNumber: 18000001n },
      loading: false,
      error: undefined,
    });
    renderTransactionsList('/chain/1/transactions?block=abc');

    expect(
      await screen.findByText('Invalid block parameter ignored — showing latest transactions'),
    ).toBeInTheDocument();
    expect(mockUseLatestTransactions).toHaveBeenCalledWith(1, 20, undefined);

    await waitFor(() =>
      expect(screen.getByTestId('search-probe').textContent).not.toContain('block'),
    );
    expect(screen.getByTestId('search-probe').textContent).toBe('page=1');
    expect(
      screen.getByText('Invalid block parameter ignored — showing latest transactions'),
    ).toBeInTheDocument();
  });

  it('keeps a valid ?block= in the URL and flags an anchor beyond the live head', async () => {
    mockUseLatestTransactions.mockReturnValue({
      data: { transactions: [makeTx(18000001)], latestBlockNumber: 18000001n },
      loading: false,
      error: undefined,
    });
    mockUseLatestBlocksFeed.mockReturnValue({ data: { latestBlockNumber: 18000001n } });
    renderTransactionsList('/chain/1/transactions?block=18000005');

    expect(
      await screen.findByText(
        'Anchor block 18,000,005 has not been produced yet — showing nearest earlier transactions',
      ),
    ).toBeInTheDocument();
    expect(screen.getByTestId('search-probe').textContent).toBe('block=18000005');
    expect(screen.queryByText(/Invalid block parameter/)).not.toBeInTheDocument();
  });

  it('renders no future-anchor notice while the live head is unknown', async () => {
    mockUseLatestTransactions.mockReturnValue({
      data: { transactions: [makeTx(18000001)], latestBlockNumber: 18000001n },
      loading: false,
      error: undefined,
    });
    renderTransactionsList('/chain/1/transactions?block=18000005');

    expect(await screen.findByText('Success')).toBeInTheDocument();
    expect(screen.queryByText(/has not been produced yet/)).not.toBeInTheDocument();
  });

  it('renders the empty scan window as an info EmptyState, not an error', async () => {
    mockUseLatestTransactions.mockReturnValue({
      data: { transactions: [], latestBlockNumber: 18000001n, hasMore: true },
      loading: false,
      error: undefined,
    });
    renderTransactionsList('/chain/1/transactions');

    const empty = await screen.findByText(
      'No transactions in the scanned range — go older to continue',
    );
    expect(empty.closest('[data-testid="alert"]')?.getAttribute('variant')).toBe('info');
    expect(
      screen
        .queryByText('No transactions in the scanned range — go older to continue')
        ?.closest('[variant="danger"]'),
    ).toBeNull();
  });
});
