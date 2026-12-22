import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import './helpers/topNavigationMock';
import './helpers/home/formatRelativeTimeMock';
import {
  mockUseLatestBlocksFeed,
  mockUseLatestTransactionsFeed,
} from './helpers/home/homeFeedMock';
import { mockUseGasHistory } from './helpers/home/gasHistoryMock';
import { renderHome } from './helpers/home/renderHome';

vi.mock('@/config/chains', () => ({
  ensureBuiltInChainsLoaded: () => Promise.resolve(),
  getChainInfo: (chainId: number) => {
    if (chainId === 1) return { id: 1, name: 'Ethereum', nativeCurrency: { symbol: 'ETH' } };
    if (chainId === 11155111)
      return { id: 11155111, name: 'Sepolia', nativeCurrency: { symbol: 'ETH' } };
    return null;
  },
  getChainSymbol: (chainId: number) => (chainId === 11155111 ? 'ETH' : 'ETH'),
  getChainName: (chainId: number) =>
    chainId === 1
      ? 'Ethereum'
      : chainId === 11155111
        ? 'Sepolia'
        : chainId === 137
          ? 'Polygon'
          : chainId === 8453
            ? 'Base'
            : 'Unknown',
  getChainType: (chainId: number) => (chainId === 11155111 ? 'testnet' : 'mainnet'),
  isChainSupported: (chainId: number) => chainId === 1 || chainId === 11155111,
  getSortedChains: () => [{ id: 1, name: 'Ethereum' }],
  POPULAR_CHAINS: [
    { id: 1, name: 'Ethereum' },
    { id: 137, name: 'Polygon' },
    { id: 8453, name: 'Base' },
  ],
}));

describe('Home view', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mockUseLatestBlocksFeed.mockReturnValue({ data: undefined, loading: false });
    mockUseLatestTransactionsFeed.mockReturnValue({ data: undefined, loading: false });
    mockUseGasHistory.mockReturnValue({ data: undefined, loading: false });
  });

  it('renders the hero for a supported mainnet without a testnet badge', async () => {
    renderHome('/chain/1');

    expect(await screen.findByText('Ethereum Explorer')).toBeInTheDocument();
    expect(screen.getByText(/Chain ID: 1 · ETH/)).toBeInTheDocument();
    expect(screen.queryByText('Testnet')).not.toBeInTheDocument();
  });

  it('shows a Testnet badge in the hero for a testnet chain', async () => {
    renderHome('/chain/11155111');

    expect(await screen.findByText('Sepolia Explorer')).toBeInTheDocument();
    expect(screen.getByText('Testnet')).toBeInTheDocument();
  });

  it('renders an explicit unsupported state with recovery CTAs, not a silent redirect', async () => {
    renderHome('/chain/999999');

    expect(await screen.findByText(/Chain not supported/)).toBeInTheDocument();
    expect(screen.getByText(/chain ID 999999/)).toBeInTheDocument();
    expect(screen.getByTestId('top-navigation')).toBeInTheDocument();

    expect(screen.getByRole('link', { name: 'Go to Mainnet' })).toHaveAttribute('href', '/chain/1');
    expect(screen.getByRole('heading', { name: 'Open a supported chain' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Polygon/ })).toHaveAttribute('href', '/chain/137');
    expect(screen.getByRole('link', { name: /Base/ })).toHaveAttribute('href', '/chain/8453');
    expect(screen.getAllByRole('link').filter(l => l.getAttribute('href') === '/')).toHaveLength(0);

    expect(screen.queryByText(/Explorer/)).not.toBeInTheDocument();

    expect(mockUseLatestBlocksFeed).toHaveBeenCalledWith(0);
    expect(mockUseLatestTransactionsFeed).toHaveBeenCalledWith(0);
    expect(mockUseGasHistory).toHaveBeenCalledWith(0);
  });

  it('distinguishes an unparseable chain param from an unsupported chain id', async () => {
    renderHome('/chain/abc');

    expect(await screen.findByText(/Invalid chain ID/)).toBeInTheDocument();
    expect(screen.getByText(/"abc" is not a valid chain ID/)).toBeInTheDocument();
    expect(screen.queryByText(/NaN/)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to Mainnet' })).toHaveAttribute('href', '/chain/1');
    expect(mockUseLatestBlocksFeed).toHaveBeenCalledWith(0);
  });

  it('labels a pending feed transaction Pending and floors dust values at <0.0001', async () => {
    mockUseLatestTransactionsFeed.mockReturnValue({
      data: [
        {
          hash: '0xpending00000000000000000000000000000000000000000000000000000',
          blockNumber: null,
          transactionIndex: null,
          fromAddress: '0x1111111111111111111111111111111111111111',
          toAddress: '0x2222222222222222222222222222222222222222',
          value: '1',
          timestamp: undefined,
        },
      ],
      loading: false,
    });
    renderHome('/chain/1');

    expect(await screen.findByText('Pending')).toBeInTheDocument();
    expect(screen.queryByText(/Block 0/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Block NaN/)).not.toBeInTheDocument();
    expect(screen.getByText('<0.0001 ETH')).toBeInTheDocument();
    expect(screen.queryByText('0.0000 ETH')).not.toBeInTheDocument();
  });

  it('shows a real gas percentage, and never NaN% or Infinity% on a degenerate block', async () => {
    const block = (gasUsed: string, gasLimit: string, number: string) => ({
      blocks: [
        {
          number,
          hash: '0xabc',
          parentHash: '0xdef',
          timestamp: '2026-10-01T00:00:00.000Z',
          miner: '0x1111111111111111111111111111111111111111',
          transactionCount: 3,
          gasUsed,
          gasLimit,
        },
      ],
      latestBlockNumber: number,
      gasPrice: null,
    });

    mockUseLatestBlocksFeed.mockReturnValue({
      data: block('15000000', '30000000', '21000000'),
      loading: false,
    });
    renderHome('/chain/1');
    expect(await screen.findByText('50.0%')).toBeInTheDocument();

    mockUseLatestBlocksFeed.mockReturnValue({
      data: block('15000000', '0', '21000001'),
      loading: false,
    });
    renderHome('/chain/1');

    await waitFor(() => expect(screen.getByText('Gas Used (latest block)')).toBeInTheDocument());
    expect(screen.queryByText(/Infinity%/)).not.toBeInTheDocument();
    expect(screen.queryByText(/NaN%/)).not.toBeInTheDocument();
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
  });
});
