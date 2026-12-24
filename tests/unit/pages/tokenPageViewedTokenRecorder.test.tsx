import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import './helpers/topNavigationMock';
import './helpers/mainnetChainsMock';
import './helpers/badgeVariantMock';
import { renderAtRoutes } from './helpers/renderAtRoutes';
import { getAddress } from 'viem';
import '@testing-library/jest-dom/vitest';
import TokenPage from '@/views/Token';
import { readViewedTokens } from '@/services/tokenDirectory';
import type { TokenOverviewReads } from '@/services/tokenMetadata';

vi.mock('@/services/metadataPacks', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/metadataPacks')>();
  return {
    ...actual,
    useMetadataPacks: () => ({ data: undefined, loading: false, error: undefined }),
  };
});

const TEST_ADDRESS = `0x${'a1'.repeat(20)}`;
const TEST_CHECKSUMMED = getAddress(TEST_ADDRESS);

type RecorderMocks = {
  contractCode: string | undefined;
  reads: TokenOverviewReads | undefined;
  settled: boolean;
};

const mocks = vi.hoisted<RecorderMocks>(() => ({
  contractCode: '0x608060405234801561000f57600080fd5b50',
  reads: {
    name: 'Mock Token',
    symbol: 'MCK',
    decimals: 18,
    totalSupply: 1_000n,
  },
  settled: true,
}));

vi.mock('@/services/addressRealTime', () => ({
  useContractCode: () => ({
    data: mocks.contractCode,
    loading: false,
    fetching: false,
    error: undefined,
  }),
}));

vi.mock('@/services/tokenMetadata', () => ({
  useTokenOverviewProbe: (_chainId: number, _token: string, enabled: boolean) =>
    enabled ? { reads: mocks.reads, settled: mocks.settled } : { reads: undefined, settled: false },
  useTokenOverview: (_chainId: number, _token: string, enabled: boolean) => {
    if (!enabled) return undefined;
    return mocks.reads;
  },
}));

vi.mock('@/services/tokenTransfers', () => ({
  useTokenTransfers: () => ({
    data: undefined,
    loading: true,
    fetching: false,
    error: undefined,
    refetch: () => undefined,
  }),
  requestTokenTransfersRefresh: () => undefined,
}));

vi.mock('@/services/contracts', () => ({
  useContractSource: () => ({
    data: {
      found: true,
      contractSource: { verificationStatus: 'unverified', abi: '[]' },
    },
    loading: false,
    fetching: false,
    error: undefined,
    refetch: () => undefined,
  }),
}));

vi.mock('@/util/realTimeData', () => ({
  createRpcClient: vi.fn(async () => ({
    readContract: async () => 'MCK',
  })),
}));

vi.mock('@/services/prices', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/prices')>();
  return {
    ...actual,
    useTokenUsdPrice: () => null,
    usePriceHistory: () => undefined,
  };
});

const renderPage = (path = `/chain/1/token/${TEST_ADDRESS}`) =>
  renderAtRoutes(path, [
    { path: '/chain/:chainId/token/:address', component: () => Promise.resolve(TokenPage) },
  ]);

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  mocks.contractCode = '0x608060405234801561000f57600080fd5b50';
  mocks.reads = {
    name: 'Mock Token',
    symbol: 'MCK',
    decimals: 18,
    totalSupply: 1_000n,
  };
  mocks.settled = true;
});

describe('Token page — viewed-token recorder wiring', () => {
  it('records the opened token checksummed with its resolved hints', async () => {
    renderPage();

    expect(await screen.findByText('Token Overview')).toBeInTheDocument();

    await waitFor(() => {
      expect(readViewedTokens(1)).toHaveLength(1);
    });
    const [entry] = readViewedTokens(1);
    expect(entry.address).toBe(TEST_CHECKSUMMED);
    expect(entry.symbol).toBe('MCK');
    expect(entry.name).toBe('Mock Token');
    expect(typeof entry.firstSeen).toBe('string');
  });

  it('performs no write for a settled not-a-token contract', async () => {
    mocks.reads = { name: null, symbol: null, decimals: null, totalSupply: null };

    renderPage();

    expect(await screen.findByText(/not a token/i)).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText(/not a token/i)).toBeInTheDocument();
    });
    expect(readViewedTokens(1)).toEqual([]);
    expect(localStorage.getItem('be:viewedTokens:1')).toBeNull();
  });
});
