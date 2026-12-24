import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MemoryRouter, View, createRoutes } from '@native-router/react';
import { getAddress } from 'viem';
import './pages/helpers/topNavigationMock';
import './pages/helpers/home/formatRelativeTimeMock';
import {
  mockUseLatestBlocksFeed,
  mockUseLatestTransactionsFeed,
} from './pages/helpers/home/homeFeedMock';
import { mockUseGasHistory } from './pages/helpers/home/gasHistorySpreadMock';
import { okSnapshot } from './pages/helpers/home/gasHistoryFixtures';
import { renderHome } from './pages/helpers/home/renderHome';
import { setLocale } from '@/i18n/locale';
import { gasWindowLabel } from '@/services/gasHistory';
import { GettingStarted } from '@/views/Home/GettingStarted';
import Watchlist from '@/views/Home/Watchlist';
import { createRpcClient } from '@/util/realTimeData';
import { formatAddress } from '@/util/format';

const watchMocks = vi.hoisted(() => ({
  subscriptions: [] as Array<{
    chainId: number;
    address: string;
    label: string | null;
    lastProcessedBlock: string | null;
    webhookUrl: string | null;
    webhookStatus: string | null;
    webhookLastAt: string | null;
    createdAt: string | null;
    updatedAt: string | null;
  }>,
  refetch: vi.fn(async () => undefined),
  onBlock: null as ((block: { number: string; hash: string }) => void) | null,
}));

vi.mock('@/config/chains', () => ({
  ensureBuiltInChainsLoaded: () => Promise.resolve(),
  getChainInfo: (chainId: number) => {
    if (chainId === 1) return { id: 1, name: 'Ethereum', nativeCurrency: { symbol: 'ETH' } };
    if (chainId === 11155111)
      return { id: 11155111, name: 'Sepolia', nativeCurrency: { symbol: 'ETH' } };
    return null;
  },
  getChainSymbol: () => 'ETH',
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

vi.mock('@/services/liveChain', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/liveChain')>();
  return {
    ...actual,
    useLiveBlockEvents: (
      _chainId: number,
      onBlock: (block: { number: string; hash: string }) => void,
    ) => {
      watchMocks.onBlock = onBlock;
    },
    useWatchEvents: () => undefined,
  };
});

vi.mock('@/util/realTimeData', async importOriginal => {
  const actual = await importOriginal<typeof import('@/util/realTimeData')>();
  return { ...actual, createRpcClient: vi.fn() };
});

vi.mock('@/services/watch', () => ({
  WATCH_FEED_ITEMS: 10,
  useWatchSubscriptions: () => ({
    data: watchMocks.subscriptions,
    loading: false,
    fetching: false,
    error: undefined,
    refetch: watchMocks.refetch,
  }),
  saveWatchSubscription: vi.fn(),
  deleteWatchSubscription: vi.fn(),
  fetchWatchEvents: vi.fn(async () => []),
  watchEventKey: (event: { chainId: number; txHash?: string | null; logIndex?: number }) =>
    `${event.chainId}:${event.txHash ?? ''}:${event.logIndex ?? 0}`,
}));

class FakeNotification {
  static instances: FakeNotification[] = [];
  static permission: NotificationPermission = 'default';
  static requestPermission = vi.fn(async () => 'granted');
  readonly title: string;
  readonly body: string;
  readonly tag: string;
  constructor(title: string, options?: NotificationOptions) {
    this.title = title;
    this.body = options?.body ?? '';
    this.tag = options?.tag ?? '';
    FakeNotification.instances.push(this);
  }
}

const WATCHED = getAddress('0x1111111111111111111111111111111111111111');
const TX_HASH = '0xtx0000000000000000000000000000000000000000000000000000000000001';

const BLOCK = {
  number: '100',
  hash: '0xblockhash00000000000000000000000000000000000000000000000000000',
  parentHash: '0xparent0000000000000000000000000000000000000000000000000',
  timestamp: '2026-09-20T00:00:00.000Z',
  miner: '0x1111111111111111111111111111111111111111',
  gasUsed: '15000000',
  gasLimit: '30000000',
  baseFeePerGas: '20000000000',
  transactionCount: 42,
  sizeBytes: 12345,
};

const blocksFeedData = {
  blocks: [BLOCK],
  latestBlockNumber: 100n,
  gasPrice: 20000000000n,
};

const transactionsFeedData = [
  {
    hash: TX_HASH,
    blockNumber: 100,
    transactionIndex: 0,
    fromAddress: '0x1111111111111111111111111111111111111111',
    toAddress: '0x2222222222222222222222222222222222222222',
    value: '1000000000000000000',
    timestamp: undefined,
    gasUsed: '21000',
    effectiveGasPrice: '1000000000',
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  watchMocks.subscriptions = [];
  watchMocks.onBlock = null;
  mockUseLatestBlocksFeed.mockReturnValue({ data: undefined, loading: false });
  mockUseLatestTransactionsFeed.mockReturnValue({ data: undefined, loading: false });
  mockUseGasHistory.mockReturnValue({ data: undefined, loading: false });
  FakeNotification.instances = [];
  FakeNotification.permission = 'default';
  FakeNotification.requestPermission.mockResolvedValue('granted');
  vi.stubGlobal('Notification', FakeNotification);
  vi.mocked(createRpcClient).mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Home page (zh-CN)', () => {
  it('localizes hero, stats, feed rows and the gas panel with plural estimates', async () => {
    setLocale('zh-CN');
    mockUseLatestBlocksFeed.mockReturnValue({
      data: blocksFeedData,
      loading: false,
      dataUpdatedAt: Date.now(),
    });
    mockUseLatestTransactionsFeed.mockReturnValue({
      data: transactionsFeedData,
      loading: false,
      dataUpdatedAt: Date.now(),
    });
    mockUseGasHistory.mockReturnValue({ data: okSnapshot({}), loading: false });

    renderHome('/chain/1');

    expect(await screen.findByText('Ethereum 区块浏览器')).toBeInTheDocument();
    expect(screen.getByText(/链 ID：1 · ETH/)).toBeInTheDocument();
    expect(screen.getByText('最新区块中的交易数')).toBeInTheDocument();
    expect(screen.getByText('20.00 Gwei')).toBeInTheDocument();

    expect(screen.getByText(/^矿工/)).toHaveTextContent('矿工 0x1111...1111');
    expect(screen.getByText('42 笔交易')).toBeInTheDocument();
    expect(screen.getByText('基础费用：20.0000 Gwei · 大小：12,345 B')).toBeInTheDocument();
    expect(screen.getByText('区块 100')).toBeInTheDocument();
    expect(screen.getByText(/^来自/)).toHaveTextContent('来自 0x1111...1111 → 0x2222...2222');
    expect(screen.getByText('费用：0.000021 ETH')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '查看全部区块 →' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '查看全部交易 →' })).toBeInTheDocument();
    expect(screen.getByTestId('live-mode-indicator')).toHaveTextContent(/实时|轮询/);

    expect(
      screen.getByRole('img', { name: /每单位 gas 的基础费用，最近 120 个区块/ }),
    ).toBeVisible();
    expect(screen.getByText('慢')).toBeVisible();
    expect(screen.getByText('标准')).toBeVisible();
    expect(screen.getByText('快')).toBeVisible();
    expect(screen.getByText('0.8 gwei')).toBeVisible();
    expect(screen.getByText('~5 个区块（预估）')).toBeVisible();
    expect(screen.getByText('~2 个区块（预估）')).toBeVisible();
    expect(screen.getByText('~1 个区块（预估）')).toBeVisible();
    expect(
      screen.getByText('打包估算来自最近 10 个抽样区块实际支付的优先费——绝非承诺'),
    ).toBeVisible();
    expect(screen.getByText('优先费 · 第 25/50/75 百分位奖励')).toBeVisible();
  });

  it('localizes the stale banner, retry button, unavailable tooltip and gas-unavailable reason', async () => {
    setLocale('zh-CN');
    mockUseLatestBlocksFeed.mockReturnValue({
      data: undefined,
      loading: false,
      error: new Error('rpc down'),
      dataUpdatedAt: Date.now(),
      refetch: vi.fn(),
    });
    mockUseLatestTransactionsFeed.mockReturnValue({
      data: [],
      loading: false,
      dataUpdatedAt: Date.now(),
    });
    mockUseGasHistory.mockReturnValue({
      data: { status: 'unavailable', chainId: 1, reason: 'method-not-supported' },
      loading: false,
    });

    renderHome('/chain/1');

    expect(
      await screen.findByText('实时数据不可用——正在显示 2 min ago 的数据'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '重试' })).toBeInTheDocument();
    expect(screen.getAllByTitle('不可用')).toHaveLength(4);
    expect(screen.getByTestId('gas-unavailable')).toHaveTextContent(
      '此 RPC 无法提供 gas 历史——该端点未实现 eth_feeHistory。',
    );
    expect(screen.getByRole('link', { name: '查看全部交易 →' })).toBeInTheDocument();
  });

  it('re-renders home copy when the locale switches live', async () => {
    mockUseLatestBlocksFeed.mockReturnValue({
      data: blocksFeedData,
      loading: false,
      dataUpdatedAt: Date.now(),
    });
    mockUseLatestTransactionsFeed.mockReturnValue({
      data: [],
      loading: false,
      dataUpdatedAt: Date.now(),
    });
    mockUseGasHistory.mockReturnValue({ data: okSnapshot({}), loading: false });

    renderHome('/chain/1');

    expect(await screen.findByText('Ethereum Explorer')).toBeInTheDocument();
    expect(screen.getByText('Latest Block')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View all blocks →' })).toBeInTheDocument();
    expect(screen.getByText('Slow')).toBeVisible();

    act(() => {
      setLocale('zh-CN');
    });

    expect(screen.getByText('Ethereum 区块浏览器')).toBeInTheDocument();
    expect(screen.getByText('最新区块中的交易数')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '查看全部区块 →' })).toBeInTheDocument();
    expect(screen.getByText('最近区块中没有交易')).toBeInTheDocument();
    expect(screen.getByText('慢')).toBeVisible();
  });
});

describe('Watchlist (zh-CN)', () => {
  it('localizes subscription rows, actions, live matches and the notification body', async () => {
    setLocale('zh-CN');
    FakeNotification.permission = 'granted';
    watchMocks.subscriptions = [
      {
        chainId: 1,
        address: WATCHED.toLowerCase(),
        label: 'Treasury',
        lastProcessedBlock: '99',
        webhookUrl: 'https://discord.com/api/webhooks/1/token',
        webhookStatus: null,
        webhookLastAt: null,
        createdAt: null,
        updatedAt: null,
      },
    ];
    vi.mocked(createRpcClient).mockResolvedValue({
      getBlock: async () => ({
        transactions: [{ hash: TX_HASH, from: WATCHED, to: null }],
      }),
    } as never);

    const Panel = () => <Watchlist chainId={1} live />;
    render(
      <MemoryRouter
        routes={createRoutes([{ path: '/', component: () => Panel }])}
        initialEntries={['/']}
      >
        <View />
      </MemoryRouter>,
    );

    expect(await screen.findByText('监听（本地后端）')).toBeInTheDocument();
    expect(screen.getByText('监听列表——实时匹配')).toBeInTheDocument();
    expect(screen.getByText('通知已开启。')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('0x… 要监听的地址')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '添加' })).toBeInTheDocument();
    expect(screen.getByText(/Treasury · 0x/)).toBeInTheDocument();
    expect(screen.getByText('webhook 待处理')).toBeInTheDocument();
    expect(screen.getByText('已处理至区块 99')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '清除 webhook' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '移除' })).toBeInTheDocument();
    expect(screen.getByText(/地址来自下方的后端订阅/)).toBeInTheDocument();

    await act(async () => {
      watchMocks.onBlock?.({ number: '100', hash: '0xblock' });
    });
    await act(async () => {});

    expect(await screen.findByText(/在区块 100 中/)).toBeInTheDocument();
    expect(FakeNotification.instances).toHaveLength(1);
    expect(FakeNotification.instances[0]?.title).toBe('监听列表动态');
    expect(FakeNotification.instances[0]?.body).toBe(
      `${formatAddress(WATCHED)} 在区块 100 中 · 交易 ${TX_HASH}`,
    );
  });
});

describe('GettingStarted (zh-CN)', () => {
  const BlankPage = () => null;

  it('localizes steps, links, run modes, docs line and dismiss button', () => {
    setLocale('zh-CN');
    const onDismiss = vi.fn();
    render(
      <MemoryRouter
        routes={createRoutes([{ path: '/', component: () => BlankPage }])}
        initialEntries={['/']}
      >
        <GettingStarted onDismiss={onDismiss} backendConnected />
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: '三步上手' })).toBeInTheDocument();
    expect(
      screen.getByText(
        '已连接到你的本地后端——索引类功能（事件范围、标签、缓存的源代码、深度扫描）均已可用。',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '关闭上手指南' })).toBeInTheDocument();
    expect(screen.getByText('选择网络')).toBeInTheDocument();
    expect(screen.getByText('探索')).toBeInTheDocument();
    expect(screen.getByText('如实解读数据')).toBeInTheDocument();
    expect(screen.getByText(/^浏览你所在链的/)).toHaveTextContent(
      '浏览你所在链的最新区块或合约目录。',
    );
    expect(screen.getByRole('link', { name: '最新区块' })).toHaveAttribute(
      'href',
      '/chain/1/blocks',
    );
    expect(screen.getByRole('link', { name: '合约目录' })).toHaveAttribute(
      'href',
      '/chain/1/contracts',
    );
    expect(screen.getByRole('link', { name: '这些覆盖度等级是什么意思？' })).toHaveAttribute(
      'href',
      '/about/coverage',
    );
    expect(
      screen.getByRole('heading', { name: '运行本区块浏览器的三种方式' }),
    ).toBeInTheDocument();
    expect(screen.getByText('仅 RPC（无后端）')).toBeInTheDocument();
    expect(screen.getByText('本地后端')).toBeInTheDocument();
    expect(screen.getByText('共享部署')).toBeInTheDocument();
    expect(screen.getByText('npx my-block-explorer --port 8201')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '复制' })).toBeInTheDocument();
    expect(screen.getByText(/^完整安装指南：/)).toHaveTextContent(
      '完整安装指南：docs/INSTALLATION.md',
    );
    expect(screen.getByRole('link', { name: 'docs/INSTALLATION.md' })).toHaveAttribute(
      'href',
      'https://github.com/wmzy/my-block-explorer/blob/main/docs/INSTALLATION.md',
    );

    fireEvent.click(screen.getByRole('button', { name: '不再显示' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});

describe('gasWindowLabel (zh-CN)', () => {
  it('localizes the gas window label and plural wording', () => {
    setLocale('zh-CN');
    expect(gasWindowLabel(100, 219)).toBe('最近 120 个区块 · #100–#219');
    expect(gasWindowLabel(5, 5)).toBe('最近 1 个区块 · #5–#5');
    expect(gasWindowLabel(10, 9)).toBe('无区块');

    setLocale('en');
    expect(gasWindowLabel(100, 219)).toBe('last 120 blocks · #100–#219');
    expect(gasWindowLabel(5, 5)).toBe('last 1 block · #5–#5');
    expect(gasWindowLabel(10, 9)).toBe('no blocks');
  });
});

describe('UnsupportedChainState (zh-CN)', () => {
  it('localizes the unsupported and invalid chain states', async () => {
    setLocale('zh-CN');

    const unsupported = renderHome('/chain/999999');

    expect(await screen.findByText(/链不受支持/)).toBeInTheDocument();
    expect(screen.getByText(/链 ID 999999/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '前往 Mainnet' })).toHaveAttribute('href', '/chain/1');
    expect(screen.getByRole('heading', { name: '打开一条受支持的链' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Polygon/ })).toHaveAttribute('href', '/chain/137');
    expect(screen.getByText('链 ID：137')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '通过 RPC 接入此链' })).toBeInTheDocument();
    expect(screen.getByText(/在运行一条本区块浏览器不认识的链/)).toBeInTheDocument();

    unsupported.unmount();

    renderHome('/chain/abc');

    expect(await screen.findByText(/链 ID 无效/)).toBeInTheDocument();
    expect(screen.getByText(/"abc" 不是有效的链 ID/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '前往 Mainnet' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '通过 RPC 接入此链' })).not.toBeInTheDocument();
  });
});
