import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import './helpers/topNavigationMock';
import './helpers/home/chainConfigMock';
import './helpers/home/formatRelativeTimeMock';
import {
  mockUseLatestBlocksFeed,
  mockUseLatestTransactionsFeed,
} from './helpers/home/homeFeedMock';
import { mockUseGasHistory } from './helpers/home/gasHistoryMock';
import { renderHome } from './helpers/home/renderHome';
import { deriveStatPresentation } from '@/views/Home';

const BLOCK = {
  number: '21236964',
  hash: '0xblockhash00000000000000000000000000000000000000000000000000',
  parentHash: '0xparent0000000000000000000000000000000000000000000000000',
  timestamp: '2026-09-20T00:00:00.000Z',
  miner: '0x0000000000000000000000000000000000000000',
  gasUsed: '15000000',
  gasLimit: '30000000',
  baseFeePerGas: '20000000000',
  transactionCount: 42,
  sizeBytes: 12345,
};

const blocksFeedData = {
  blocks: [BLOCK],
  latestBlockNumber: 21236964n,
  gasPrice: 20000000000n,
};

describe('deriveStatPresentation', () => {
  it('pulses while the first fetch runs and nothing is on screen', () => {
    expect(deriveStatPresentation({ value: null, loading: true, error: false })).toEqual({
      kind: 'skeleton',
    });
  });

  it('shows a present value even mid-flight or under error (stale data stays)', () => {
    expect(deriveStatPresentation({ value: '21,236,964', loading: true, error: true })).toEqual({
      kind: 'value',
      text: '21,236,964',
    });
  });

  it('marks a missing value under a failing feed as Unavailable', () => {
    expect(deriveStatPresentation({ value: null, loading: false, error: true })).toEqual({
      kind: 'unavailable',
      title: 'Unavailable',
    });
  });

  it('keeps the plain dash for a successful fetch without the figure', () => {
    expect(deriveStatPresentation({ value: null, loading: false, error: false })).toEqual({
      kind: 'empty',
    });
  });
});

describe('Home view feed independence', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mockUseLatestBlocksFeed.mockReturnValue({ data: undefined, loading: false });
    mockUseLatestTransactionsFeed.mockReturnValue({ data: undefined, loading: false });
    mockUseGasHistory.mockReturnValue({ data: undefined, loading: false });
  });

  it('renders the blocks column while the transactions feed is still loading', async () => {
    mockUseLatestBlocksFeed.mockReturnValue({
      data: blocksFeedData,
      loading: false,
      dataUpdatedAt: Date.now(),
    });
    mockUseLatestTransactionsFeed.mockReturnValue({ data: undefined, loading: true });

    renderHome();

    expect(await screen.findByRole('link', { name: '21,236,964' })).toBeInTheDocument();
    expect(screen.getByTestId('feed-skeleton')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.queryByText('No transactions in recent blocks')).not.toBeInTheDocument();
    expect(screen.queryByText('Loading blockchain data...')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View all blocks →' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View all transactions →' })).toBeInTheDocument();
    expect(screen.getByText('20.00 Gwei')).toBeInTheDocument();
    expect(screen.getByText('42')).toBeInTheDocument();
    expect(screen.getByText('50.0%')).toBeInTheDocument();
    expect(screen.queryByTestId('stat-skeleton')).not.toBeInTheDocument();
    expect(screen.queryByTitle('Unavailable')).not.toBeInTheDocument();
  });

  it('pulses all four stat cards and both columns during the first load', async () => {
    mockUseLatestBlocksFeed.mockReturnValue({ data: undefined, loading: true });
    mockUseLatestTransactionsFeed.mockReturnValue({ data: undefined, loading: true });

    renderHome();

    expect(await screen.findByText('Ethereum Explorer')).toBeInTheDocument();

    expect(screen.getAllByTestId('stat-skeleton')).toHaveLength(4);
    expect(screen.getAllByTestId('feed-skeleton')).toHaveLength(2);
    expect(screen.queryByText('21,236,964')).not.toBeInTheDocument();
    expect(screen.queryByTitle('Unavailable')).not.toBeInTheDocument();
  });

  it('shows the Unavailable dash with a tooltip when the blocks feed fails with no data', async () => {
    const refetchBlocks = vi.fn();
    const refetchTransactions = vi.fn();
    mockUseLatestBlocksFeed.mockReturnValue({
      data: undefined,
      loading: false,
      error: new Error('rpc down'),
      refetch: refetchBlocks,
    });
    mockUseLatestTransactionsFeed.mockReturnValue({
      data: [],
      loading: false,
      refetch: refetchTransactions,
      dataUpdatedAt: Date.now(),
    });

    renderHome();

    const unavailable = await screen.findAllByTitle('Unavailable');
    expect(unavailable).toHaveLength(4);
    for (const cell of unavailable) {
      expect(cell).toHaveTextContent('—');
    }
    expect(screen.getByText(/Live data unavailable — showing data from/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(refetchBlocks).toHaveBeenCalled();
    expect(refetchTransactions).toHaveBeenCalled();
    expect(screen.queryByTestId('stat-skeleton')).not.toBeInTheDocument();
    expect(screen.queryByTestId('feed-skeleton')).not.toBeInTheDocument();
  });

  it('keeps the plain dash, without the error tooltip, for a clean fetch that omits a figure', async () => {
    mockUseLatestBlocksFeed.mockReturnValue({
      data: { ...blocksFeedData, gasPrice: null },
      loading: false,
      dataUpdatedAt: Date.now(),
    });
    mockUseLatestTransactionsFeed.mockReturnValue({
      data: [],
      loading: false,
      dataUpdatedAt: Date.now(),
    });

    renderHome();

    expect(await screen.findByText('Ethereum Explorer')).toBeInTheDocument();

    expect(screen.getAllByText('21,236,964')).toHaveLength(2);
    expect(screen.queryByText('20.00 Gwei')).not.toBeInTheDocument();
    expect(screen.getAllByText('—')).toHaveLength(1);
    expect(screen.queryByTitle('Unavailable')).not.toBeInTheDocument();
  });

  it('waits for both feeds before showing the fatal error (mixed transient)', async () => {
    mockUseLatestBlocksFeed.mockReturnValue({
      data: undefined,
      loading: false,
      error: new Error('blocks rpc dead'),
    });
    mockUseLatestTransactionsFeed.mockReturnValue({ data: undefined, loading: true });

    renderHome();

    expect(await screen.findByText('Ethereum Explorer')).toBeInTheDocument();

    expect(
      screen.queryByText('Live data is unavailable and no previous data to show.'),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View all blocks →' })).toBeInTheDocument();
    expect(screen.getByTestId('feed-skeleton')).toBeInTheDocument();
    expect(screen.getAllByTitle('Unavailable')).toHaveLength(4);
  });

  it('replaces the columns with the fatal error once both feeds settle dead', async () => {
    mockUseLatestBlocksFeed.mockReturnValue({
      data: undefined,
      loading: false,
      error: new Error('blocks rpc dead'),
    });
    mockUseLatestTransactionsFeed.mockReturnValue({
      data: undefined,
      loading: false,
      error: new Error('transactions rpc dead'),
    });

    renderHome();

    expect(
      await screen.findByText('Live data is unavailable and no previous data to show.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'View all blocks →' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('feed-skeleton')).not.toBeInTheDocument();
    expect(screen.getAllByTitle('Unavailable')).toHaveLength(4);
  });
});
