import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { renderAt } from './helpers/testBed';
import { mockUseLatestBlocksFeed } from './helpers/homeFeedLiveHeadGapMock';
import { mockUseFinalityHeads } from './helpers/finalityHeadsMock';
import { mockUseLatestBlocks } from './helpers/lists/latestBlocksMock';
import './helpers/topNavigationMock';
import './helpers/copyableHashMock';
import BlocksList from '@/views/Blocks/List';

vi.mock('@/config/chains', async () =>
  (await import('./helpers/chainsConfigMock')).createChainsConfigMock(
    [
      { id: 1, name: 'Ethereum' },
      { id: 11155111, name: 'Sepolia' },
      { id: 137, name: 'Polygon', supported: false },
    ],
    {
      getChainType: (chainId: number) => (chainId === 11155111 ? 'testnet' : 'mainnet'),
    },
  ),
);

vi.mock('@/util/format', async importOriginal => {
  const actual = await importOriginal<typeof import('@/util/format')>();
  return {
    ...actual,
    formatNumber: (n: number) => n.toLocaleString(),
    formatRelativeTime: () => '2 min ago',
  };
});

const makeBlock = (number: number) => ({
  number: String(number),
  hash: `0xhash${number}`,
  timestamp: '2024-01-01T00:00:00Z',
  miner: '0x1234567890abcdef1234567890abcdef12345678',
  gasUsed: '15000000',
  gasLimit: '30000000',
  transactionCount: 150,
});

const renderBlocksList = (path: string) => renderAt(path, '/chain/:chainId/blocks', BlocksList);

describe('BlocksList view', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseLatestBlocks.mockReturnValue({ data: undefined, loading: false, error: undefined });
    mockUseLatestBlocksFeed.mockReturnValue({ data: undefined });
    mockUseFinalityHeads.mockReturnValue({ data: undefined });
  });

  it('renders TopNavigation and page header, querying the head page', async () => {
    renderBlocksList('/chain/1/blocks');

    expect(await screen.findByTestId('top-navigation')).toBeInTheDocument();
    expect(screen.getByText('Blocks')).toBeInTheDocument();
    expect(screen.getByText(/Ethereum/)).toBeInTheDocument();
    expect(screen.queryByText('Testnet')).not.toBeInTheDocument();
    expect(mockUseLatestBlocks).toHaveBeenCalledWith(1, 20, undefined);
  });

  it('displays loading skeleton while the query is in flight', async () => {
    mockUseLatestBlocks.mockReturnValue({ data: undefined, loading: true, error: undefined });
    renderBlocksList('/chain/1/blocks');
    expect((await screen.findAllByTestId('skeleton')).length).toBeGreaterThan(0);
  });

  it('displays blocks after loading', async () => {
    mockUseLatestBlocks.mockReturnValue({
      data: { blocks: [makeBlock(18000001), makeBlock(18000000)], latestBlockNumber: 18000001n },
      loading: false,
      fetching: false,
      error: undefined,
      dataUpdatedAt: 1,
    });
    renderBlocksList('/chain/1/blocks');

    expect(await screen.findByText('18,000,001')).toBeInTheDocument();
    expect(screen.getByText('18,000,000')).toBeInTheDocument();
    expect(screen.getAllByText('150').length).toBe(2);
    expect(screen.getAllByText(/50.0%/).length).toBe(2);
    expect(screen.getAllByText('2 min ago').length).toBe(2);
    expect(screen.getByText('18,000,001').closest('a')?.getAttribute('href')).toBe(
      '/chain/1/block/18000001',
    );
    expect(screen.getAllByText('0x123456...345678').length).toBe(2);
  });

  it('displays error state when the query fails', async () => {
    mockUseLatestBlocks.mockReturnValue({
      data: undefined,
      loading: false,
      error: new Error('Failed to get blocks'),
      refetch: vi.fn(),
    });
    renderBlocksList('/chain/1/blocks');

    expect(await screen.findByText(/Failed to get blocks/)).toBeInTheDocument();
    expect(screen.getByText('Retry')).toBeInTheDocument();
  });

  it('shows empty state when the head page is empty', async () => {
    mockUseLatestBlocks.mockReturnValue({
      data: { blocks: [], latestBlockNumber: 18000001n },
      loading: false,
      fetching: false,
      error: undefined,
      dataUpdatedAt: 1,
    });
    renderBlocksList('/chain/1/blocks');

    expect(await screen.findByText('No blocks found')).toBeInTheDocument();
  });

  it('renders the unsupported-chain state with recovery CTAs for an invalid chain', async () => {
    renderBlocksList('/chain/999/blocks');

    expect(await screen.findByText(/Chain not supported/)).toBeInTheDocument();
    expect(screen.getByText(/chain ID 999/)).toBeInTheDocument();
    expect(screen.queryByText(/Unsupported chain ID/)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to Mainnet' })).toHaveAttribute('href', '/chain/1');
    expect(screen.getByRole('heading', { name: 'Open a supported chain' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Polygon/ })).toHaveAttribute('href', '/chain/137');
  });

  it('paginates via the beforeBlock cursor computed from the head page, with ?page= in the URL', async () => {
    const twenty = Array.from({ length: 20 }, (_, i) => makeBlock(18000001 - i));
    mockUseLatestBlocks.mockReturnValue({
      data: { blocks: twenty, latestBlockNumber: 18000001n },
      loading: false,
      fetching: false,
      error: undefined,
      dataUpdatedAt: 1,
    });
    renderBlocksList('/chain/1/blocks');

    expect(await screen.findByText(/Page 1/)).toBeInTheDocument();
    expect(screen.getByText('Newer')).toBeDisabled();
    expect(screen.getByText('Older')).not.toBeDisabled();
    expect(screen.getByTestId('search-probe').textContent).toBe('');

    fireEvent.click(screen.getByText('Older'));
    await waitFor(() => expect(mockUseLatestBlocks).toHaveBeenLastCalledWith(1, 20, 17999982n));
    await waitFor(() => expect(screen.getByTestId('search-probe').textContent).toBe('page=2'));
    expect(await screen.findByText(/Page 2/)).toBeInTheDocument();

    fireEvent.click(screen.getByText('Newer'));
    await waitFor(() => expect(screen.getByTestId('search-probe').textContent).toBe('page=1'));
  });

  it('renders a ?page=2 deep link at page 2 without walking there first', async () => {
    mockUseLatestBlocks.mockReturnValue({
      data: {
        blocks: Array.from({ length: 20 }, (_, i) => makeBlock(17999981 - i)),
        latestBlockNumber: 18000001n,
      },
      loading: false,
      fetching: false,
      error: undefined,
      dataUpdatedAt: 1,
    });
    renderBlocksList('/chain/1/blocks?page=2');

    expect(await screen.findByText(/Page 2/)).toBeInTheDocument();
    await waitFor(() => expect(mockUseLatestBlocks).toHaveBeenLastCalledWith(1, 20, 17999982n));
    expect(screen.getByTestId('search-probe').textContent).toBe('page=2');
  });

  it('freezes the pagination anchor while the head advances; Refresh re-anchors', async () => {
    let head = 18000001n;
    let tick = 1;
    const refetch = vi.fn();
    mockUseLatestBlocks.mockImplementation(() => ({
      data: {
        blocks: Array.from({ length: 20 }, (_, i) => makeBlock(Number(head) - i)),
        latestBlockNumber: head,
      },
      loading: false,
      fetching: false,
      error: undefined,
      refetch,
      dataUpdatedAt: tick,
    }));
    renderBlocksList('/chain/1/blocks');

    expect(await screen.findByText(/Page 1/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '↻ Refresh' })).toBeInTheDocument();

    head = 18000011n;
    tick = 2;
    fireEvent.click(screen.getByText('Older'));
    await waitFor(() => expect(mockUseLatestBlocks).toHaveBeenLastCalledWith(1, 20, 17999982n));

    tick = 3;
    fireEvent.click(screen.getByRole('button', { name: '↻ Refresh' }));
    await waitFor(() => expect(mockUseLatestBlocks).toHaveBeenLastCalledWith(1, 20, 18000012n));
    expect(refetch).toHaveBeenCalled();
    expect(await screen.findByText(/Page 1/)).toBeInTheDocument();
  });

  it('shows a Testnet badge in the header for a testnet chain', async () => {
    mockUseLatestBlocks.mockReturnValue({
      data: { blocks: [makeBlock(1)], latestBlockNumber: 1n },
      loading: false,
      fetching: false,
      error: undefined,
      dataUpdatedAt: 1,
    });
    renderBlocksList('/chain/11155111/blocks');

    expect(await screen.findByText('Testnet')).toBeInTheDocument();
    expect(screen.getByText(/Sepolia/)).toBeInTheDocument();
  });

  it('flags stale data when the polled live head passes the frozen anchor', async () => {
    let head = 18000001n;
    let tick = 1;
    const refetch = vi.fn();
    mockUseLatestBlocks.mockImplementation(() => ({
      data: {
        blocks: Array.from({ length: 20 }, (_, i) => makeBlock(Number(head) - i)),
        latestBlockNumber: head,
      },
      loading: false,
      fetching: false,
      error: undefined,
      refetch,
      dataUpdatedAt: tick,
    }));
    mockUseLatestBlocksFeed.mockReturnValue({ data: { latestBlockNumber: 18000011n } });
    renderBlocksList('/chain/1/blocks');

    expect(await screen.findByText(/10 new blocks/)).toBeInTheDocument();
    expect(screen.getByText(/Latest block: 18,000,001/)).toBeInTheDocument();

    head = 18000011n;
    tick = 2;
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(refetch).toHaveBeenCalled();
    await waitFor(() => expect(screen.getByText(/Latest block: 18,000,011/)).toBeInTheDocument());
    await waitFor(() => expect(screen.queryByText(/new blocks/)).not.toBeInTheDocument());
  });

  it('renders no staleness hint while the live head matches the anchor', async () => {
    mockUseLatestBlocks.mockReturnValue({
      data: { blocks: [makeBlock(100)], latestBlockNumber: 100n },
      loading: false,
      fetching: false,
      error: undefined,
      dataUpdatedAt: 1,
    });
    mockUseLatestBlocksFeed.mockReturnValue({ data: { latestBlockNumber: 100n } });
    renderBlocksList('/chain/1/blocks');

    expect(await screen.findByText('100')).toBeInTheDocument();
    expect(screen.queryByText(/new blocks/)).not.toBeInTheDocument();
  });

  it('disables Older with a Reached genesis note when the page ends at block 0', async () => {
    mockUseLatestBlocks.mockReturnValue({
      data: {
        blocks: Array.from({ length: 20 }, (_, i) => makeBlock(19 - i)),
        latestBlockNumber: 19n,
      },
      loading: false,
      fetching: false,
      error: undefined,
      dataUpdatedAt: 1,
    });
    renderBlocksList('/chain/1/blocks');

    expect(await screen.findByText(/Reached genesis/)).toBeInTheDocument();
    expect(screen.getByText('Older')).toBeDisabled();
    expect(screen.getByText('Newer')).toBeDisabled();
  });

  it('keeps Older enabled just above genesis and walks onto the genesis row page', async () => {
    mockUseLatestBlocks.mockImplementation((...args: unknown[]) => {
      const beforeBlock = args[2] as bigint | undefined;
      const top = beforeBlock === undefined ? 25n : beforeBlock - 1n;
      const numbers = Array.from({ length: 20 }, (_, i) => Number(top) - i).filter(n => n >= 0);
      return {
        data: { blocks: numbers.map(makeBlock), latestBlockNumber: 25n },
        loading: false,
        fetching: false,
        error: undefined,
        dataUpdatedAt: 1,
      };
    });
    renderBlocksList('/chain/1/blocks');

    expect(await screen.findByText(/Page 1/)).toBeInTheDocument();
    expect(screen.getByText('Older')).not.toBeDisabled();
    fireEvent.click(screen.getByText('Older'));

    await waitFor(() => expect(screen.getByText(/Reached genesis/)).toBeInTheDocument());
    expect(screen.getByText('Older')).toBeDisabled();
    expect(mockUseLatestBlocks).toHaveBeenLastCalledWith(1, 20, 6n);
  });

  it('renders no finality badges while the heads are unknown', async () => {
    const blocksData = {
      data: {
        blocks: [makeBlock(18000001), makeBlock(18000000)],
        latestBlockNumber: 18000001n,
      },
      loading: false,
      fetching: false,
      error: undefined,
      dataUpdatedAt: 1,
    };

    mockUseLatestBlocks.mockReturnValue(blocksData);
    mockUseFinalityHeads.mockReturnValue({ data: undefined });
    const stillLoading = renderBlocksList('/chain/1/blocks');
    expect(await stillLoading.findByText('18,000,001')).toBeInTheDocument();
    expect(stillLoading.queryByText('Safe')).not.toBeInTheDocument();
    expect(stillLoading.queryByText('Finalized')).not.toBeInTheDocument();
    stillLoading.unmount();

    mockUseFinalityHeads.mockReturnValue({ data: {} });
    const noTags = renderBlocksList('/chain/1/blocks');
    expect(await noTags.findByText('18,000,001')).toBeInTheDocument();
    expect(noTags.queryByText('Safe')).not.toBeInTheDocument();
    expect(noTags.queryByText('Finalized')).not.toBeInTheDocument();
  });

  it('labels rows Finalized/Safe from the known heads with both boundaries pinned', async () => {
    mockUseFinalityHeads.mockReturnValue({ data: { safe: 17_999_999, finalized: 17_999_998 } });
    mockUseLatestBlocks.mockReturnValue({
      data: {
        blocks: [
          makeBlock(18_000_000),
          makeBlock(17_999_999),
          makeBlock(17_999_998),
          makeBlock(17_999_997),
        ],
        latestBlockNumber: 18_000_000n,
      },
      loading: false,
      fetching: false,
      error: undefined,
      dataUpdatedAt: 1,
    });
    renderBlocksList('/chain/1/blocks');

    expect(await screen.findByText('17,999,997')).toBeInTheDocument();
    const rowOf = (label: string) => screen.getByText(label).closest('tr');
    expect(within(rowOf('18,000,000') as HTMLElement).queryByText('Safe')).not.toBeInTheDocument();
    expect(
      within(rowOf('18,000,000') as HTMLElement).queryByText('Finalized'),
    ).not.toBeInTheDocument();
    expect(within(rowOf('17,999,999') as HTMLElement).getByText('Safe')).toBeInTheDocument();
    expect(
      within(rowOf('17,999,999') as HTMLElement).queryByText('Finalized'),
    ).not.toBeInTheDocument();
    expect(within(rowOf('17,999,998') as HTMLElement).getByText('Finalized')).toBeInTheDocument();
    expect(within(rowOf('17,999,997') as HTMLElement).getByText('Finalized')).toBeInTheDocument();
  });
});
