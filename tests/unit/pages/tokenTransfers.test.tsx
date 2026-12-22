import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useState, type ReactNode } from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import {
  MemoryRouter,
  View,
  createRoutes,
  useMatched,
  useSearchParams,
} from '@native-router/react';
import { navigate } from '@native-router/core';
import { getAddress } from 'viem';
import '@testing-library/jest-dom/vitest';
import TokenTransfers from '@/views/Address/TokenTransfers';
import type { TokenTransfer, TokenTransferPage } from '@/services/tokenTransfers';

const mocks = vi.hoisted(() => {
  const chainId = 1;
  const holder = '0x1234567890abcdef1234567890abcdef12345678';
  const counterparty = '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';
  const tokenErc20 = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  const tokenErc721 = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
  const tokenUnknown = '0xcccccccccccccccccccccccccccccccccccccccc';
  const transfers: TokenTransfer[] = [
    {
      txHash: `0x${'11'.repeat(32)}`,
      blockNumber: 18_000_004,
      logIndex: 0,
      token: tokenErc20,
      standard: 'erc20-or-erc721',
      logStandard: 'erc20',
      from: counterparty,
      to: holder,
      value: '1500000000000000000',
      direction: 'in',
    },
    {
      txHash: `0x${'22'.repeat(32)}`,
      blockNumber: 18_000_003,
      logIndex: 1,
      token: tokenErc721,
      standard: 'erc20-or-erc721',
      logStandard: 'erc721',
      from: holder,
      to: counterparty,
      value: '77',
      direction: 'out',
    },
    {
      txHash: `0x${'33'.repeat(32)}`,
      blockNumber: 18_000_002,
      logIndex: 2,
      token: tokenUnknown,
      standard: 'erc20-or-erc721',
      logStandard: 'erc20',
      from: counterparty,
      to: holder,
      value: '999',
      direction: 'in',
    },
    {
      txHash: `0x${'44'.repeat(32)}`,
      blockNumber: 18_000_001,
      logIndex: 3,
      token: tokenErc20,
      standard: 'erc1155-single',
      logStandard: 'erc1155',
      from: holder,
      to: counterparty,
      value: '3',
      tokenIds: ['5'],
      amounts: ['3'],
      direction: 'out',
    },
    {
      txHash: `0x${'55'.repeat(32)}`,
      blockNumber: 18_000_000,
      logIndex: 4,
      token: tokenErc20,
      standard: 'erc1155-batch',
      logStandard: 'erc1155',
      from: counterparty,
      to: holder,
      value: '3',
      tokenIds: ['1', '2', '9'],
      amounts: ['1', '1', '2'],
      direction: 'in',
    },
  ];
  const page: TokenTransferPage = {
    transfers,
    nextCursor: String(transfers.length),
    coverage: 'partial',
    windowBlocks: 50_000,
  };
  const deepWindow = 200_000;
  const deepPage: TokenTransferPage = {
    transfers,
    nextCursor: String(transfers.length),
    coverage: 'partial',
    windowBlocks: deepWindow,
  };
  return {
    chainId,
    holder,
    counterparty,
    tokenErc20,
    tokenErc721,
    tokenUnknown,
    transfers,
    page,
    deepWindow,
    deepPage,
    emptyData: false,
    loading: false,
    error: undefined as Error | undefined,
    refetch: () => undefined,
    requestRefresh: () => undefined,
    isContract: false,
    queryArgs: [] as unknown[],
    detection: 'none',
    modeTag: undefined as 'token' | 'participant' | undefined,
  };
});

vi.mock('@/services/tokenTransfers', () => ({
  useTokenTransfers: (...args: unknown[]) => {
    mocks.queryArgs = args;
    const page = args[4] === mocks.deepWindow ? mocks.deepPage : mocks.page;
    return {
      data: mocks.emptyData ? undefined : { ...page, mode: mocks.modeTag },
      loading: mocks.loading,
      fetching: false,
      error: mocks.error,
      refetch: mocks.refetch,
    };
  },
  requestTokenTransfersRefresh: () => mocks.requestRefresh(),
}));

vi.mock('@/services/tokenMetadata', () => ({
  useTokenOverview: (_chainId: number, _token: string, enabled: boolean) => {
    if (!enabled || mocks.detection === 'none') return undefined;
    if (mocks.detection === 'token') {
      return { name: 'Mock Token', symbol: 'MCK', decimals: 18, totalSupply: 1_000n };
    }
    return { name: null, symbol: null, decimals: null, totalSupply: null };
  },
}));

vi.mock('@/util/realTimeData', () => ({
  createRpcClient: vi.fn(async () => ({
    readContract: async (call: { address: string; functionName: string }) => {
      if (call.address === mocks.tokenErc20) {
        if (call.functionName === 'symbol') return 'TKN';
        return 18;
      }
      if (call.address === mocks.tokenErc721) {
        if (call.functionName === 'symbol') return 'PUNK';
        throw new Error('execution reverted');
      }
      throw new Error('execution reverted');
    },
  })),
}));

vi.mock('@/components/ui/Badge', () => ({
  Badge: ({ variant = 'default', children }: { variant?: string; children: ReactNode }) => (
    <span data-variant={variant}>{children}</span>
  ),
}));

function TokenTransfersHost() {
  return (
    <TokenTransfers chainId={mocks.chainId} address={mocks.holder} isContract={mocks.isContract} />
  );
}

function RefreshSignalHost() {
  const [signal, setSignal] = useState(0);
  return (
    <>
      <button type="button" onClick={() => setSignal(s => s + 1)}>
        bump refresh signal
      </button>
      <TokenTransfers
        chainId={mocks.chainId}
        address={mocks.holder}
        isContract={mocks.isContract}
        refreshSignal={signal}
      />
    </>
  );
}

const routes = createRoutes([{ path: '/', component: () => Promise.resolve(TokenTransfersHost) }]);

const signalRoutes = createRoutes([
  { path: '/', component: () => Promise.resolve(RefreshSignalHost) },
]);

const NEXT_ADDRESS = '0xdef8888888888888888888888888888888888888';
function AddressParamHost() {
  const { params, router } = useMatched();
  return (
    <>
      <TokenTransfers chainId={mocks.chainId} address={params.address ?? ''} />
      <button
        type="button"
        onClick={() => {
          void navigate(router, `/${NEXT_ADDRESS}`).catch(() => undefined);
        }}
      >
        go next address
      </button>
    </>
  );
}

const addressRoutes = createRoutes([
  { path: '/:address', component: () => Promise.resolve(AddressParamHost) },
]);

function SearchProbe() {
  const [params] = useSearchParams();
  return <div data-testid="search-probe">{params.toString()}</div>;
}

type LegacyPageInput = Omit<TokenTransferPage, 'coverage' | 'windowBlocks'>;
const legacyPage = (page: LegacyPageInput): TokenTransferPage => page as TokenTransferPage;

const renderTab = (path = '/') =>
  render(
    <MemoryRouter routes={routes} initialEntries={[path]}>
      <SearchProbe />
      <View />
    </MemoryRouter>,
  );

const renderSignalHost = () =>
  render(
    <MemoryRouter routes={signalRoutes} initialEntries={['/']}>
      <View />
    </MemoryRouter>,
  );

const renderAddressRoute = (path: string) =>
  render(
    <MemoryRouter routes={addressRoutes} initialEntries={[path]}>
      <SearchProbe />
      <View />
    </MemoryRouter>,
  );

describe('TokenTransfers tab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.page = {
      transfers: mocks.transfers,
      nextCursor: String(mocks.transfers.length),
      coverage: 'partial',
      windowBlocks: 50_000,
    };
    mocks.deepWindow = 200_000;
    mocks.deepPage = {
      transfers: mocks.transfers,
      nextCursor: String(mocks.transfers.length),
      coverage: 'partial',
      windowBlocks: mocks.deepWindow,
    };
    mocks.loading = false;
    mocks.emptyData = false;
    mocks.error = undefined;
    mocks.isContract = false;
    mocks.queryArgs = [];
    mocks.detection = 'none';
    mocks.modeTag = undefined;
  });

  it('renders the transfer rows with hash and block links', async () => {
    renderTab();

    expect(await screen.findByRole('columnheader', { name: 'Amount' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Age' })).toBeInTheDocument();

    const hashLink = screen.getByText('0x11111111...11111111').closest('a');
    expect(hashLink?.getAttribute('href')).toBe(`/chain/1/tx/0x${'11'.repeat(32)}`);

    const blockLink = screen.getByText('18,000,004').closest('a');
    expect(blockLink?.getAttribute('href')).toBe('/chain/1/block/18000004');

    const fromLinks = screen
      .getAllByText('0xeeeeee...eeeeee')
      .map(el => el.closest('a')?.getAttribute('href'));
    expect(fromLinks).toContain(`/chain/1/address/${mocks.counterparty}`);
  });

  it('renders IN/OUT badges from the backend direction field with success/error variants', async () => {
    renderTab();

    await screen.findByRole('columnheader', { name: 'Amount' });
    const ins = await screen.getAllByText('IN');
    const outs = screen.getAllByText('OUT');
    expect(ins.length).toBeGreaterThan(0);
    expect(outs.length).toBeGreaterThan(0);
    for (const badge of ins) expect(badge).toHaveAttribute('data-variant', 'success');
    for (const badge of outs) expect(badge).toHaveAttribute('data-variant', 'error');
  });

  it('labels a self-transfer SELF, never the collapsed OUT tag the backend sends', async () => {
    mocks.page = {
      transfers: [
        {
          ...mocks.transfers[0],
          from: mocks.holder,
          to: mocks.holder,
          direction: 'out',
        },
      ],
      nextCursor: null,
      coverage: 'partial',
      windowBlocks: 50_000,
    };

    renderTab();

    expect(await screen.findByText('SELF')).toBeInTheDocument();
    expect(screen.queryByText('OUT')).not.toBeInTheDocument();
    expect(screen.queryByText('IN')).not.toBeInTheDocument();
  });

  it('shows a formatted amount + symbol for a known ERC-20 token', async () => {
    renderTab();

    expect(await screen.findByText('1.5 TKN')).toBeInTheDocument();
    expect(screen.getByText('ERC-20', { selector: 'span' })).toBeInTheDocument();
    expect(screen.getByText('TKN').closest('a')?.getAttribute('href')).toBe(
      `/chain/1/contract/${mocks.tokenErc20}`,
    );
  });

  it('shows Token ID for an ERC-721 (decimals reverts, symbol resolves)', async () => {
    renderTab();

    expect(await screen.findByText(/Token ID 77/)).toBeInTheDocument();
    expect(screen.getByText('ERC-721', { selector: 'span' })).toBeInTheDocument();
  });

  it('falls back to the raw value + shortened token address when metadata is unreadable', async () => {
    renderTab();

    expect(await screen.findByText('999')).toBeInTheDocument();
    expect(screen.getAllByText('0xcccccc...cccccc').length).toBeGreaterThan(0);
    expect(screen.getByText('ERC-20/721')).toBeInTheDocument();
  });

  it('renders ERC-1155 single and batch amounts from the log payload', async () => {
    renderTab();

    expect(await screen.findByText('ID 5 × 3')).toBeInTheDocument();
    expect(screen.getByText('ID 1 +2 more')).toBeInTheDocument();
    expect(screen.getByText('ERC-1155', { selector: 'span' })).toBeInTheDocument();
    expect(screen.getByText('ERC-1155 Batch')).toBeInTheDocument();
  });

  it('warns on partial coverage with the covered window and a Retry affordance', async () => {
    const refetchSpy = vi.spyOn(mocks, 'refetch');
    const refreshSpy = vi.spyOn(mocks, 'requestRefresh');
    renderTab();

    expect(await screen.findByText(/Partial coverage/)).toBeInTheDocument();
    expect(screen.getByText(/after the last 50,000 blocks/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(refreshSpy).toHaveBeenCalledTimes(1);
    expect(refetchSpy).toHaveBeenCalledTimes(1);
  });

  it('arms the cache bypass when the parent refresh signal bumps', async () => {
    const refetchSpy = vi.spyOn(mocks, 'refetch');
    const refreshSpy = vi.spyOn(mocks, 'requestRefresh');
    renderSignalHost();

    expect(await screen.findByText(/Partial coverage/)).toBeInTheDocument();
    expect(refetchSpy).not.toHaveBeenCalled();
    expect(refreshSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'bump refresh signal' }));
    await waitFor(() => expect(refetchSpy).toHaveBeenCalledTimes(1));
    expect(refreshSpy).toHaveBeenCalledTimes(1);
  });

  it('widens the scan window via Search deeper into ?ttWindow= and reflects it in the banner', async () => {
    const refreshSpy = vi.spyOn(mocks, 'requestRefresh');
    renderTab();

    expect(await screen.findByText(/after the last 50,000 blocks/)).toBeInTheDocument();
    const deepen = screen.getByRole('button', { name: 'Search deeper' });
    expect(deepen).toBeEnabled();
    expect(mocks.queryArgs[4]).toBeUndefined();

    fireEvent.click(deepen);
    await waitFor(() => expect(mocks.queryArgs[4]).toBe(200_000));
    expect(refreshSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('search-probe')).toHaveTextContent('ttWindow=200000');
    expect(await screen.findByText(/after the last 200,000 blocks/)).toBeInTheDocument();
  });

  it('seeds the scan window from a shared ?ttWindow= deep link', async () => {
    renderTab('/?ttWindow=200000');

    expect(await screen.findByText(/after the last 200,000 blocks/)).toBeInTheDocument();
    expect(mocks.queryArgs[4]).toBe(200_000);
    expect(mocks.queryArgs[1]).toBe(mocks.holder);
  });

  it('degrades a malformed or out-of-range ?ttWindow= to the default window', async () => {
    renderTab('/?ttWindow=50000001');

    expect(await screen.findByText('Page 1')).toBeInTheDocument();
    expect(mocks.queryArgs[4]).toBeUndefined();
  });

  it('never scans the next address with the previous address\'s window', async () => {
    renderAddressRoute(`/${mocks.holder}?ttWindow=200000`);

    expect(await screen.findByText(/after the last 200,000 blocks/)).toBeInTheDocument();
    expect(mocks.queryArgs[4]).toBe(200_000);

    fireEvent.click(screen.getByRole('button', { name: 'go next address' }));
    await waitFor(() => expect(mocks.queryArgs[1]).toBe(NEXT_ADDRESS));
    expect(mocks.queryArgs[4]).toBeUndefined();
  });

  it('disables Search deeper at the RPC budget cap', async () => {
    mocks.page = {
      transfers: mocks.transfers,
      nextCursor: null,
      coverage: 'partial',
      windowBlocks: 50_000_000,
    };

    renderTab();

    const deepen = await screen.findByRole('button', { name: 'Search deeper' });
    expect(deepen).toBeDisabled();
    expect(deepen).toHaveAttribute('title', 'maximum RPC budget reached');
  });

  it('links an empty contract scan to the events-indexing channel', async () => {
    mocks.isContract = true;
    mocks.page = { transfers: [], nextCursor: null, coverage: 'complete', windowBlocks: 10_000 };

    renderTab();

    const cta = await screen.findByText('Index this contract\'s events for full history →');
    expect(cta.closest('a')?.getAttribute('href')).toBe(`/chain/1/contract/${mocks.holder}/events`);
  });

  it('offers the events-indexing CTA on a budget-limited empty scan too', async () => {
    mocks.isContract = true;
    mocks.page = { transfers: [], nextCursor: null, coverage: 'partial', windowBlocks: 10_000 };

    renderTab();

    expect(await screen.findByText(/Scan budget exhausted/)).toBeInTheDocument();
    expect(screen.getByText('Index this contract\'s events for full history →')).toBeInTheDocument();
  });

  it('shows no events-indexing CTA for non-contract addresses', async () => {
    mocks.isContract = false;
    mocks.page = { transfers: [], nextCursor: null, coverage: 'complete', windowBlocks: 10_000 };

    renderTab();

    expect(await screen.findByText('No token transfers found')).toBeInTheDocument();
    expect(
      screen.queryByText('Index this contract\'s events for full history →'),
    ).not.toBeInTheDocument();
  });

  it('hides the events-indexing CTA while transfers are present', async () => {
    mocks.isContract = true;

    renderTab();

    expect(await screen.findByRole('columnheader', { name: 'Amount' })).toBeInTheDocument();
    expect(
      screen.queryByText('Index this contract\'s events for full history →'),
    ).not.toBeInTheDocument();
  });

  it('shows the plain empty state only for complete coverage', async () => {
    mocks.page = { transfers: [], nextCursor: null, coverage: 'complete', windowBlocks: 10_000 };

    renderTab();

    expect(await screen.findByText('No token transfers found')).toBeInTheDocument();
    expect(screen.queryByText(/Partial coverage/)).not.toBeInTheDocument();
    expect(screen.getByText(/Scanned within the last 10,000 blocks/)).toBeInTheDocument();
  });

  it('never reads a budget-limited empty scan as proof of absence', async () => {
    mocks.page = { transfers: [], nextCursor: null, coverage: 'partial', windowBlocks: 10_000 };

    renderTab();

    expect(await screen.findByText(/Scan budget exhausted/)).toBeInTheDocument();
    expect(screen.getByText(/not proof that none exist/)).toBeInTheDocument();
    expect(screen.queryByText('No token transfers found')).not.toBeInTheDocument();
  });

  it('drives pagination from nextCursor with the cursor as a decimal offset', async () => {
    renderTab();

    expect(await screen.findByText('Page 1')).toBeInTheDocument();
    const prev = screen.getByRole('button', { name: 'Prev' });
    const next = screen.getByRole('button', { name: 'Next' });
    expect(prev).toBeDisabled();
    expect(next).toBeEnabled();
    expect(mocks.queryArgs[2]).toBe('0');

    fireEvent.click(next);
    expect(await screen.findByText('Page 2')).toBeInTheDocument();
    expect(mocks.queryArgs[2]).toBe('25');
    expect(screen.getByRole('button', { name: 'Prev' })).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: 'Prev' }));
    expect(await screen.findByText('Page 1')).toBeInTheDocument();
    expect(mocks.queryArgs[2]).toBe('0');
  });

  it('seeds the page from a shared ?ttPage= deep link', async () => {
    renderTab('/?ttPage=2');

    expect(await screen.findByText('Page 2')).toBeInTheDocument();
    expect(mocks.queryArgs[2]).toBe('25');
    expect(screen.getByRole('button', { name: 'Prev' })).toBeEnabled();
  });

  it('writes pagination into ?ttPage= so deep pages are shareable', async () => {
    renderTab();

    expect(await screen.findByText('Page 1')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));

    expect(await screen.findByText('Page 2')).toBeInTheDocument();
    expect(screen.getByTestId('search-probe')).toHaveTextContent('ttPage=2');
    expect(mocks.queryArgs[2]).toBe('25');

    fireEvent.click(screen.getByRole('button', { name: 'Prev' }));
    expect(await screen.findByText('Page 1')).toBeInTheDocument();
    expect(screen.getByTestId('search-probe')).toHaveTextContent('ttPage=1');
  });

  it('degrades a malformed ?ttPage= deep link to page 1', async () => {
    renderTab('/?ttPage=abc');

    expect(await screen.findByText('Page 1')).toBeInTheDocument();
    expect(mocks.queryArgs[2]).toBe('0');
  });

  it('converges an out-of-range ?ttPage= deep link back to page 1 via replace', async () => {
    mocks.page = { transfers: [], nextCursor: null, coverage: 'complete', windowBlocks: 10_000 };

    renderTab('/?ttPage=3');

    await waitFor(() => expect(screen.getByTestId('search-probe')).toHaveTextContent('ttPage=1'));
    expect(mocks.queryArgs[2]).toBe('0');
    expect(await screen.findByText('No token transfers found')).toBeInTheDocument();
    expect(screen.queryByText('No transfers on this page')).not.toBeInTheDocument();
  });

  it('keeps a mid-flight empty page instead of converging', async () => {
    mocks.page = { transfers: [], nextCursor: null, coverage: 'complete', windowBlocks: 10_000 };
    mocks.loading = true;
    mocks.emptyData = true;

    renderTab('/?ttPage=5');

    expect(await screen.findByText('Scanning token transfers...')).toBeInTheDocument();
    expect(screen.getByTestId('search-probe')).toHaveTextContent('ttPage=5');
  });

  it('shows the first-scan freshness the payload reports', async () => {
    mocks.page = {
      transfers: mocks.transfers,
      nextCursor: String(mocks.transfers.length),
      coverage: 'partial',
      windowBlocks: 50_000,
      scannedAt: new Date(Date.now() - 2 * 60_000).toISOString(),
    };

    renderTab();

    expect(await screen.findByText('Scanned 2 min ago')).toBeInTheDocument();
  });

  it('claims no freshness when the payload carries no scannedAt', async () => {
    renderTab();

    expect(await screen.findByText(/Partial coverage/)).toBeInTheDocument();
    expect(screen.queryByText(/^Scanned /)).not.toBeInTheDocument();
  });

  it('explains the empty Age column via tooltips and a table legend', async () => {
    renderTab();

    expect(await screen.findByRole('columnheader', { name: 'Age' })).toHaveAttribute(
      'title',
      'Timestamps are not available for scan results',
    );
    const titled = screen.getAllByTitle('Timestamps are not available for scan results');
    expect(titled.length).toBe(mocks.transfers.length + 1);
    expect(screen.getByText('Timestamps are not available for scan results.')).toBeInTheDocument();
  });

  it('warns about unknown coverage on an empty pre-coverage payload instead of a trusted empty', async () => {
    mocks.page = legacyPage({ transfers: [], nextCursor: null });

    renderTab();

    expect(await screen.findByText(/Token transfer data source unknown/)).toBeInTheDocument();
    expect(screen.getByText(/not proof that none exist/)).toBeInTheDocument();
    expect(screen.queryByText('No token transfers found')).not.toBeInTheDocument();
    expect(screen.queryByText(/Partial coverage/)).not.toBeInTheDocument();
    expect(screen.getByText('Routescan')).toBeInTheDocument();
  });

  it('disables Next once nextCursor is null', async () => {
    mocks.page = {
      transfers: mocks.transfers,
      nextCursor: null,
      coverage: 'complete',
      windowBlocks: 50_000,
    };

    renderTab();

    expect(await screen.findByText('Page 1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
  });

  it('renders the loading state instead of a half-empty table', async () => {
    mocks.loading = true;
    mocks.emptyData = true;

    renderTab();

    expect(await screen.findByText('Scanning token transfers...')).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Amount' })).not.toBeInTheDocument();
  });

  it('surfaces scan errors with a retry affordance', async () => {
    mocks.error = new Error('scan failed');
    const refetchSpy = vi.spyOn(mocks, 'refetch');

    renderTab();

    expect(await screen.findByText('scan failed')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(refetchSpy).toHaveBeenCalledTimes(1);
  });

  it('shows a neutral note instead of the raw 400 when the address itself is invalid', async () => {
    mocks.error = new Error('Invalid address checksum');
    const checksummed = getAddress(mocks.holder);
    let bad = checksummed;
    for (let i = 2; i < checksummed.length; i++) {
      if (/[a-f]/.test(checksummed[i])) {
        bad = mocks.holder.slice(0, i) + mocks.holder[i].toUpperCase() + mocks.holder.slice(i + 1);
        break;
      }
    }
    expect(bad).not.toBe(checksummed);

    renderAddressRoute(`/${bad}`);

    expect(
      await screen.findByText(/Token transfers cannot be scanned for this address/),
    ).toBeInTheDocument();
    expect(screen.queryByText('Invalid address checksum')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });
});

describe('TokenTransfers tab - scan mode', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.page = {
      transfers: mocks.transfers,
      nextCursor: String(mocks.transfers.length),
      coverage: 'partial',
      windowBlocks: 50_000,
    };
    mocks.loading = false;
    mocks.emptyData = false;
    mocks.error = undefined;
    mocks.isContract = false;
    mocks.queryArgs = [];
    mocks.detection = 'none';
    mocks.modeTag = undefined;
  });

  it('defaults to token mode with the toggle on a detected token contract', async () => {
    mocks.isContract = true;
    mocks.detection = 'token';

    renderTab();

    const own = await screen.findByRole('button', { name: 'Transfers of this token' });
    expect(own).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Transfers involving this address' })).toBeEnabled();
    expect(mocks.queryArgs[5]).toBe('token');
    expect(await screen.findAllByRole('row')).toHaveLength(1 + mocks.transfers.length);
  });

  it('keeps EOAs on participant mode with no toggle', async () => {
    renderTab();

    expect(await screen.findByRole('columnheader', { name: 'Amount' })).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Transfers of this token' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Transfers involving this address' }),
    ).not.toBeInTheDocument();
    expect(mocks.queryArgs[5]).toBe('participant');
  });

  it('keeps a settled non-token contract on participant mode', async () => {
    mocks.isContract = true;
    mocks.detection = 'plain-contract';

    renderTab();

    expect(await screen.findByRole('columnheader', { name: 'Amount' })).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Transfers of this token' }),
    ).not.toBeInTheDocument();
    expect(mocks.queryArgs[5]).toBe('participant');
  });

  it('switches the request mode on toggle and converges a deep page back to 1', async () => {
    mocks.isContract = true;
    mocks.detection = 'token';

    renderTab('/?tab=transfers&ttPage=3');

    await screen.findByRole('button', { name: 'Transfers involving this address' });
    expect(mocks.queryArgs[5]).toBe('token');

    fireEvent.click(screen.getByRole('button', { name: 'Transfers involving this address' }));

    await waitFor(() => expect(mocks.queryArgs[5]).toBe('participant'));
    await waitFor(() =>
      expect(screen.getByTestId('search-probe').textContent).toContain('ttPage=1'),
    );
  });

  it('refuses the other mode settle instead of flashing it under the new label', async () => {
    mocks.isContract = true;
    mocks.detection = 'token';
    mocks.modeTag = 'token';

    renderTab();

    expect(await screen.findAllByRole('row')).toHaveLength(1 + mocks.transfers.length);

    fireEvent.click(screen.getByRole('button', { name: 'Transfers involving this address' }));

    await waitFor(() => expect(mocks.queryArgs[5]).toBe('participant'));
    expect(screen.queryAllByRole('row')).toHaveLength(0);
  });

  it('renders an explained em dash for token-mode rows without participation', async () => {
    mocks.page = {
      transfers: [
        {
          ...mocks.transfers[0],
          direction: 'none' as const,
        },
      ],
      nextCursor: '1',
      coverage: 'partial',
      windowBlocks: 50_000,
      mode: 'token',
    };

    renderTab();

    expect(await screen.findByRole('columnheader', { name: 'Amount' })).toBeInTheDocument();
    expect(
      screen.getByTitle(
        'The viewed token contract emitted this log; it is neither sender nor recipient',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText('IN')).not.toBeInTheDocument();
    expect(screen.queryByText('OUT')).not.toBeInTheDocument();
  });
});

describe('TokenTransfers tab - standard filter chips', () => {
  const rowOf = (n: 1 | 2 | 3 | 4 | 5) => `0x${String(n).repeat(8)}...${String(n).repeat(8)}`;

  beforeEach(() => {
    mocks.page = {
      transfers: mocks.transfers,
      nextCursor: String(mocks.transfers.length),
      coverage: 'partial',
      windowBlocks: 50_000,
    };
    mocks.loading = false;
    mocks.emptyData = false;
    mocks.error = undefined;
    mocks.isContract = false;
    mocks.detection = 'none';
    mocks.modeTag = undefined;
  });

  it('renders the chip group with All active and every row visible by default', async () => {
    renderTab();

    await screen.findByRole('group', { name: 'Token transfers standard filter' });
    for (const label of ['All', 'ERC-20', 'ERC-721', 'ERC-1155']) {
      expect(screen.getByRole('button', { name: label })).toBeInTheDocument();
    }
    expect(screen.getByRole('button', { name: 'All' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'ERC-20' })).toBeEnabled();
    expect(screen.getByTestId('search-probe').textContent).not.toContain('ttStandard=');
    expect(await screen.findAllByRole('row')).toHaveLength(1 + mocks.transfers.length);
  });

  it('filters the rendered rows client-side and writes ?ttStandard= with the tab pinned', async () => {
    renderTab();

    await screen.findByRole('columnheader', { name: 'Amount' });
    fireEvent.click(screen.getByRole('button', { name: 'ERC-721' }));

    expect(await screen.findByText(rowOf(2))).toBeInTheDocument();
    expect(screen.queryByText(rowOf(1))).not.toBeInTheDocument();
    expect(screen.queryByText(rowOf(4))).not.toBeInTheDocument();
    expect(screen.queryByText(rowOf(5))).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'ERC-721' })).toBeDisabled();
    expect(screen.getByTestId('search-probe').textContent).toContain('ttStandard=erc721');
    expect(screen.getByTestId('search-probe').textContent).toContain('tab=transfers');
    expect(mocks.queryArgs[2]).toBe('0');

    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    await waitFor(() =>
      expect(screen.getByTestId('search-probe').textContent).not.toContain('ttStandard='),
    );
    expect(await screen.findAllByRole('row')).toHaveLength(1 + mocks.transfers.length);
  });

  it('hides rows without log-shape evidence under an active chip instead of guessing', async () => {
    const legacyRows = mocks.transfers.map(row => {
      const legacy = { ...row };
      delete legacy.logStandard;
      return legacy;
    });
    mocks.page = {
      transfers: legacyRows,
      nextCursor: String(legacyRows.length),
      coverage: 'partial',
      windowBlocks: 50_000,
    };

    renderTab('/?tab=transfers&ttStandard=erc20');

    expect(await screen.findByText(/No ERC-20 transfers on this page/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    expect(await screen.findAllByRole('row')).toHaveLength(1 + legacyRows.length);
  });

  it('lands a ?ttStandard= deep link already filtered', async () => {
    renderTab('/?tab=transfers&ttStandard=erc1155');

    expect(await screen.findByText(rowOf(4))).toBeInTheDocument();
    expect(screen.getByText(rowOf(5))).toBeInTheDocument();
    expect(screen.queryByText(rowOf(1))).not.toBeInTheDocument();
    expect(screen.queryByText(rowOf(2))).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'ERC-1155' })).toBeDisabled();
    expect(screen.getByTestId('search-probe').textContent).toContain('ttStandard=erc1155');
  });

  it('degrades a malformed ?ttStandard= deep link to the all-state', async () => {
    renderTab('/?tab=transfers&ttStandard=bogus');

    expect(await screen.findAllByRole('row')).toHaveLength(1 + mocks.transfers.length);
    expect(screen.getByRole('button', { name: 'All' })).toBeDisabled();
  });

  it('renders the per-page empty state without touching ?ttPage when the filter empties the page', async () => {
    const non721Rows = mocks.transfers.filter(row => row.logStandard !== 'erc721');
    mocks.page = {
      transfers: non721Rows,
      nextCursor: String(non721Rows.length),
      coverage: 'partial',
      windowBlocks: 50_000,
    };

    renderTab('/?tab=transfers&ttPage=2&ttStandard=erc721');

    expect(await screen.findByText(/No ERC-721 transfers on this page/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'ERC-721' })).toBeDisabled();
    expect(screen.getByTestId('search-probe').textContent).toContain('ttPage=2');
    expect(screen.getByTestId('search-probe').textContent).toContain('ttStandard=erc721');
    expect(screen.getByText('Page 2')).toBeInTheDocument();
    expect(screen.queryByText('No transfers on this page')).not.toBeInTheDocument();
  });
});
