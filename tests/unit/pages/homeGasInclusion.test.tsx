import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import './helpers/topNavigationMock';
import './helpers/home/chainConfigMock';
import './helpers/home/formatRelativeTimeMock';
import {
  mockUseLatestBlocksFeed,
  mockUseLatestTransactionsFeed,
} from './helpers/home/homeFeedMock';
import { mockUseGasHistory } from './helpers/home/gasHistorySpreadMock';
import { okSnapshot } from './helpers/home/gasHistoryFixtures';
import { renderHome } from './helpers/home/renderHome';

vi.mock('@/services/prices', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/prices')>();
  return { ...actual, useNativeUsdPrice: () => null };
});

describe('Home gas panel inclusion estimates', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mockUseLatestBlocksFeed.mockReturnValue({ data: undefined, loading: false });
    mockUseLatestTransactionsFeed.mockReturnValue({ data: undefined, loading: false });
  });

  it('appends a per-tier "~N blocks (est.)" chip and one caveat line to a healthy feed', async () => {
    mockUseGasHistory.mockReturnValue({ data: okSnapshot(), loading: false });

    renderHome();

    const panel = await screen.findByTestId('gas-panel');
    expect(within(panel).getByText('0.8 gwei')).toBeVisible();
    expect(within(panel).getByText('1.5 gwei')).toBeVisible();
    expect(within(panel).getByText('3.2 gwei')).toBeVisible();

    expect(within(panel).getByText('~5 blocks (est.)')).toBeVisible();
    expect(within(panel).getByText('~2 blocks (est.)')).toBeVisible();
    expect(within(panel).getByText('~1 block (est.)')).toBeVisible();

    expect(within(panel).getByTestId('gas-inclusion-note')).toHaveTextContent(
      'Inclusion estimates from the paid tips of the last 10 sampled blocks — never a promise',
    );
  });

  it('renders no chip for a tier whose sample gives no basis, and reports the usable count', async () => {
    mockUseGasHistory.mockReturnValue({
      data: okSnapshot({
        inclusion: { sampleBlocks: 7, slow: undefined, standard: 2, fast: 1 },
      }),
      loading: false,
    });

    renderHome();

    const panel = await screen.findByTestId('gas-panel');
    expect(within(panel).queryByTestId('gas-inclusion-slow')).not.toBeInTheDocument();
    expect(within(panel).getByText('~2 blocks (est.)')).toBeVisible();
    expect(within(panel).getByText('~1 block (est.)')).toBeVisible();
    expect(within(panel).getByTestId('gas-inclusion-note')).toHaveTextContent(
      'Inclusion estimates from the paid tips of the last 7 sampled blocks — never a promise',
    );
  });

  it('renders no estimates and no caveat when the RPC returned no rewards', async () => {
    mockUseGasHistory.mockReturnValue({
      data: okSnapshot({ tiers: null, inclusion: null }),
      loading: false,
    });

    renderHome();

    const panel = await screen.findByTestId('gas-panel');
    expect(within(panel).queryByText(/blocks \(est\.\)/)).not.toBeInTheDocument();
    expect(within(panel).queryByTestId('gas-inclusion-note')).not.toBeInTheDocument();
    expect(within(panel).getByText('Priority fees not returned by this RPC')).toBeVisible();
  });

  it('keeps the unavailable states estimate-free with their existing copy', async () => {
    mockUseGasHistory.mockReturnValue({
      data: { status: 'unavailable', chainId: 1, reason: 'method-not-supported' },
      loading: false,
    });

    renderHome();

    expect(await screen.findByTestId('gas-unavailable')).toHaveTextContent(
      'Gas history unavailable from this RPC — this endpoint does not implement eth_feeHistory.',
    );
    expect(screen.queryByText(/blocks \(est\.\)/)).not.toBeInTheDocument();
    expect(screen.queryByTestId('gas-inclusion-note')).not.toBeInTheDocument();
  });
});
