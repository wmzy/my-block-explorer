import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter, View, createRoutes } from '@native-router/react';
import AddressView from '@/views/Address';
import { setLocale } from '@/i18n/locale';

const mocks = vi.hoisted(() => {
  const testAddress = '0x1234567890abcdef1234567890abcdef12345678';
  const transactions = [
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
    phishing?: { tag: string; labels: string; sourceChainId: number };
  };
  type LabelRecord = {
    chainId: number;
    address: string;
    label: string | null;
    note: string | null;
    source: 'builtin' | 'user' | 'pack';
    updatedAt?: string | null;
  };
  type TxPage = {
    transactions: typeof transactions;
    total: number;
    coverage?: 'complete' | 'partial' | 'none';
    reason?: string;
    searchWindowBlocks?: number;
    source?: { kind: 'indexer'; host: string };
    indexerFallback?: { host: string };
  };
  type BalanceHistoryPage = {
    chainId: number;
    address: string;
    transactions: typeof transactions;
    total: number;
  };
  const settledRealTime = {
    data: {
      chainId: 1,
      balance: '1.5',
      balanceWei: '1500000000000000000',
      transactionCount: 42,
      latestBlock: 18000000,
    },
    loading: false,
    fetching: false,
    error: undefined as Error | undefined,
  };
  const addressRecord: AddressRecord = { isContract: false };
  const txPage: TxPage = {
    transactions,
    total: transactions.length,
    coverage: 'complete',
  };
  return {
    testAddress,
    transactions,
    addressRecord,
    txPage,
    realTime: settledRealTime,
    balanceHistoryPage: undefined as BalanceHistoryPage | undefined,
    labelQuery: {
      data: undefined as LabelRecord | undefined,
      loading: false,
      fetching: false,
      error: undefined as Error | undefined,
      refetch: vi.fn<() => Promise<undefined>>(async () => undefined),
    },
    saveLabel: vi.fn<
      (chainId: number, address: string, label: string | null, note: string | null) => Promise<void>
    >(async () => undefined),
    deleteLabel: vi.fn<(chainId: number, address: string) => Promise<void>>(async () => undefined),
    apiBase: 'http://localhost:8201',
    clearAddressTransactionsCache: vi.fn<() => void>(),
  };
});

vi.mock('@/components/TopNavigation', () => ({
  default: ({ currentChainId }: { currentChainId: number }) => (
    <div data-testid="top-navigation">
      TopNav chain=
      {currentChainId}
    </div>
  ),
}));

vi.mock('@/config/chains', () => ({
  ensureBuiltInChainsLoaded: () => Promise.resolve(),
  getChainInfo: (chainId: number) => {
    if (chainId === 1) return { id: 1, name: 'Ethereum', nativeCurrency: { symbol: 'ETH' } };
    return null;
  },
  getChainName: (chainId: number) =>
    chainId === 1 ? 'Ethereum' : chainId === 137 ? 'Polygon' : 'Unknown',
  getChainSymbol: (chainId: number) => (chainId === 1 ? 'ETH' : 'UNKNOWN'),
  getNativeDecimals: () => 18,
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
    data: {
      chainId: 1,
      chainName: 'Ethereum',
      address: mocks.addressRecord,
      timestamp: '2026-01-01T00:00:00Z',
    },
    loading: false,
    fetching: false,
    error: undefined,
  }),
  useAddressTransactions: () => ({
    data: mocks.txPage,
    loading: false,
    fetching: false,
    error: undefined,
    refetch: () => undefined,
  }),
}));

vi.mock('@/services/indexSources', () => ({
  useIndexSources: () => ({
    data: { sources: [], catalog: [] },
    loading: false,
    fetching: false,
    error: undefined,
    refetch: () => undefined,
  }),
  addIndexSource: async () => ({ success: true, action: 'created' }),
  removeIndexSource: async () => ({ success: true }),
}));

vi.mock('@/services/addressRealTime', () => ({
  useRealTimeAddressData: () => ({ ...mocks.realTime, refetch: () => undefined }),
  useContractCode: () => ({
    data: undefined,
    loading: false,
    fetching: false,
    error: undefined,
  }),
}));

vi.mock('@/services/ens', () => ({
  useEnsName: () => ({ data: null, loading: false }),
  useEnsAvatar: () => ({ data: null, loading: false }),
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
    data: undefined,
    loading: false,
    fetching: false,
    error: undefined,
    refetch: () => undefined,
  }),
  requestTokenTransfersRefresh: () => undefined,
}));

vi.mock('@/util/format', async importOriginal => ({
  ...(await importOriginal<typeof import('@/util/format')>()),
  formatRelativeTime: () => '3 min ago',
}));

vi.mock('@/util/apiBase', () => ({
  getApiBase: () => mocks.apiBase,
}));

vi.mock('@/views/Address/InternalTxns', () => ({
  default: () => <div data-testid="internal-txns-stub" />,
}));

vi.mock('@/views/Address/BalanceHistory', async importOriginal => {
  const actual = await importOriginal<typeof import('@/views/Address/BalanceHistory')>();
  return {
    ...actual,
    useBalanceHistoryQuery: () => ({
      data: mocks.balanceHistoryPage,
      loading: false,
      fetching: false,
      error: undefined,
      refetch: () => undefined,
    }),
  };
});

vi.mock('@/services/labels', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/labels')>();
  return {
    ...actual,
    useAddressLabel: () => mocks.labelQuery,
    saveAddressLabel: mocks.saveLabel,
    deleteAddressLabel: mocks.deleteLabel,
  };
});

const routes = createRoutes([
  {
    path: '/chain/:chainId/address/:address',
    component: () => Promise.resolve(AddressView),
  },
]);

const renderPage = () =>
  render(
    <MemoryRouter routes={routes} initialEntries={[`/chain/1/address/${mocks.testAddress}`]}>
      <View />
    </MemoryRouter>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  mocks.addressRecord = { isContract: false };
  mocks.txPage = {
    transactions: mocks.transactions,
    total: mocks.transactions.length,
    coverage: 'complete',
  };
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
  mocks.balanceHistoryPage = {
    chainId: 1,
    address: mocks.testAddress,
    transactions: mocks.transactions,
    total: mocks.transactions.length,
  };
  mocks.labelQuery = {
    data: undefined,
    loading: false,
    fetching: false,
    error: undefined,
    refetch: vi.fn<() => Promise<undefined>>(async () => undefined),
  };
});

describe('Address domain in zh-CN', () => {
  it('renders the Chinese page title, overview fields and per-source coverage details', async () => {
    setLocale('zh-CN');
    renderPage();

    expect(await screen.findByRole('heading', { level: 1, name: '地址详情' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '概览' })).toBeInTheDocument();
    expect(screen.getByText('余额')).toBeInTheDocument();
    expect(screen.getByText('转出交易（nonce）')).toBeInTheDocument();
    expect(screen.getByText('外部账户（EOA）')).toBeInTheDocument();
    expect(screen.getByText('外部工具')).toBeInTheDocument();
    expect(screen.getByTestId('coverage-badge')).toHaveTextContent('数据覆盖度：');

    fireEvent.click(screen.getByTestId('coverage-badge-toggle'));
    const detail = screen.getByTestId('coverage-badge-detail');
    expect(detail).toHaveTextContent('余额与 nonce：在最新区块实时从链上 RPC 读取');
    expect(detail).toHaveTextContent('交易历史：已确认外部交易的完整发现');
    expect(detail).toHaveTextContent('代币转账：尚未扫描');
    expect(detail).toHaveTextContent('持仓与 NFT：尚未计算');

    expect(screen.getByRole('button', { name: '交易' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '代币转账' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '内部交易' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '刷新' })).toBeInTheDocument();
    expect(screen.getByTestId('tx-export-csv')).toHaveTextContent('导出 CSV');
    expect(screen.getByText('首次出现')).toBeInTheDocument();
    expect(screen.getByTestId('summary-stats-row')).toHaveTextContent(
      '◍ 统计所选窗口内的已发现的 2 笔交易——并非全生命周期总量。',
    );
  });

  it('renders the Chinese phishing warning with a named source chain and labels', async () => {
    setLocale('zh-CN');
    mocks.addressRecord = {
      isContract: false,
      phishing: { tag: 'phishing', labels: 'scam', sourceChainId: 137 },
    };
    renderPage();

    const warning = await screen.findByTestId('phishing-warning');
    expect(warning).toHaveTextContent(
      '已知钓鱼地址——已被 Forta 钓鱼数据集标记（链 137）：phishing（scam）。请勿向此地址转入资金。',
    );
  });

  it('falls back to the mainnet name and the unnamed tag when the phishing flag has no metadata', async () => {
    setLocale('zh-CN');
    mocks.addressRecord = {
      isContract: false,
      phishing: { tag: '  ', labels: '', sourceChainId: 1 },
    };
    renderPage();

    const warning = await screen.findByTestId('phishing-warning');
    expect(warning).toHaveTextContent(
      '已知钓鱼地址——已被 Forta 钓鱼数据集标记（Ethereum Mainnet）：未命名标签。请勿向此地址转入资金。',
    );
  });

  it('renders the Chinese label editor and saves through the unchanged label API', async () => {
    setLocale('zh-CN');
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: '+ 添加标签或备注' }));
    expect(screen.getByPlaceholderText('标签（可选）')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('备注（可选）')).toBeInTheDocument();
    const save = screen.getByRole('button', { name: '保存' });
    expect(save).toBeDisabled();
    expect(save).toHaveAttribute('title', '请输入标签或备注');
    expect(screen.getByRole('button', { name: '取消' })).toBeInTheDocument();

    fireEvent.change(screen.getByTestId('label-input'), { target: { value: 'Treasury' } });
    expect(save).toBeEnabled();
    fireEvent.click(save);
    await waitFor(() =>
      expect(mocks.saveLabel).toHaveBeenCalledWith(1, mocks.testAddress, 'Treasury', null),
    );
    await waitFor(() => expect(mocks.labelQuery.refetch).toHaveBeenCalled());
  });

  it('renders the saved Chinese label marks and edit affordance', async () => {
    setLocale('zh-CN');
    mocks.labelQuery.data = {
      chainId: 1,
      address: mocks.testAddress,
      label: 'Treasury',
      note: 'Ops wallet',
      source: 'builtin',
      updatedAt: '2026-01-01T00:00:00Z',
    };
    renderPage();

    expect(await screen.findByTestId('label-chip')).toHaveTextContent('Treasury');
    expect(screen.getByTestId('label-builtin-mark')).toHaveTextContent('内置');
    expect(screen.getByRole('button', { name: '编辑标签' })).toBeInTheDocument();
  });

  it('switches the rendered address page live from English to Chinese', async () => {
    renderPage();

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Address Details' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Overview' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Transactions' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Token Transfers' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Internal Txns' })).toBeInTheDocument();
    expect(screen.getByText('First Seen')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Jump to sections' })).toBeInTheDocument();

    act(() => setLocale('zh-CN'));

    expect(screen.getByRole('heading', { level: 1, name: '地址详情' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Address Details' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '概览' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '交易' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '代币转账' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '内部交易' })).toBeInTheDocument();
    expect(screen.getByText('首次出现')).toBeInTheDocument();
    expect(screen.getByText('转入总量')).toBeInTheDocument();
    expect(screen.getByTestId('coverage-badge')).toHaveTextContent('数据覆盖度');
    const nav = screen.getByRole('navigation', { name: '跳转到各部分' });
    expect(within(nav).getByRole('link', { name: '交易' })).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: '概览' })).toBeInTheDocument();
  });
});
