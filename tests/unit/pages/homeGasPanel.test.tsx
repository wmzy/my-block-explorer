import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import './helpers/topNavigationMock';
import './helpers/home/formatRelativeTimeMock';
import {
  mockUseLatestBlocksFeed,
  mockUseLatestTransactionsFeed,
} from './helpers/home/homeFeedMock';
import { mockUseGasHistory } from './helpers/home/gasHistorySpreadMock';
import { okSnapshot } from './helpers/home/gasHistoryFixtures';
import { renderHome } from './helpers/home/renderHome';
import { resetPricesForTests } from '@/services/prices';

vi.mock('@/config/chains', () => ({
  getChainInfo: (chainId: number) => {
    if (chainId === 1) return { id: 1, name: 'Ethereum', nativeCurrency: { symbol: 'ETH' } };
    if (chainId === 137) return { id: 137, name: 'Polygon', nativeCurrency: { symbol: 'POL' } };
    return null;
  },
  getChainSymbol: () => 'ETH',
  getChainName: (chainId: number) => (chainId === 1 ? 'Ethereum' : 'Unknown'),
  getChainType: () => 'mainnet',
  isChainSupported: (chainId: number) => chainId === 1 || chainId === 137,
  getSortedChains: () => [{ id: 1, name: 'Ethereum' }],
  ensureBuiltInChainsLoaded: () => Promise.resolve(),
  POPULAR_CHAINS: [
    { id: 1, name: 'Ethereum' },
    { id: 137, name: 'Polygon' },
  ],
}));

describe('Home gas panel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mockUseLatestBlocksFeed.mockReturnValue({ data: undefined, loading: false });
    mockUseLatestTransactionsFeed.mockReturnValue({ data: undefined, loading: false });
  });

  it('renders sparkline, tiers, and the actual block window label', async () => {
    mockUseGasHistory.mockReturnValue({ data: okSnapshot({}), loading: false });

    renderHome('/chain/1');

    expect(await screen.findByText('last 120 blocks · #21,236,800–#21,236,919')).toBeVisible();

    const chart = screen.getByRole('img', { name: /Base fee per gas/ });
    expect(chart.querySelector('path')).toHaveAttribute('d', expect.stringMatching(/^M0\.00,/));

    expect(screen.getByText('12.5 gwei')).toBeVisible();
    expect(screen.getByText('11.25 gwei')).toBeVisible();

    expect(screen.getByText('Slow')).toBeVisible();
    expect(screen.getByText('0.8 gwei')).toBeVisible();
    expect(screen.getByText('Standard')).toBeVisible();
    expect(screen.getByText('1.5 gwei')).toBeVisible();
    expect(screen.getByText('Fast')).toBeVisible();
    expect(screen.getByText('3.2 gwei')).toBeVisible();

    expect(screen.queryByTestId('gas-unavailable')).not.toBeInTheDocument();
    expect(screen.queryByTestId('gas-skeleton')).not.toBeInTheDocument();
  });

  it('keeps the sparkline but marks tiers explicitly absent when rewards are missing', async () => {
    mockUseGasHistory.mockReturnValue({
      data: okSnapshot({ tiers: null, oldestBlock: 100 }),
      loading: false,
    });

    renderHome('/chain/1');

    expect(await screen.findByText('last 120 blocks · #100–#219')).toBeVisible();
    expect(screen.getByRole('img', { name: /Base fee per gas/ })).toBeVisible();
    const panel = screen.getByTestId('gas-panel');
    expect(within(panel).getAllByText('—')).toHaveLength(3);
    expect(screen.getByText('Priority fees not returned by this RPC')).toBeVisible();
    expect(screen.queryByText('0 gwei')).not.toBeInTheDocument();
  });

  it('renders the honest unavailable state for an unsupported method', async () => {
    mockUseGasHistory.mockReturnValue({
      data: { status: 'unavailable', chainId: 1, reason: 'method-not-supported' },
      loading: false,
    });

    renderHome('/chain/1');

    expect(await screen.findByTestId('gas-unavailable')).toHaveTextContent(
      'Gas history unavailable from this RPC — this endpoint does not implement eth_feeHistory.',
    );
    expect(screen.queryByRole('img', { name: /Base fee per gas/ })).not.toBeInTheDocument();
  });

  it('names a dead RPC differently from an unsupported method', async () => {
    mockUseGasHistory.mockReturnValue({
      data: { status: 'unavailable', chainId: 1, reason: 'fetch-failed' },
      loading: false,
    });

    renderHome('/chain/1');

    expect(await screen.findByTestId('gas-unavailable')).toHaveTextContent(
      'Gas history unavailable from this RPC — the fee-history request failed.',
    );
  });

  it('pulses a sparkline-shaped skeleton during the first load', async () => {
    mockUseGasHistory.mockReturnValue({ data: undefined, loading: true });

    renderHome('/chain/1');

    expect(await screen.findByText('Ethereum Explorer')).toBeInTheDocument();
    expect(screen.getByTestId('gas-skeleton')).toBeVisible();
    expect(screen.queryByTestId('gas-unavailable')).not.toBeInTheDocument();
    expect(screen.queryByRole('img', { name: /Base fee per gas/ })).not.toBeInTheDocument();
  });

  it('refuses another chain\'s data while the new chain loads (no flash)', async () => {
    mockUseGasHistory.mockReturnValue({
      data: okSnapshot({ chainId: 1 }),
      loading: true,
    });

    renderHome('/chain/137');

    expect(await screen.findByText('Polygon Explorer')).toBeInTheDocument();
    expect(screen.getByTestId('gas-skeleton')).toBeVisible();
    expect(screen.queryByText('12.5 gwei')).not.toBeInTheDocument();
    expect(screen.queryByRole('img', { name: /Base fee per gas/ })).not.toBeInTheDocument();
  });

  it('renders nothing gas-related on an unsupported chain', async () => {
    renderHome('/chain/999999');

    expect(await screen.findByText(/Chain not supported/)).toBeInTheDocument();
    expect(screen.queryByTestId('gas-panel')).not.toBeInTheDocument();
    expect(screen.queryByTestId('gas-unavailable')).not.toBeInTheDocument();
    expect(mockUseGasHistory).toHaveBeenCalledWith(0);
  });

  it('appends per-tier USD for a plain 21,000-gas transfer when the native coin is priced', async () => {
    resetPricesForTests();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ coins: { 'coingecko:ethereum': { price: 2000 } } }),
      })),
    );
    mockUseGasHistory.mockReturnValue({ data: okSnapshot({}), loading: false });

    try {
      renderHome('/chain/1');

      await screen.findByText('last 120 blocks · #21,236,800–#21,236,919');
      expect(await screen.findByText('$0.56')).toBeInTheDocument();
      expect(screen.getByText('0.8 gwei')).toBeInTheDocument();
      expect(screen.getByText('$0.59')).toBeInTheDocument();
      expect(screen.getByText('1.5 gwei')).toBeInTheDocument();
      expect(screen.getByText('$0.66')).toBeInTheDocument();
      expect(screen.getByText('3.2 gwei')).toBeInTheDocument();
      expect(screen.getAllByTitle(/cost of a plain 21,000-gas transfer/)).toHaveLength(3);
    } finally {
      vi.unstubAllGlobals();
      resetPricesForTests();
    }
  });

  it('renders zero USD nodes when the price fetch fails', async () => {
    resetPricesForTests();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    mockUseGasHistory.mockReturnValue({ data: okSnapshot({}), loading: false });

    try {
      renderHome('/chain/1');

      const panel = await screen.findByTestId('gas-panel');
      await waitFor(() => {
        expect(within(panel).queryByText(/\$/)).not.toBeInTheDocument();
      });
      expect(within(panel).getByText('0.8 gwei')).toBeInTheDocument();
    } finally {
      warn.mockRestore();
      vi.unstubAllGlobals();
      resetPricesForTests();
    }
  });
});
