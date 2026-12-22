import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import './helpers/topNavigationMock';
import './helpers/copyableHashMock';
import './helpers/home/unsupportedChainStateMock';
import { mockUsePendingTransactions } from './helpers/home/txpoolMock';
import { renderAt } from './helpers/testBed';
import PendingPage, {
  analysisSummaryText,
  conflictBadgeTitle,
  pendingSearchSchema,
} from '@/views/Transactions/Pending';
import { analyzeMempool } from '@/util/mempoolAnalysis';
import type { PoolEntry, TxPoolResult } from '@/services/txpool';

vi.mock('@/config/chains', () => ({
  getChainInfo: (chainId: number) =>
    chainId === 1
      ? { id: 1, name: 'Ethereum', nativeCurrency: { symbol: 'ETH', decimals: 18 } }
      : null,
  getChainName: () => 'Ethereum',
}));

const GWEI = 1_000_000_000n;

const CONFLICT_LOWER = '0xabc1111111111111111111111111111111111111';
const CONFLICT_UPPER = '0xABC1111111111111111111111111111111111111';
const OTHER = '0x2222222222222222222222222222222222222222';
const HASH_WIN = `0x${'aa'.repeat(32)}`;
const HASH_LOSE = `0x${'bb'.repeat(32)}`;
const HASH_SOLO = `0x${'cc'.repeat(32)}`;

const shortHash = (hash: string): string => `${hash.slice(0, 10)}...${hash.slice(-8)}`;

const entry = (overrides: Partial<PoolEntry> & { hash: string }): PoolEntry => ({
  from: CONFLICT_LOWER,
  to: OTHER,
  value: 0n,
  nonce: 5,
  account: CONFLICT_LOWER,
  accountNonce: 5,
  ...overrides,
});

const conflictPool = (): PoolEntry[] => [
  entry({
    hash: HASH_WIN,
    maxFeePerGas: 30n * GWEI,
    maxPriorityFeePerGas: 2n * GWEI,
  }),
  entry({ hash: HASH_LOSE, from: CONFLICT_UPPER, gasPrice: 10n * GWEI }),
  entry({ hash: HASH_SOLO, from: OTHER, account: OTHER, nonce: 9, gasPrice: 5n * GWEI }),
];

const okResult = (pending: PoolEntry[], pendingCount = pending.length): TxPoolResult => ({
  status: 'ok',
  chainId: 1,
  pending,
  pendingCount,
  queuedCount: 0,
  truncated: pendingCount > pending.length,
});

const renderPending = (path: string) => renderAt(path, '/chain/:chainId/pending', PendingPage);

describe('pendingSearchSchema (?group=)', () => {
  it('keeps an explicit ?group=1 distinguishable from absence', () => {
    expect(pendingSearchSchema.parse({})).toEqual({});
    expect(pendingSearchSchema.parse({ group: '1' })).toEqual({ group: '1' });
  });

  it('degrades every other value to the flat default instead of throwing', () => {
    for (const invalid of ['0', '2', 'true', 'yes', '']) {
      expect(pendingSearchSchema.parse({ group: invalid })).toEqual({});
    }
  });
});

describe('Pending page — analysis strip', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUsePendingTransactions.mockReturnValue({ data: undefined, loading: false });
  });

  it('summarizes counts, conflict groups, cap quartiles and 1559-only tips', async () => {
    mockUsePendingTransactions.mockReturnValue({
      data: okResult(conflictPool()),
      loading: false,
    });

    renderPending('/chain/1/pending');

    expect(await screen.findByTestId('pending-analysis')).toHaveTextContent(
      '3 pending · 2 accounts · 1 replaceable conflict · fee caps min 5 · p25 5 · median 10 · max 30 gwei · tips (1559 only) p25 2 · median 2 gwei',
    );
    expect(screen.getByTestId('pending-analysis-derivation')).toHaveTextContent(
      'Derived from this node’s current pool snapshot — other nodes may hold a different view.',
    );
  });

  it('says the pool snapshot is empty instead of rendering zero statistics', async () => {
    mockUsePendingTransactions.mockReturnValue({
      data: okResult([]),
      loading: false,
    });

    renderPending('/chain/1/pending');

    expect(await screen.findByTestId('pending-analysis')).toHaveTextContent('Pool snapshot empty');
    expect(screen.getByTestId('pending-analysis-derivation')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Group conflicts' })).toBeDisabled();
  });

  it('discloses in the derivation note when the display cap trimmed the statistics', async () => {
    const many = Array.from({ length: 250 }, (_, i) =>
      entry({
        hash: `0x${String(i).padStart(4, '0')}${'ab'.repeat(30)}`,
        nonce: i,
        accountNonce: i,
      }),
    );
    mockUsePendingTransactions.mockReturnValue({
      data: okResult(many.slice(0, 200), 250),
      loading: false,
    });

    renderPending('/chain/1/pending');

    expect(await screen.findByTestId('pending-analysis-derivation')).toHaveTextContent(
      'Derived from this node’s current pool snapshot (first 200 of 250 entries shown) — other nodes may hold a different view.',
    );
  });

  it('renders no analysis strip for the unsupported state (states stay unmasked)', async () => {
    mockUsePendingTransactions.mockReturnValue({
      data: {
        status: 'unsupported',
        chainId: 1,
        message: 'This RPC does not expose the transaction pool (txpool_* is not supported)',
      },
      loading: false,
    });

    renderPending('/chain/1/pending');

    expect(await screen.findByTestId('pending-unsupported')).toBeInTheDocument();
    expect(screen.queryByTestId('pending-analysis')).not.toBeInTheDocument();
    expect(screen.queryByTestId('pending-analysis-derivation')).not.toBeInTheDocument();
  });
});

describe('Pending page — Replaceable badge', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('badges every conflict member with the size and the current likely winner', async () => {
    mockUsePendingTransactions.mockReturnValue({
      data: okResult(conflictPool()),
      loading: false,
    });

    renderPending('/chain/1/pending');

    await screen.findByTestId('pending-analysis');

    const badges = screen.getAllByTestId('pending-replaceable');
    expect(badges).toHaveLength(2);
    const expectedTitle = `2 transactions compete for this sender and nonce — ${shortHash(HASH_WIN)} currently the likely winner`;
    for (const badge of badges) {
      expect(badge).toHaveAttribute('title', expectedTitle);
      expect(within(badge).getByText('Replaceable')).toBeInTheDocument();
    }

    const soloRow = screen.getByRole('link', { name: shortHash(HASH_SOLO) }).closest('tr');
    expect(soloRow).not.toBeNull();
    expect(
      within(soloRow as HTMLElement).queryByTestId('pending-replaceable'),
    ).not.toBeInTheDocument();
  });
});

describe('Pending page — grouped view (?group=)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUsePendingTransactions.mockReturnValue({
      data: okResult(conflictPool()),
      loading: false,
    });
  });

  it('deep link ?group=1 collapses the conflict under a header, winner first', async () => {
    renderPending('/chain/1/pending?group=1');

    await screen.findByTestId('pending-analysis');

    const table = screen.getByRole('table');
    const groupHeaders = within(table).getAllByTestId('pending-conflict-group');
    expect(groupHeaders).toHaveLength(1);
    expect(groupHeaders[0]).toHaveTextContent(/nonce 5/);
    expect(groupHeaders[0]).toHaveTextContent(/2 competing transactions — likely winner first/);
    expect(groupHeaders[0]).toHaveTextContent(
      `${CONFLICT_LOWER.slice(0, 8)}...${CONFLICT_LOWER.slice(-6)}`,
    );

    const rows = within(table).getAllByRole('row');
    const rowIndexOf = (hash: string): number =>
      rows.findIndex(row => within(row).queryByRole('link', { name: shortHash(hash) }));
    const headerIndex = rows.indexOf(groupHeaders[0].closest('tr') as HTMLElement);
    const winIndex = rowIndexOf(HASH_WIN);
    const loseIndex = rowIndexOf(HASH_LOSE);
    const soloIndex = rowIndexOf(HASH_SOLO);
    expect(headerIndex).toBeLessThan(winIndex);
    expect(winIndex).toBeLessThan(loseIndex);
    expect(loseIndex).toBeLessThan(soloIndex);
    expect(within(table).getAllByTestId('pending-replaceable')).toHaveLength(2);
  });

  it('renders flat (no group headers) without the param and for invalid values', async () => {
    const { unmount } = renderPending('/chain/1/pending');
    await screen.findByTestId('pending-analysis');
    expect(screen.queryByTestId('pending-conflict-group')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Group conflicts' })).toBeInTheDocument();
    unmount();

    renderPending('/chain/1/pending?group=0');
    await screen.findByTestId('pending-analysis');
    expect(screen.queryByTestId('pending-conflict-group')).not.toBeInTheDocument();
  });

  it('toggles the param on and off through the URL (shareable, reversible)', async () => {
    renderPending('/chain/1/pending');

    await screen.findByTestId('pending-analysis');
    expect(screen.getByTestId('search-probe')).toHaveTextContent('');

    fireEvent.click(screen.getByRole('button', { name: 'Group conflicts' }));

    expect(await screen.findByTestId('pending-conflict-group')).toBeInTheDocument();
    expect(screen.getByTestId('search-probe')).toHaveTextContent('group=1');
    expect(screen.getByRole('button', { name: 'Flat list' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Flat list' }));

    await waitFor(() =>
      expect(screen.queryByTestId('pending-conflict-group')).not.toBeInTheDocument(),
    );
    expect(screen.getByTestId('search-probe')).toHaveTextContent('');
    expect(screen.getByRole('button', { name: 'Group conflicts' })).toBeInTheDocument();
  });
});

describe('analysisSummaryText / conflictBadgeTitle (pure)', () => {
  it('pluralizes honestly and names the 1559-only tip scope', () => {
    expect(analysisSummaryText(analyzeMempool(conflictPool()))).toBe(
      '3 pending · 2 accounts · 1 replaceable conflict · fee caps min 5 · p25 5 · median 10 · max 30 gwei · tips (1559 only) p25 2 · median 2 gwei',
    );
  });

  it('returns an empty badge title for unopposed entries', () => {
    const [solo] = analyzeMempool([entry({ hash: HASH_SOLO, nonce: 9 })]).entries;
    expect(conflictBadgeTitle(solo)).toBe('');
  });
});
