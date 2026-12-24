import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, View, createRoutes, useSearchParams } from '@native-router/react';
import { getAddress } from 'viem';
import { ApiError } from '@/util/apiError';
import '@testing-library/jest-dom/vitest';
import AddressView from '@/views/Address';
import { resetPricesForTests } from '@/services/prices';

const mocks = vi.hoisted(() => {
  const testAddress = '0x1234567890abcdef1234567890abcdef12345678';
  const mockTransactions = [
    {
      hash: '0xabc123def456abc123def456abc123def456abc123def456abc123def456abc1',
      blockNumber: '18000001',
      fromAddress: testAddress,
      toAddress: '0xabcdefabcdefabcdefabcdefabcdefabcdefabcd',
      value: '1000000000000000000',
      status: 1,
      timestamp: '2024-01-01T00:00:00Z',
    },
    {
      hash: '0xdef789abc123def789abc123def789abc123def789abc123def789abc123def7',
      blockNumber: '18000000',
      fromAddress: '0xabcdefabcdefabcdefabcdefabcdefabcdefabcd',
      toAddress: testAddress,
      value: '500000000000000000',
      status: 1,
      timestamp: '2024-01-01T00:00:00Z',
    },
  ];
  type AddressRecord = {
    isContract: boolean;
    contractName?: string;
    verificationStatus?: 'verified' | 'unverified' | 'partial';
    sourceCodeAvailable?: boolean;
    isProxy?: boolean;
    proxyType?: string;
    implementationAddress?: string;
    phishing?: { tag: string; labels: string; sourceChainId: number };
  };
  type RealTimeResult = {
    data?: {
      chainId: number;
      balance: string;
      balanceWei: string;
      transactionCount: number;
      latestBlock: number;
    };
    loading: boolean;
    fetching: boolean;
    error?: Error;
  };
  const settledRealTime: RealTimeResult = {
    data: {
      chainId: 1,
      balance: '1.5',
      balanceWei: '1500000000000000000',
      transactionCount: 42,
      latestBlock: 18000000,
    },
    loading: false,
    fetching: false,
    error: undefined,
  };
  const addressInfo: {
    chainId: number;
    chainName: string;
    address: AddressRecord;
    timestamp: string;
  } = {
    chainId: 1,
    chainName: 'Ethereum',
    address: {
      isContract: false,
    },
    timestamp: '2026-01-01T00:00:00Z',
  };
  type AddressTxPageMock = {
    transactions: typeof mockTransactions;
    total: number;
    coverage?: 'complete' | 'partial' | 'none';
    reason?: 'no-transactions' | 'no-outgoing-transactions' | 'zero-balance' | 'search-failed';
    searchWindowBlocks?: number;
    deepScan?: unknown;
    source?: { kind: 'indexer'; host: string };
    indexerFallback?: { host: string };
  };
  const initialAddressTxPage: AddressTxPageMock = {
    transactions: mockTransactions,
    total: mockTransactions.length,
  };
  const tokenTransfersRow = {
    txHash: '0xfeed0000feed0000feed0000feed0000feed0000feed0000feed0000feed0000',
    blockNumber: 18_000_002,
    logIndex: 3,
    token: '0x9999999999999999999999999999999999999999',
    standard: 'erc1155-single' as const,
    from: testAddress,
    to: '0xabcdefabcdefabcdefabcdefabcdefabcdefabcd',
    value: '3',
    tokenIds: ['5'],
    amounts: ['3'],
    direction: 'out' as const,
  };
  const initialTokenTransfersPage = {
    transfers: [tokenTransfersRow],
    nextCursor: null,
    coverage: 'complete' as const,
    windowBlocks: 100_000,
  };
  return {
    testAddress,
    mockTransactions,
    addressInfo,
    realTime: settledRealTime,
    addressTxError: undefined as Error | undefined,
    addressTransactions: initialAddressTxPage,
    tokenTransfers: initialTokenTransfersPage,
    tokenTransfersLoading: false,
    tokenRefetch: () => undefined,
    txLoading: false,
    infoError: undefined as Error | undefined,
    contractCodeError: undefined as Error | undefined,
    contractCode: undefined as string | undefined,
    txQueryArgs: [] as unknown[],
    txRefetch: () => undefined,
    realTimeRefetch: () => undefined,
    ens: { data: null as string | null, loading: false },
    ensAvatar: { data: null as string | null, loading: false },
    balanceHistoryPage: undefined as
    | {
      chainId: number;
      address: string;
      transactions: typeof mockTransactions;
      total: number;
    }
    | undefined,
    balanceLoading: false,
    balanceError: undefined as Error | undefined,
    indexSourceRefetch: vi.fn<() => void>(),
    addIndexSource: vi.fn<
      (
        chainId: number,
        url: string,
        address?: string,
      ) => Promise<{ success: boolean; action?: string }>
    >(async () => ({ success: true, action: 'created' })),
    removeIndexSource: vi.fn<(chainId: number) => Promise<{ success: boolean }>>(async () => ({
      success: true,
    })),
    clearAddressTransactionsCache: vi.fn<() => void>(),
    indexSources: {
      sources: [] as Array<{
        chainId: number;
        host: string;
        baseUrl: string;
        urlRedacted?: boolean;
        origin: 'db' | 'env';
        updatedAt?: string;
      }>,
      catalog: [] as Array<{
        chainId: number;
        name: string;
        baseUrl: string;
        host: string;
        notes: string;
      }>,
    },
  };
});

vi.mock('../../../src/components/TopNavigation', () => ({
  default: ({ currentChainId }: { currentChainId: number }) => (
    <div data-testid="top-navigation">
      TopNav chain=
      {currentChainId}
    </div>
  ),
}));

vi.mock('../../../src/config/chains', () => ({
  ensureBuiltInChainsLoaded: () => Promise.resolve(),
  getChainInfo: (chainId: number) => {
    if (chainId === 1) return { id: 1, name: 'Ethereum', nativeCurrency: { symbol: 'ETH' } };
    return null;
  },
  getChainName: (chainId: number) =>
    chainId === 1 ? 'Ethereum' : chainId === 137 ? 'Polygon' : 'Unknown',
  getChainSymbol: (chainId: number) => (chainId === 1 ? 'ETH' : 'UNKNOWN'),
  isChainSupported: (chainId: number) => chainId === 1,
  getSortedChains: () => [{ id: 1, name: 'Ethereum' }],
  POPULAR_CHAINS: [
    { id: 1, name: 'Ethereum' },
    { id: 137, name: 'Polygon' },
  ],
}));

vi.mock('@/services/addresses', () => ({
  clearAddressTransactionsCache: mocks.clearAddressTransactionsCache,
  useAddressInfo: () => ({
    data: mocks.addressInfo,
    loading: false,
    fetching: false,
    error: mocks.infoError,
  }),
  useAddressTransactions: (...args: unknown[]) => {
    mocks.txQueryArgs = args;
    return {
      data: mocks.addressTransactions,
      loading: mocks.txLoading,
      fetching: false,
      error: mocks.addressTxError,
      refetch: mocks.txRefetch,
    };
  },
}));

vi.mock('@/services/indexSources', () => ({
  useIndexSources: () => ({
    data: mocks.indexSources,
    loading: false,
    fetching: false,
    error: undefined,
    refetch: mocks.indexSourceRefetch,
  }),
  addIndexSource: mocks.addIndexSource,
  removeIndexSource: mocks.removeIndexSource,
}));

vi.mock('@/services/addressRealTime', () => ({
  useRealTimeAddressData: () => ({ ...mocks.realTime, refetch: mocks.realTimeRefetch }),
  useContractCode: () => ({
    data: mocks.contractCode,
    loading: false,
    fetching: false,
    error: mocks.contractCodeError,
  }),
}));

vi.mock('@/services/ens', () => ({
  useEnsName: () => mocks.ens,
  useEnsAvatar: () => mocks.ensAvatar,
}));

vi.mock('@/services/addressScan', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/addressScan')>();
  return {
    ...actual,
    useScanJob: () => ({
      data: null,
      loading: false,
      fetching: false,
      error: undefined,
      failureCount: 0,
      stale: false,
      dataUpdatedAt: undefined,
      refetch: () => undefined,
    }),
  };
});

vi.mock('@/services/tokenTransfers', () => ({
  useTokenTransfers: () => ({
    data: mocks.tokenTransfers,
    loading: mocks.tokenTransfersLoading,
    fetching: false,
    error: undefined,
    refetch: mocks.tokenRefetch,
  }),
  requestTokenTransfersRefresh: () => undefined,
}));

vi.mock('@/util/format', async importOriginal => ({
  ...(await importOriginal<typeof import('@/util/format')>()),
  formatRelativeTime: () => '3 min ago',
}));

vi.mock('@/views/Address/InternalTxns', () => ({
  default: (props: {
    chainId: number;
    address: string;
    transactions: ReadonlyArray<{ hash: string }>;
    txLoading: boolean;
    txError: string | undefined;
    txPage: number;
  }) => (
    <div
      data-testid="internal-txns-stub"
      data-chain={props.chainId}
      data-address={props.address}
      data-hashes={props.transactions.map(tx => tx.hash).join(',')}
      data-loading={String(props.txLoading)}
      data-page={String(props.txPage)}
    />
  ),
}));

vi.mock('@/views/Address/BalanceHistory', async importOriginal => {
  const actual = await importOriginal<typeof import('@/views/Address/BalanceHistory')>();
  return {
    ...actual,
    useBalanceHistoryQuery: () => ({
      data: mocks.balanceHistoryPage,
      loading: mocks.balanceLoading,
      fetching: false,
      error: mocks.balanceError,
      refetch: () => undefined,
    }),
  };
});

const routes = createRoutes([
  {
    path: '/chain/:chainId/address/:address',
    component: () => Promise.resolve(AddressView),
  },
]);

function SearchProbe() {
  const [params] = useSearchParams();
  return <div data-testid="search-probe">{params.toString()}</div>;
}

const renderPage = (path = `/chain/1/address/${mocks.testAddress}`) =>
  render(
    <MemoryRouter routes={routes} initialEntries={[path]}>
      <SearchProbe />
      <View />
    </MemoryRouter>,
  );

describe('Address view', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.addressInfo.address = {
      isContract: false,
      contractName: undefined,
      verificationStatus: undefined,
      sourceCodeAvailable: false,
    };
    mocks.addressTransactions = {
      transactions: mocks.mockTransactions,
      total: mocks.mockTransactions.length,
    };
    mocks.indexSources = { sources: [], catalog: [] };
    mocks.realTime = {
      data: {
        chainId: 1,
        balance: '1.5',
        balanceWei: '1500000000000000000',
        transactionCount: 42,
        latestBlock: 18000000,
      },
      loading: false,
      fetching: false,
      error: undefined,
    };
    mocks.addressTxError = undefined;
    mocks.txLoading = false;
    mocks.infoError = undefined;
    mocks.contractCodeError = undefined;
    mocks.contractCode = undefined;
    mocks.txQueryArgs = [];
    mocks.tokenTransfers = {
      transfers: [
        {
          txHash: '0xfeed0000feed0000feed0000feed0000feed0000feed0000feed0000feed0000',
          blockNumber: 18_000_002,
          logIndex: 3,
          token: '0x9999999999999999999999999999999999999999',
          standard: 'erc1155-single',
          from: mocks.testAddress,
          to: '0xabcdefabcdefabcdefabcdefabcdefabcdefabcd',
          value: '3',
          tokenIds: ['5'],
          amounts: ['3'],
          direction: 'out',
        },
      ],
      nextCursor: null,
      coverage: 'complete',
      windowBlocks: 100_000,
    };
    mocks.tokenTransfersLoading = false;
    mocks.ens = { data: null, loading: false };
    mocks.ensAvatar = { data: null, loading: false };
  });

  it('renders TopNavigation', async () => {
    renderPage();
    expect(await screen.findByTestId('top-navigation')).toBeInTheDocument();
  });

  it('displays address details header', async () => {
    renderPage();
    expect(await screen.findByText('Address Details')).toBeInTheDocument();
    expect(screen.getByText(/Ethereum/)).toBeInTheDocument();
  });

  it('shows the resolved ENS name as the header label with the hex address still beneath', async () => {
    mocks.ens = { data: 'vitalik.eth', loading: false };

    renderPage();

    expect(
      await screen.findByRole('heading', { level: 1, name: 'vitalik.eth' }),
    ).toBeInTheDocument();
    expect(screen.getByText('ENS')).toBeInTheDocument();
    expect(screen.getAllByText(mocks.testAddress).length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByRole('heading', { name: 'Address Details' })).not.toBeInTheDocument();
  });

  it('keeps the header layout unchanged when no ENS name resolves', async () => {
    renderPage();

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Address Details' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('ENS')).not.toBeInTheDocument();
    expect(screen.queryByTestId('ens-avatar')).not.toBeInTheDocument();
  });

  it('shows the ENS avatar beside a resolved ENS name', async () => {
    mocks.ens = { data: 'vitalik.eth', loading: false };
    mocks.ensAvatar = { data: 'https://example.test/vitalik-avatar.png', loading: false };

    renderPage();

    const heading = await screen.findByRole('heading', { level: 1, name: 'vitalik.eth' });
    const avatar = screen.getByTestId('ens-avatar');
    expect(avatar).toHaveAttribute('src', 'https://example.test/vitalik-avatar.png');
    expect(avatar).toHaveAttribute('alt', '');
    // Avatar sits in the same title row, before the heading.
    expect(heading.parentElement?.parentElement).toContainElement(avatar);
  });

  it('renders no ENS avatar when the name has no avatar image', async () => {
    mocks.ens = { data: 'vitalik.eth', loading: false };
    mocks.ensAvatar = { data: null, loading: false };

    renderPage();

    await screen.findByRole('heading', { level: 1, name: 'vitalik.eth' });
    expect(screen.queryByTestId('ens-avatar')).not.toBeInTheDocument();
  });

  it('shows a prominent phishing warning when the address info flags the address', async () => {
    mocks.addressInfo.address = {
      isContract: false,
      phishing: {
        tag: 'phishing',
        labels: 'phishing; social-engineering',
        sourceChainId: 1,
      },
    };

    renderPage();

    const warning = await screen.findByTestId('phishing-warning');
    const alert = warning.querySelector('[data-testid="alert"]');
    expect(alert).not.toBeNull();
    expect(alert).toHaveAttribute('variant', 'danger');
    expect(warning).toHaveTextContent(
      'Known phishing address — flagged by the Forta phishing dataset (Ethereum Mainnet): phishing (phishing; social-engineering). Do not send funds to this address.',
    );
  });

  it('names the source chain for a phishing flag that originated on another chain', async () => {
    mocks.addressInfo.address = {
      isContract: false,
      phishing: { tag: 'phishing', labels: 'scam', sourceChainId: 137 },
    };

    renderPage();

    const warning = await screen.findByTestId('phishing-warning');
    expect(warning).toHaveTextContent(
      'Known phishing address — flagged by the Forta phishing dataset (chain 137): phishing (scam). Do not send funds to this address.',
    );
  });

  it('renders no phishing, safety or "not flagged" wording when the field is absent', async () => {
    renderPage();

    await screen.findByRole('heading', { level: 1, name: 'Address Details' });
    expect(screen.queryByTestId('phishing-warning')).not.toBeInTheDocument();
    expect(screen.queryByText(/phishing/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/not flagged/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/\bsafe\b/i)).not.toBeInTheDocument();
  });

  it('Refresh refetches both the transaction history and the realtime balance read', async () => {
    const txRefetchSpy = vi.spyOn(mocks, 'txRefetch');
    const realTimeRefetchSpy = vi.spyOn(mocks, 'realTimeRefetch');

    renderPage();

    expect(await screen.findByRole('button', { name: 'Transactions' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(txRefetchSpy).toHaveBeenCalledTimes(1);
    expect(realTimeRefetchSpy).toHaveBeenCalledTimes(1);
  });

  it('shows address overview with balance', async () => {
    renderPage();

    await screen.findByRole('heading', { name: 'Overview' });
    expect(screen.getByText(mocks.testAddress)).toBeInTheDocument();
    expect(screen.getByText(/1\.5 ETH/)).toBeInTheDocument();
  });

  it('treats a realtime payload echoed for another chain as absent (ownResult guard)', async () => {
    const settled = mocks.realTime.data;
    if (settled === undefined) throw new Error('fixture: beforeEach must settle the realtime read');
    mocks.realTime = { ...mocks.realTime, data: { ...settled, chainId: 2 } };

    renderPage();

    await screen.findByRole('heading', { name: 'Overview' });
    expect(screen.queryByText(/1\.5 ETH/)).toBeNull();
    expect(screen.queryByText(/sent 42 transactions/)).toBeNull();
  });

  it('labels the nonce honestly as Outgoing Transactions (Nonce), never a total count', async () => {
    renderPage();

    await screen.findByRole('heading', { name: 'Overview' });
    expect(screen.getByText('Outgoing Transactions (Nonce)')).toBeInTheDocument();
    expect(screen.getByText('42')).toBeInTheDocument();
    expect(screen.queryByText('Transaction Count')).not.toBeInTheDocument();
  });

  it('marks the nonce with an inline partial-history hint routing to the Transactions tab', async () => {
    renderPage();

    const hint = await screen.findByRole('button', {
      name: 'About transaction history coverage',
    });
    expect(hint).toHaveAttribute(
      'title',
      'Transaction history is partially discovered — see the Transactions tab',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Token Transfers' }));
    expect(await screen.findByRole('columnheader', { name: 'Amount' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'About transaction history coverage' }));
    expect(await screen.findByRole('columnheader', { name: 'Value' })).toBeInTheDocument();
  });

  it('renders the activity card with the Transactions tab active by default', async () => {
    renderPage();

    expect(await screen.findByRole('group', { name: 'Recent activity' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Value' })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Amount' })).not.toBeInTheDocument();
  });

  it('displays transaction direction badges', async () => {
    renderPage();

    await screen.findByRole('group', { name: 'Recent activity' });
    const outBadges = screen.getAllByText('OUT');
    const inBadges = screen.getAllByText('IN');
    expect(outBadges.length).toBeGreaterThan(0);
    expect(inBadges.length).toBeGreaterThan(0);
  });

  it('renders a Success/Failed status badge per row', async () => {
    mocks.addressTransactions = {
      transactions: [
        { ...mocks.mockTransactions[0], status: 1 },
        { ...mocks.mockTransactions[1], status: 0 },
      ],
      total: 2,
    };

    renderPage();

    await screen.findByRole('group', { name: 'Recent activity' });
    expect(screen.getByRole('columnheader', { name: 'Status' })).toBeInTheDocument();
    expect(screen.getByText('Success')).toBeInTheDocument();
    expect(screen.getByText('Failed')).toBeInTheDocument();
  });

  it('shows the indexing-scope notice at every coverage level', async () => {
    renderPage();
    expect(await screen.findByText(/external transactions only/)).toBeInTheDocument();
    expect(screen.getByText(/Internal Txns tab/)).toBeInTheDocument();
    expect(screen.getByText(/Token Transfers tab/)).toBeInTheDocument();
  });

  it('keeps the indexing-scope notice under complete coverage too', async () => {
    mocks.addressTransactions = {
      transactions: mocks.mockTransactions,
      total: 2,
      coverage: 'complete',
    };

    renderPage();

    expect(await screen.findByText(/external transactions only/)).toBeInTheDocument();
  });

  it('uses plain scanning copy while the history search runs', async () => {
    mocks.txLoading = true;

    renderPage();

    expect(await screen.findByText('Scanning recent chain history...')).toBeInTheDocument();
    expect(screen.queryByText(/binary search/i)).not.toBeInTheDocument();
  });

  it('paginates the transaction table', async () => {
    renderPage();

    expect(
      await screen.findByText('Page 1 of 1 • At least 2 transactions discovered'),
    ).toBeInTheDocument();
  });

  it('drives the tx pagination from ?page= and writes it back on Prev/Next', async () => {
    mocks.addressTransactions = {
      transactions: [],
      total: 25,
      coverage: 'complete',
    };

    renderPage(`/chain/1/address/${mocks.testAddress}?page=2`);

    expect(await screen.findByText('Page 2 of 3 • 25 transactions')).toBeInTheDocument();
    expect(mocks.txQueryArgs[3]).toBe(10);

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('Page 3 of 3 • 25 transactions')).toBeInTheDocument();
    expect(mocks.txQueryArgs[3]).toBe(20);
    expect(screen.getByTestId('search-probe')).toHaveTextContent('page=3');

    fireEvent.click(screen.getByRole('button', { name: 'Prev' }));
    expect(await screen.findByText('Page 2 of 3 • 25 transactions')).toBeInTheDocument();
    expect(screen.getByTestId('search-probe')).toHaveTextContent('page=2');
  });

  it('degrades a malformed ?page= deep link to page 1 instead of throwing', async () => {
    renderPage(`/chain/1/address/${mocks.testAddress}?page=abc`);

    expect(
      await screen.findByText('Page 1 of 1 • At least 2 transactions discovered'),
    ).toBeInTheDocument();
  });

  it('converges a beyond-data ?page= deep link to the deepest valid page', async () => {
    mocks.addressTransactions = {
      transactions: [],
      total: 25,
      coverage: 'complete',
    };

    renderPage(`/chain/1/address/${mocks.testAddress}?page=5`);

    await waitFor(() => expect(screen.getByTestId('search-probe')).toHaveTextContent('page=3'));
    expect(await screen.findByText('Page 3 of 3 • 25 transactions')).toBeInTheDocument();
  });

  it('keeps a mid-flight empty page as the fallback instead of converging', async () => {
    mocks.addressTransactions = {
      transactions: [],
      total: 25,
      coverage: 'complete',
    };
    mocks.txLoading = true;

    renderPage(`/chain/1/address/${mocks.testAddress}?page=5`);

    expect(await screen.findByText('Scanning recent chain history...')).toBeInTheDocument();
    expect(screen.getByTestId('search-probe')).toHaveTextContent('page=5');
  });

  it('switches the activity card between Transactions and Token Transfers tabs', async () => {
    renderPage();

    expect(await screen.findByRole('columnheader', { name: 'Value' })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Amount' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Token Transfers' }));

    expect(await screen.findByRole('columnheader', { name: 'Amount' })).toBeInTheDocument();
    expect(screen.getByText('ID 5 × 3')).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Value' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Internal transactions are not indexed/)).not.toBeInTheDocument();
    expect(screen.getByText(/Scanned within the last 100,000 blocks/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Transactions' }));

    expect(await screen.findByRole('columnheader', { name: 'Value' })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Amount' })).not.toBeInTheDocument();
  });

  it('writes the tab choice into ?tab= so it survives refresh and sharing', async () => {
    renderPage();

    expect(screen.getByTestId('search-probe')).toHaveTextContent(/^$/);

    fireEvent.click(await screen.findByRole('button', { name: 'Token Transfers' }));

    await screen.findByRole('columnheader', { name: 'Amount' });
    expect(screen.getByTestId('search-probe')).toHaveTextContent('tab=transfers');

    fireEvent.click(screen.getByRole('button', { name: 'Transactions' }));

    await screen.findByRole('columnheader', { name: 'Value' });
    expect(screen.getByTestId('search-probe')).toHaveTextContent('tab=transactions');
  });

  it('renders the transfers tab from a ?tab=transfers deep link', async () => {
    renderPage(`/chain/1/address/${mocks.testAddress}?tab=transfers`);

    expect(await screen.findByRole('columnheader', { name: 'Amount' })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Value' })).not.toBeInTheDocument();
  });

  it('lands a ?ttPage= deep link on the transfers tab', async () => {
    renderPage(`/chain/1/address/${mocks.testAddress}?ttPage=2`);

    expect(await screen.findByRole('columnheader', { name: 'Amount' })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Value' })).not.toBeInTheDocument();
  });

  it('lets an explicit ?tab=transactions win over a deep-linked ?ttPage=', async () => {
    renderPage(`/chain/1/address/${mocks.testAddress}?tab=transactions&ttPage=2`);

    expect(await screen.findByRole('columnheader', { name: 'Value' })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Amount' })).not.toBeInTheDocument();
  });

  it('renders the Internal Txns tab from a ?tab=internal deep link', async () => {
    renderPage(`/chain/1/address/${mocks.testAddress}?tab=internal`);

    const tab = await screen.findByRole('button', { name: 'Internal Txns' });
    expect(tab).toHaveAttribute('aria-pressed', 'true');

    const stub = await screen.findByTestId('internal-txns-stub');
    expect(stub).toHaveAttribute('data-chain', '1');
    expect(stub).toHaveAttribute('data-address', mocks.testAddress);
    expect(stub).toHaveAttribute('data-page', '1');
    expect(stub).toHaveAttribute(
      'data-hashes',
      mocks.mockTransactions.map(tx => tx.hash).join(','),
    );

    expect(screen.queryByRole('columnheader', { name: 'Value' })).not.toBeInTheDocument();
  });

  it('arms the tx history scan for the internal tab — its traces read those rows', async () => {
    renderPage(`/chain/1/address/${mocks.testAddress}?tab=internal`);

    await screen.findByTestId('internal-txns-stub');
    expect(mocks.txQueryArgs[0]).toBe(1);
  });

  it('marks the active tab button with aria-pressed', async () => {
    renderPage();

    const txTab = await screen.findByRole('button', { name: 'Transactions' });
    const tokenTab = screen.getByRole('button', { name: 'Token Transfers' });
    expect(txTab).toHaveAttribute('aria-pressed', 'true');
    expect(tokenTab).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(tokenTab);
    expect(
      await screen.findByRole('button', { name: 'Token Transfers', pressed: true }),
    ).toBeInTheDocument();
    expect(txTab).toHaveAttribute('aria-pressed', 'false');
  });

  it('Refresh drives the transfers scan only on the Token Transfers tab', async () => {
    const txRefetchSpy = vi.spyOn(mocks, 'txRefetch');
    const tokenRefetchSpy = vi.spyOn(mocks, 'tokenRefetch');

    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Token Transfers' }));
    await screen.findByRole('columnheader', { name: 'Amount' });
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));

    expect(tokenRefetchSpy).toHaveBeenCalledTimes(1);
    expect(txRefetchSpy).not.toHaveBeenCalled();
  });

  it('links to the contract view for contract addresses', async () => {
    mocks.addressInfo.address = { isContract: true };

    renderPage();

    const link = (await screen.findByText('View Contract Details →')).closest('a');
    expect(link?.getAttribute('href')).toBe(`/chain/1/contract/${mocks.testAddress}`);
  });

  it('renders the contract link from the RPC classification alone when the persistent record says EOA', async () => {
    mocks.addressInfo.address = { isContract: false };
    mocks.contractCode = '0x608060405234801561000f57600080fd5b50';

    renderPage();

    const link = (await screen.findByText('View Contract Details →')).closest('a');
    expect(link?.getAttribute('href')).toBe(`/chain/1/contract/${mocks.testAddress}`);
    expect(screen.queryByText('Contract Name')).not.toBeInTheDocument();
    expect(screen.queryByText('Verification Status')).not.toBeInTheDocument();
  });

  it('keeps the contract link hidden when the code read says EOA', async () => {
    mocks.contractCode = '0x';

    renderPage();

    await screen.findByRole('heading', { name: 'Overview' });
    expect(screen.queryByText('View Contract Details →')).not.toBeInTheDocument();
  });

  it('shows Delegated EOA (EIP-7702) with the delegate in a tooltip and a link to read via it', async () => {
    mocks.addressInfo.address = { isContract: true };
    const delegate = `0x${'ab'.repeat(20)}`;
    mocks.contractCode = `0xef0100${delegate.slice(2)}`;

    renderPage();

    const type = await screen.findByText('Delegated EOA (EIP-7702)');
    expect(type.closest('span')).toHaveAttribute(
      'title',
      `EIP-7702 delegation — code is executed by ${getAddress(delegate)}`,
    );
    const link = screen.getByText('Read via delegate →').closest('a');
    expect(link?.getAttribute('href')).toBe(`/chain/1/contract/${mocks.testAddress}`);
    expect(screen.queryByText('View Contract Details →')).not.toBeInTheDocument();
  });

  it('classifies a delegated EOA from the RPC designator alone', async () => {
    mocks.addressInfo.address = { isContract: false };
    mocks.contractCode = `0xef0100${'cd'.repeat(20)}`;

    renderPage();

    expect(await screen.findByText('Delegated EOA (EIP-7702)')).toBeInTheDocument();
    const link = screen.getByText('Read via delegate →').closest('a');
    expect(link?.getAttribute('href')).toBe(`/chain/1/contract/${mocks.testAddress}`);
    expect(screen.queryByText('View Contract Details →')).not.toBeInTheDocument();
    expect(screen.queryByText('Externally Owned Account (EOA)')).not.toBeInTheDocument();
  });

  it('labels an EIP-7702 proxy row as a delegated account', async () => {
    const delegate = `0x${'ab'.repeat(20)}`;
    mocks.addressInfo.address = {
      isContract: true,
      isProxy: true,
      proxyType: 'eip7702',
      implementationAddress: delegate,
    };
    mocks.contractCode = `0xef0100${delegate.slice(2)}`;

    renderPage();

    expect(await screen.findByText('EIP-7702 Delegated Account')).toBeInTheDocument();
    expect(screen.queryByText('eip7702')).not.toBeInTheDocument();
  });

  it('warns about an unknown data source instead of a trusted empty state when coverage is missing', async () => {
    mocks.addressTransactions = { transactions: [], total: 0 };

    renderPage();

    expect(await screen.findByText(/Transaction data source unknown/)).toBeInTheDocument();
    expect(screen.getByText(/history may be incomplete/)).toBeInTheDocument();
    expect(screen.getByText(/Verify on an external explorer/)).toBeInTheDocument();
    expect(screen.getAllByText('Routescan').length).toBe(2);
    expect(screen.queryByText('No transactions found')).not.toBeInTheDocument();
  });

  it('shows the partial-history banner above the table for heuristic coverage', async () => {
    mocks.addressTransactions = {
      transactions: mocks.mockTransactions,
      total: 42,
      coverage: 'partial',
      searchWindowBlocks: 600_000,
    };

    renderPage();

    expect(
      await screen.findByText(/Partial history - transactions are discovered heuristically/),
    ).toBeInTheDocument();
    expect(screen.getByText(/within the last 600,000 blocks/)).toBeInTheDocument();
    const routescanLinks = screen.getAllByText('Routescan');
    expect(routescanLinks.length).toBe(2);
  });

  it('shows the Indexed by note and hides the heuristic partial banner for an indexed result', async () => {
    mocks.addressTransactions = {
      transactions: mocks.mockTransactions,
      total: mocks.mockTransactions.length,
      coverage: 'partial',
      source: { kind: 'indexer', host: 'eth.blockscout.com' },
    };

    renderPage();

    expect(
      await screen.findByText(
        /Indexed by eth\.blockscout\.com — an external source, not the local RPC scan\. Coverage is partial: the provider's completeness cannot be verified here\./,
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/Partial history - transactions are discovered heuristically/),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('coverage-badge-toggle'));
    expect(screen.getByTestId('coverage-badge-detail')).toHaveTextContent(
      'indexed by eth.blockscout.com (external index source)',
    );
  });

  it('reports an empty indexed result as the source answer, never as an unknown data source', async () => {
    mocks.addressTransactions = {
      transactions: [],
      total: 0,
      coverage: 'partial',
      source: { kind: 'indexer', host: 'eth.blockscout.com' },
    };

    renderPage();

    expect(
      await screen.findByText('No transactions reported by eth.blockscout.com.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Transaction data source unknown/)).not.toBeInTheDocument();
    expect(screen.queryByText('No transactions found')).not.toBeInTheDocument();
  });

  it('warns when the configured index source failed and heuristic results are shown', async () => {
    mocks.addressTransactions = {
      transactions: mocks.mockTransactions,
      total: mocks.mockTransactions.length,
      coverage: 'partial',
      searchWindowBlocks: 600_000,
      indexerFallback: { host: 'eth.blockscout.com' },
    };

    renderPage();

    expect(await screen.findByTestId('indexer-fallback-banner')).toHaveTextContent(
      'External index source eth.blockscout.com failed — showing heuristic RPC results instead.',
    );
    expect(
      screen.getByText(/Partial history - transactions are discovered heuristically/),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('coverage-badge-toggle'));
    expect(screen.getByTestId('coverage-badge-detail')).toHaveTextContent(
      'external index source eth.blockscout.com failed — showing the heuristic RPC scan',
    );
  });

  it('clears the transaction cache and refetches the list after removing the index source', async () => {
    mocks.indexSources = {
      sources: [
        {
          chainId: 1,
          host: 'eth.blockscout.com',
          baseUrl: 'https://eth.blockscout.com/api',
          origin: 'db',
        },
      ],
      catalog: [],
    };
    const txRefetch = vi.fn();
    mocks.txRefetch = txRefetch;

    renderPage();

    expect(
      await screen.findByText('Index source: eth.blockscout.com (external indexer)'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('index-source-remove'));
    await waitFor(() => expect(mocks.removeIndexSource).toHaveBeenCalledWith(1));
    expect(mocks.clearAddressTransactionsCache).toHaveBeenCalled();
    expect(txRefetch).toHaveBeenCalled();
  });

  it('Search deeper escalates the window: 4x the effective one, passed to the tx query', async () => {
    mocks.addressTransactions = {
      transactions: mocks.mockTransactions,
      total: 42,
      coverage: 'partial',
      searchWindowBlocks: 600_000,
    };

    renderPage();

    const deeper = await screen.findByRole('button', { name: 'Search deeper' });
    expect(deeper).toBeEnabled();
    expect(mocks.txQueryArgs[4]).toBeUndefined();

    fireEvent.click(deeper);

    await waitFor(() => expect(mocks.txQueryArgs[4]).toBe(2_400_000));
  });

  it('Search deeper disables at the RPC budget cap and explains why via title', async () => {
    mocks.addressTransactions = {
      transactions: mocks.mockTransactions,
      total: 42,
      coverage: 'partial',
      searchWindowBlocks: 50_000_000,
    };

    renderPage();

    const deeper = await screen.findByRole('button', { name: 'Search deeper' });
    expect(deeper).toBeDisabled();
    expect(deeper).toHaveAttribute('title', 'maximum RPC budget reached');
  });

  it('writes the deepened window into ?window= where it survives pagination', async () => {
    mocks.addressTransactions = {
      transactions: mocks.mockTransactions,
      total: 25,
      coverage: 'partial',
      searchWindowBlocks: 600_000,
    };

    renderPage(`/chain/1/address/${mocks.testAddress}?page=2`);

    fireEvent.click(await screen.findByRole('button', { name: 'Search deeper' }));

    await waitFor(() =>
      expect(screen.getByTestId('search-probe')).toHaveTextContent('window=2400000'),
    );
    expect(screen.getByTestId('search-probe')).toHaveTextContent('page=2');
    expect(mocks.txQueryArgs[4]).toBe(2_400_000);

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(screen.getByTestId('search-probe')).toHaveTextContent('page=3'));
    expect(screen.getByTestId('search-probe')).toHaveTextContent('window=2400000');
    expect(mocks.txQueryArgs[4]).toBe(2_400_000);
  });

  it('seeds the search window from a shared ?window= deep link', async () => {
    renderPage(`/chain/1/address/${mocks.testAddress}?window=2400000`);

    await screen.findByRole('group', { name: 'Recent activity' });
    expect(mocks.txQueryArgs[4]).toBe(2_400_000);
  });

  it('degrades a malformed ?window= deep link to the default window', async () => {
    renderPage(`/chain/1/address/${mocks.testAddress}?window=abc`);

    await screen.findByRole('group', { name: 'Recent activity' });
    expect(mocks.txQueryArgs[4]).toBeUndefined();
  });

  it('renders the discovered total as a floor ("at least N") for partial coverage', async () => {
    mocks.addressTransactions = {
      transactions: mocks.mockTransactions,
      total: 42,
      coverage: 'partial',
      searchWindowBlocks: 600_000,
    };

    renderPage();

    expect(
      await screen.findByText('Page 1 of 5 • At least 42 transactions discovered'),
    ).toBeInTheDocument();
  });

  it('shows "No transactions on this page" — never the empty-state banners — when the page slid past the data', async () => {
    mocks.addressTransactions = {
      transactions: [],
      total: 25,
      coverage: 'partial',
      searchWindowBlocks: 600_000,
    };

    renderPage();

    expect(await screen.findByText('No transactions on this page')).toBeInTheDocument();
    expect(screen.getByText(/Partial history/)).toBeInTheDocument();
    expect(screen.queryByText('No transactions found')).not.toBeInTheDocument();
    expect(screen.queryByText(/Transaction data source unknown/)).not.toBeInTheDocument();
    expect(screen.getByText(/Page 1 of 3/)).toBeInTheDocument();
  });

  it('shows the honest zero-balance banner: sent count from the nonce, never a discovered-count claim', async () => {
    mocks.addressTransactions = {
      transactions: [],
      total: 0,
      coverage: 'none',
      reason: 'zero-balance',
    };

    renderPage();

    expect(
      await screen.findByText(/This address has sent 42 transactions \(nonce\)\./),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /Incoming activity cannot be scanned because the balance-history heuristic needs non-zero balance/,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/token activity is never scanned/)).toBeInTheDocument();
    expect(screen.getAllByText('Routescan').length).toBe(2);
    expect(screen.queryByText('No transactions found')).not.toBeInTheDocument();
  });

  it('explains that nonce=0 only rules out OUTGOING transactions, never claims no history', async () => {
    mocks.addressTransactions = {
      transactions: [],
      total: 0,
      coverage: 'partial',
      reason: 'no-outgoing-transactions',
    };

    renderPage();

    expect(await screen.findByText(/No OUTGOING transactions found\./)).toBeInTheDocument();
    expect(
      screen.getByText(/Incoming transactions are undetectable without a full indexer/),
    ).toBeInTheDocument();
    expect(screen.getByText(/check an external explorer/)).toBeInTheDocument();
    expect(screen.queryByText('No transactions found')).not.toBeInTheDocument();
    expect(screen.getAllByText('Routescan').length).toBe(2);
  });

  it('shows the search-failed banner with a retry affordance, never an empty result', async () => {
    mocks.addressTransactions = {
      transactions: [],
      total: 0,
      coverage: 'none',
      reason: 'search-failed',
    };
    const refetchSpy = vi.spyOn(mocks, 'txRefetch');

    renderPage();

    expect(await screen.findByText(/Transaction search failed \(timeout\)/)).toBeInTheDocument();
    expect(screen.getByText(/this is NOT an empty result/)).toBeInTheDocument();
    expect(screen.queryByText('No transactions found')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Retry search' }));
    expect(refetchSpy).toHaveBeenCalledTimes(1);
  });

  it('keeps the plain empty state for complete coverage', async () => {
    mocks.addressTransactions = {
      transactions: [],
      total: 0,
      coverage: 'complete',
      reason: 'no-transactions',
    };

    renderPage();

    expect(await screen.findByText('No transactions found')).toBeInTheDocument();
    expect(screen.queryByText(/Partial history/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Transaction data source unknown/)).not.toBeInTheDocument();
  });

  it('shows the unsupported-chain recovery state with CTAs for an invalid chain', async () => {
    renderPage(`/chain/999/address/${mocks.testAddress}`);

    expect(await screen.findByText(/Chain not supported/)).toBeInTheDocument();
    expect(screen.getByText(/chain ID 999/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to Mainnet' })).toHaveAttribute('href', '/chain/1');
    expect(screen.getByRole('heading', { name: 'Open a supported chain' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Polygon/ })).toHaveAttribute('href', '/chain/137');
  });

  const withBrokenChecksum = (address: string): string => {
    const checksummed = getAddress(address);
    for (let i = 2; i < checksummed.length; i++) {
      if (/[a-f]/.test(checksummed[i])) {
        return address.slice(0, i) + address[i].toUpperCase() + address.slice(i + 1);
      }
    }
    return address;
  };

  it('renders the page-level checksum guidance card for a bad-checksum address, with the lowercase recovery link', async () => {
    renderPage(`/chain/1/address/${withBrokenChecksum(mocks.testAddress)}`);

    expect(await screen.findByText(/This address has an invalid checksum/)).toBeInTheDocument();
    expect(screen.getByText(/Copy the address from a trusted source/)).toBeInTheDocument();
    const link = screen.getByRole('link', { name: /all-lowercase form/i });
    expect(link.getAttribute('href')).toBe(`/chain/1/address/${mocks.testAddress}`);
    expect(screen.queryByText('Overview')).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Recent activity' })).not.toBeInTheDocument();
  });

  it('renders the format-tier guidance for a malformed address, never checksum advice', async () => {
    renderPage(`/chain/1/address/0xGG${'11'.repeat(19)}`);

    expect(await screen.findByText(/Not a valid address format/)).toBeInTheDocument();
    expect(screen.queryByText(/invalid checksum/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /all-lowercase form/i })).not.toBeInTheDocument();
    expect(screen.queryByText('Overview')).not.toBeInTheDocument();
  });

  it('passes query errors through verbatim for a valid address — the invalid-address guidance is address-driven, never message-driven', async () => {
    mocks.realTime = {
      data: undefined,
      loading: false,
      fetching: false,
      error: new Error('Invalid address'),
    };

    renderPage();

    expect(await screen.findByText('Error: Invalid address')).toBeInTheDocument();
    expect(screen.queryByText(/This address has an invalid checksum/)).not.toBeInTheDocument();
  });

  it('renders the raw tx error verbatim for a valid address (no message sniffing)', async () => {
    mocks.addressTxError = new Error('Invalid address');

    renderPage();

    expect(await screen.findByText('Invalid address')).toBeInTheDocument();
    expect(screen.queryByText(/This address has an invalid checksum/)).not.toBeInTheDocument();
    expect(screen.queryByText('No transactions found')).not.toBeInTheDocument();
  });

  it('attributes missing indexed fields when the backend is unreachable, and classifies Type from the RPC read', async () => {
    mocks.infoError = new ApiError('Backend not connected — indexed data unavailable', 0);
    mocks.contractCode = '0x';

    renderPage();

    expect(await screen.findByText(/Indexed address details are unavailable/)).toBeInTheDocument();
    expect(screen.getByText(/still come from the live chain RPC/)).toBeInTheDocument();
    expect(screen.getByText('Externally Owned Account (EOA)')).toBeInTheDocument();
    expect(screen.queryByText(/Error: Backend not connected/)).not.toBeInTheDocument();
  });

  it('keeps Unknown honest when both channels fail, with the page error card and the offline attribution', async () => {
    mocks.infoError = new ApiError('Backend not connected — indexed data unavailable', 0);
    mocks.contractCodeError = new Error('RPC read failed');

    renderPage();

    expect(
      await screen.findByText('Error: Backend not connected — indexed data unavailable'),
    ).toBeInTheDocument();
    expect(screen.getByText(/Indexed address details are unavailable/)).toBeInTheDocument();
    expect(screen.getByText('Unknown')).toBeInTheDocument();
    expect(screen.queryByText('Externally Owned Account (EOA)')).not.toBeInTheDocument();
  });

  it('does not run the tx history scan for a transfers-only deep link', async () => {
    renderPage(`/chain/1/address/${mocks.testAddress}?tab=transfers`);

    expect(await screen.findByRole('columnheader', { name: 'Amount' })).toBeInTheDocument();
    expect(mocks.txQueryArgs[0]).toBe(0);
  });

  it('re-enables the tx scan when switching back to the transactions tab', async () => {
    renderPage(`/chain/1/address/${mocks.testAddress}?tab=transfers`);

    await screen.findByRole('columnheader', { name: 'Amount' });
    expect(mocks.txQueryArgs[0]).toBe(0);

    fireEvent.click(screen.getByRole('button', { name: 'Transactions' }));

    expect(await screen.findByRole('columnheader', { name: 'Value' })).toBeInTheDocument();
    expect(mocks.txQueryArgs[0]).toBe(1);
  });

  it('never converges ?page= while sitting on the transfers tab', async () => {
    mocks.addressTransactions = {
      transactions: [],
      total: 25,
      coverage: 'complete',
    };

    renderPage(`/chain/1/address/${mocks.testAddress}?tab=transfers&page=5`);

    expect(await screen.findByRole('columnheader', { name: 'Amount' })).toBeInTheDocument();
    expect(screen.getByTestId('search-probe')).toHaveTextContent('page=5');
  });

  it('keeps the plain error banner for unrelated failures', async () => {
    mocks.realTime = {
      data: undefined,
      loading: false,
      fetching: false,
      error: new Error('RPC timeout'),
    };

    renderPage();

    expect(await screen.findByText('Error: RPC timeout')).toBeInTheDocument();
    expect(screen.queryByText(/invalid checksum/i)).not.toBeInTheDocument();
  });
});

describe('Token Holdings (discovered) overview section', () => {
  beforeEach(() => {
    mocks.tokenTransfers = {
      transfers: [
        {
          txHash: '0xfeed0000feed0000feed0000feed0000feed0000feed0000feed0000feed0000',
          blockNumber: 18_000_002,
          logIndex: 3,
          token: '0x9999999999999999999999999999999999999999',
          standard: 'erc1155-single',
          from: mocks.testAddress,
          to: '0xabcdefabcdefabcdefabcdefabcdefabcdefabcd',
          value: '3',
          tokenIds: ['5'],
          amounts: ['3'],
          direction: 'out',
        },
      ],
      nextCursor: null,
      coverage: 'complete',
      windowBlocks: 100_000,
    };
    mocks.tokenTransfersLoading = false;
  });

  it('shows the not-scanned hint with a scan CTA and no holding rows by default', async () => {
    renderPage();

    expect(await screen.findByText('Token Holdings (discovered)')).toBeInTheDocument();
    expect(
      screen.getByText('Token transfers have not been scanned for this address.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Scan Token Transfers' })).toBeInTheDocument();
    expect(screen.queryByText('ID 5 × -3')).not.toBeInTheDocument();
    expect(screen.queryByText(/Based on discovered transfers/)).not.toBeInTheDocument();
  });

  it('aggregates the scanned fixture into a holding row linking to the contract view, with the completeness caveat', async () => {
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Scan Token Transfers' }));

    const row = await screen.findByText('ID 5 × -3');
    expect(row.closest('a')?.getAttribute('href')).toBe(
      '/chain/1/contract/0x9999999999999999999999999999999999999999',
    );
    expect(
      screen.getByText('Based on discovered transfers — may be incomplete'),
    ).toBeInTheDocument();
  });

  it('renders no USD estimate when no holdings row is priceable — the price layer is never even consulted', async () => {
    resetPricesForTests();
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    try {
      renderPage();

      fireEvent.click(await screen.findByRole('button', { name: 'Scan Token Transfers' }));

      await screen.findByText('ID 5 × -3');
      expect(
        screen.getByText('Based on discovered transfers — may be incomplete'),
      ).toBeInTheDocument();

      const llamaCalls = fetchSpy.mock.calls.filter(([url]) =>
        String(url).includes('coins.llama.fi'),
      );
      expect(llamaCalls).toHaveLength(0);
      expect(screen.queryByText('Estimated value')).not.toBeInTheDocument();
      expect(screen.queryByText(/\$/)).not.toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
      resetPricesForTests();
    }
  });
});

describe('Overview summary stats row', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.addressTransactions = {
      transactions: mocks.mockTransactions,
      total: mocks.mockTransactions.length,
    };
    mocks.balanceHistoryPage = {
      chainId: 1,
      address: mocks.testAddress,
      transactions: mocks.mockTransactions,
      total: mocks.mockTransactions.length,
    };
  });

  it('renders FIRST/LAST SEEN and TOTAL IN/OUT over the discovered fixture, with the window caveat', async () => {
    renderPage();
    await screen.findByText('First Seen');
    expect(screen.getByText('First Seen').nextElementSibling).toHaveTextContent('2024');
    expect(screen.getByText('Last Seen').nextElementSibling).toHaveTextContent('2024');
    expect(screen.getByText('Total In').nextElementSibling).toHaveTextContent('0.5000 ETH');
    expect(screen.getByText('Total Out').nextElementSibling).toHaveTextContent('1.0000 ETH');
    expect(screen.getByTestId('summary-stats-row')).toHaveTextContent(
      /the 2 discovered transactions of the selected window/,
    );
  });

  it('renders nothing when the discovered set is empty', async () => {
    mocks.addressTransactions = { transactions: [], total: 0 };
    mocks.balanceHistoryPage = {
      chainId: 1,
      address: mocks.testAddress,
      transactions: [],
      total: 0,
    };
    renderPage();
    await screen.findByRole('heading', { name: 'Overview' });
    expect(screen.queryByTestId('summary-stats-row')).not.toBeInTheDocument();
    expect(screen.queryByText('Total In')).not.toBeInTheDocument();
    expect(screen.queryByText('First Seen')).not.toBeInTheDocument();
  });

  it('lifts the coverage badge line when the payload carries a completed genesis deep scan', async () => {
    mocks.addressTransactions = {
      transactions: mocks.mockTransactions,
      total: mocks.mockTransactions.length,
      coverage: 'partial',
      deepScan: {
        status: 'complete',
        fromBlock: 0,
        toBlock: 18_000_000,
        cursorBlock: 18_000_000,
        blocksWalked: 18_000_001,
        blocksTotal: 18_000_001,
        txsFound: 2,
        errorMessage: null,
        coverage: 'complete',
        updatedAt: '2026-09-24T00:00:00.000Z',
      },
    };
    renderPage();
    await screen.findByRole('heading', { name: 'Overview' });
    fireEvent.click(screen.getByTestId('coverage-badge-toggle'));
    expect(screen.getByTestId('coverage-badge-detail')).toHaveTextContent('complete (deep scan)');
  });
});
