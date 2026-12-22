import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import './helpers/topNavigationMock';
import './helpers/home/chainConfigMock';
import './helpers/home/formatRelativeTimeMock';
import {
  mockUseLatestBlocksFeed,
  mockUseLatestTransactionsFeed,
} from './helpers/home/homeFeedMock';
import { mockUseGasHistory } from './helpers/home/gasHistoryMock';
import { renderHome } from './helpers/home/renderHome';
import type { LiveBlockPayload } from '@/types/blockchain';

const mockUseLiveBlocks =
  vi.fn<(...args: unknown[]) => { mode: 'polling' | 'live'; blocks: LiveBlockPayload[] }>();

vi.mock('@/services/liveChain', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/liveChain')>();
  return {
    ...actual,
    useLiveBlocks: (...args: unknown[]) => mockUseLiveBlocks(...args),
  };
});

const feedBlock = (number: number) => ({
  number: String(number),
  hash: `0xfeed${number}`,
  parentHash: `0xfeed${number - 1}`,
  timestamp: '1690000000000',
  miner: '0x0000000000000000000000000000000000000000',
  gasUsed: '1000000',
  gasLimit: '30000000',
  transactionCount: 2,
});

const liveBlock = (number: number): LiveBlockPayload => ({
  number: String(number),
  hash: `0xlive${number}`,
  parentHash: `0xlive${number - 1}`,
  timestamp: '1690000060000',
  miner: '0x0000000000000000000000000000000000000000',
  transactionCount: 7,
  gasUsed: '2000000',
  gasLimit: '30000000',
});

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  mockUseLatestBlocksFeed.mockReturnValue({
    data: {
      blocks: [feedBlock(100), feedBlock(99)],
      latestBlockNumber: 100n,
      gasPrice: 1_500_000_000n,
    },
    loading: false,
  });
  mockUseLatestTransactionsFeed.mockReturnValue({ data: [], loading: false });
  mockUseGasHistory.mockReturnValue({ data: undefined, loading: false });
  mockUseLiveBlocks.mockReturnValue({ mode: 'polling', blocks: [] });
});

describe('Home live-mode integration', () => {
  it('renders the Polling indicator (with its explanation) and the polled list in polling mode', async () => {
    renderHome();

    expect(await screen.findByText('Ethereum Explorer')).toBeInTheDocument();

    const indicator = screen.getByTestId('live-mode-indicator');
    expect(indicator).toHaveTextContent('Polling');
    expect(indicator).toHaveAttribute(
      'title',
      expect.stringContaining('Updating by polling every 12s'),
    );

    expect(screen.getByRole('link', { name: '100' })).toHaveAttribute('href', '/chain/1/block/100');
    expect(screen.queryByRole('link', { name: '200' })).not.toBeInTheDocument();
  });

  it('merges pushed blocks at the list head and flips the badge in live mode', async () => {
    mockUseLiveBlocks.mockReturnValue({ mode: 'live', blocks: [liveBlock(200), liveBlock(199)] });
    renderHome();

    expect(await screen.findByTestId('live-mode-indicator')).toHaveTextContent('Live');

    expect(screen.getByRole('link', { name: '200' })).toHaveAttribute('href', '/chain/1/block/200');
    expect(screen.getByRole('link', { name: '199' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '100' })).toBeInTheDocument();

    const latestBlockStat = screen.getByText('Latest Block').parentElement;
    expect(latestBlockStat).toHaveTextContent('200');
  });

  it('mounts the Watchlist panel under the stats area', async () => {
    renderHome();

    expect(await screen.findByTestId('watchlist')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('0x… address to watch')).toBeInTheDocument();
    expect(screen.getByText('Watching (local backend)')).toBeInTheDocument();
  });
});
