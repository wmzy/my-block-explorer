import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { renderAt } from './helpers/testBed';
import { mockUseLatestTransactions } from './helpers/lists/latestTransactionsMock';
import './helpers/topNavigationMock';
import './helpers/copyableHashMock';

import TransactionsList from '@/views/Transactions/List';
import { shortAddress } from '@/components/ui/EnsInline';

vi.mock('@/config/chains', () => ({
  getChainInfo: (chainId: number) =>
    chainId === 1 ? { id: 1, name: 'Ethereum', nativeCurrency: { symbol: 'ETH' } } : null,
  getChainName: () => 'Ethereum',
  getChainSymbol: () => 'ETH',
  isChainSupported: (chainId: number) => chainId === 1,
  POPULAR_CHAINS: [
    { id: 1, name: 'Ethereum' },
    { id: 137, name: 'Polygon' },
  ],
  getSortedChains: () => [{ id: 1, name: 'Ethereum' }],
}));

vi.mock('@/util/format', async importOriginal => {
  const actual = await importOriginal<typeof import('@/util/format')>();
  return { ...actual, formatRelativeTime: () => '5 min ago' };
});

vi.mock('@/services/homeFeed', () => ({
  useLatestBlocksFeed: () => ({ data: undefined }),
  useLiveHeadGap: () => ({ liveHead: null, newBlockCount: null }),
}));

const NAMED = '0x1111111111111111111111111111111111111111';
const PLAIN = '0x2222222222222222222222222222222222222222';

const mockUseEnsName = vi.fn((address: string | undefined, _chainId?: number) =>
  address === NAMED ? { data: 'vitalik.eth', loading: false } : { data: null, loading: false },
);

vi.mock('@/services/ens', () => ({
  useEnsName: (...args: unknown[]) =>
    mockUseEnsName(...(args as [string | undefined, number | undefined])),
}));

type TxStub = {
  hash: string;
  blockNumber: string;
  fromAddress: string;
  toAddress: string;
  value: string;
  status: number;
  timestamp?: string;
};

const makeTx = (overrides: Partial<TxStub> = {}): TxStub => ({
  hash: `0xtx${Math.random().toString(16).slice(2).padEnd(10, '0')}`,
  blockNumber: '18000001',
  fromAddress: PLAIN,
  toAddress: PLAIN,
  value: '1000000000000000000',
  status: 1,
  timestamp: '2024-01-01T00:00:00Z',
  ...overrides,
});

const rowAddress = (i: number) => `0x${(i + 1).toString(16).padStart(40, '0')}`;

const renderTransactionsList = () =>
  renderAt('/chain/1/transactions', '/chain/:chainId/transactions', TransactionsList);

describe('TransactionsList ENS cells', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseLatestTransactions.mockReturnValue({
      data: undefined,
      loading: false,
      error: undefined,
    });
  });

  it('shows a resolved name in place of the address while both link targets stay the address route', async () => {
    mockUseLatestTransactions.mockReturnValue({
      data: {
        transactions: [
          makeTx({ fromAddress: NAMED, toAddress: PLAIN }),
          makeTx({ fromAddress: PLAIN, toAddress: NAMED }),
        ],
        latestBlockNumber: 18000001n,
      },
      loading: false,
      error: undefined,
    });
    renderTransactionsList();

    const namedLinks = await screen.findAllByRole('link', { name: 'vitalik.eth' });
    expect(namedLinks).toHaveLength(2);
    for (const link of namedLinks) {
      expect(link).toHaveAttribute('href', `/chain/1/address/${NAMED}`);
      expect(link).toHaveAttribute('title', NAMED);
    }

    const plainLinks = screen.getAllByRole('link', { name: shortAddress(PLAIN) });
    expect(plainLinks).toHaveLength(2);
    for (const link of plainLinks) {
      expect(link).toHaveAttribute('href', `/chain/1/address/${PLAIN}`);
    }
  });

  it('bounds resolution to the first 25 rows of the page', async () => {
    const rows = Array.from({ length: 30 }, (_, i) =>
      makeTx({ fromAddress: rowAddress(i * 2), toAddress: rowAddress(i * 2 + 1) }),
    );
    mockUseLatestTransactions.mockReturnValue({
      data: { transactions: rows, latestBlockNumber: 18000001n },
      loading: false,
      error: undefined,
    });
    renderTransactionsList();

    expect((await screen.findAllByText('Success')).length).toBe(30);
    const requested = new Set(mockUseEnsName.mock.calls.map(([address]) => address));
    expect(requested.size).toBe(50);
    expect(requested.has(rowAddress(24 * 2))).toBe(true);
    expect(requested.has(rowAddress(24 * 2 + 1))).toBe(true);
    expect(requested.has(rowAddress(25 * 2))).toBe(false);
    expect(requested.has(rowAddress(25 * 2 + 1))).toBe(false);
    const boundedFrom = screen.getAllByRole('link', { name: shortAddress(rowAddress(25 * 2)) });
    expect(boundedFrom).toHaveLength(1);
    expect(boundedFrom[0]).toHaveAttribute('href', `/chain/1/address/${rowAddress(25 * 2)}`);
  });

  it('keeps the plain rendering for contract-creation rows and never resolves an empty recipient', async () => {
    mockUseLatestTransactions.mockReturnValue({
      data: {
        transactions: [makeTx({ fromAddress: PLAIN, toAddress: '' })],
        latestBlockNumber: 18000001n,
      },
      loading: false,
      error: undefined,
    });
    renderTransactionsList();

    expect(await screen.findByText('N/A')).toBeInTheDocument();
    expect(screen.getByText('N/A').closest('a')?.getAttribute('href')).toBe('/chain/1/address/');
    expect(mockUseEnsName.mock.calls.some(([address]) => !address)).toBe(false);
    expect(mockUseEnsName).toHaveBeenCalledWith(PLAIN, 1);
  });
});
