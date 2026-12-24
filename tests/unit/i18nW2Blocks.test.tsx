import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MemoryRouter, createRoutes } from '@native-router/react';

import { renderAt } from './pages/helpers/testBed';
import { renderAtRoutes } from './pages/helpers/renderAtRoutes';
import { mockUseLatestBlocksFeed } from './pages/helpers/homeFeedLiveHeadGapMock';
import { mockUseFinalityHeads } from './pages/helpers/finalityHeadsMock';
import './pages/helpers/topNavigationMock';
import './pages/helpers/copyableHashMock';
import BlocksList from '@/views/Blocks/List';
import BlockDetail from '@/views/Blocks/Detail';
import InternalTxnsSection from '@/views/Blocks/InternalTxnsSection';
import { setLocale } from '@/i18n/locale';

type BlocksHookResult = {
  data?: { blocks?: unknown[]; latestBlockNumber?: bigint };
  loading: boolean;
  fetching?: boolean;
  error?: Error;
  refetch?: () => void;
  dataUpdatedAt?: number;
};

type BlockHookResult = {
  data?: {
    number: string;
    hash: string;
    parentHash: string;
    timestamp: string;
    miner: string;
    gasUsed: string;
    gasLimit: string;
    transactionCount: number;
    sizeBytes?: number;
  };
  loading: boolean;
  error?: Error;
  refetch?: () => void;
};

const { mockUseLatestBlocks, mockUseBlockByNumber, mockCreateRpcClient, mockRequest } = vi.hoisted(
  () => ({
    mockUseLatestBlocks: vi.fn<(...args: unknown[]) => BlocksHookResult>(),
    mockUseBlockByNumber: vi.fn<(...args: unknown[]) => BlockHookResult>(),
    mockCreateRpcClient: vi.fn<() => Promise<unknown>>(),
    mockRequest: vi.fn<(args: { method: string; params: unknown[] }) => Promise<unknown>>(),
  }),
);

vi.mock('@/services/chainRpc', () => ({
  useLatestBlocks: (...args: unknown[]) => mockUseLatestBlocks(...args),
  useBlockByNumber: (...args: unknown[]) => mockUseBlockByNumber(...args),
}));

vi.mock('@/util/realTimeData', () => ({
  createRpcClient: () => mockCreateRpcClient(),
}));

vi.mock('@/config/chains', async () =>
  (await import('./pages/helpers/chainsConfigMock')).createChainsConfigMock(
    [
      { id: 1, name: 'Ethereum' },
      { id: 11155111, name: 'Sepolia' },
    ],
    {
      getChainType: (chainId: number) => (chainId === 11155111 ? 'testnet' : 'mainnet'),
      getChainSymbol: () => 'ETH',
      getNativeDecimals: () => 18,
    },
  ),
);

vi.mock('@/util/format', async importOriginal => {
  const actual = await importOriginal<typeof import('@/util/format')>();
  return {
    ...actual,
    formatRelativeTime: () => '2 min ago',
  };
});

const makeBlock = (number: number) => ({
  number: String(number),
  hash: `0xhash${number}`,
  parentHash: `0xparent${number}`,
  timestamp: '2024-01-01T00:00:00Z',
  miner: '0x1234567890abcdef1234567890abcdef12345678',
  gasUsed: '15000000',
  gasLimit: '30000000',
  transactionCount: 150,
  sizeBytes: 45_678,
});

const renderBlocksList = () => renderAt('/chain/1/blocks', '/chain/:chainId/blocks', BlocksList);

const renderBlockDetail = () =>
  renderAtRoutes('/chain/1/block/18000001', [
    { path: '/chain/:chainId/block/:blockNumber', component: () => BlockDetail },
  ]);

const BLOCK_HASH = `0x${'cd'.repeat(32)}`;
const TX_A = `0x${'aa'.repeat(32)}`;
const TX_B = `0x${'bb'.repeat(32)}`;
const SENDER = '0x1111111111111111111111111111111111111111';
const TARGET = '0x2222222222222222222222222222222222222222';
const READER = '0x4444444444444444444444444444444444444444';

const traceWithPayoutAndRevert = () => ({
  type: 'CALL',
  from: SENDER,
  to: TARGET,
  value: '0x0',
  gas: '0x8ac6f0',
  gasUsed: '0x186a0',
  input: '0x',
  calls: [
    {
      type: 'CALL',
      from: TARGET,
      to: READER,
      value: '0x6f05b59d3b20000',
      gas: '0x5208',
      gasUsed: '0x5208',
      input: '0x',
      calls: [
        {
          type: 'CALL',
          from: READER,
          to: '0x5555555555555555555555555555555555555555',
          gas: '0x5208',
          gasUsed: '0x2b46',
          input: '0x',
          error: 'execution reverted',
          revertReason: 'INSUFFICIENT_ALLOWANCE',
        },
      ],
    },
  ],
});

const traceWithZeroValueDelegatecall = () => ({
  type: 'CALL',
  from: SENDER,
  to: TARGET,
  value: '0x0',
  gas: '0x8ac6f0',
  gasUsed: '0x186a0',
  input: '0x',
  calls: [
    {
      type: 'DELEGATECALL',
      from: TARGET,
      to: READER,
      gas: '0x2e248',
      gasUsed: '0x2b46',
      input: `0xa9059cbb${'00'.repeat(64)}`,
    },
  ],
});

const blockWithTxs = (hashes: string[]) => ({
  number: '0x1',
  hash: BLOCK_HASH,
  transactions: hashes.map(hash => ({ hash })),
});

const Blank = () => null;
const sectionRoutes = createRoutes([
  { path: '/chain/:chainId/address/:address', component: () => Promise.resolve(Blank) },
  { path: '/chain/:chainId/tx/:txHash', component: () => Promise.resolve(Blank) },
]);

const renderSection = () =>
  render(
    <MemoryRouter routes={sectionRoutes} initialEntries={['/chain/1/block/18000001']}>
      <InternalTxnsSection chainId={1} blockHash={BLOCK_HASH} transactionCount={2} />
    </MemoryRouter>,
  );

const expandSection = () => fireEvent.click(screen.getByTestId('block-internal-txns-header'));

const mockHappySweep = () => {
  mockRequest.mockImplementation(({ method, params }) => {
    if (method === 'eth_getBlockByHash') {
      return Promise.resolve(blockWithTxs([TX_A, TX_B]));
    }
    return Promise.resolve(
      params[0] === TX_A ? traceWithPayoutAndRevert() : traceWithZeroValueDelegatecall(),
    );
  });
};

beforeEach(() => {
  vi.clearAllMocks();
  mockUseLatestBlocks.mockReturnValue({ data: undefined, loading: false, error: undefined });
  mockUseLatestBlocksFeed.mockReturnValue({ data: undefined });
  mockUseFinalityHeads.mockReturnValue({ data: undefined });
  mockUseBlockByNumber.mockReturnValue({ data: undefined, loading: false, error: undefined });
  mockCreateRpcClient.mockResolvedValue({ request: mockRequest });
});

describe('Blocks domain in zh-CN', () => {
  it('renders Chinese list headers and a locale-assembled page info line', async () => {
    setLocale('zh-CN');
    mockUseLatestBlocks.mockReturnValue({
      data: {
        blocks: Array.from({ length: 20 }, (_, index) => makeBlock(18000001 - index)),
        latestBlockNumber: 18000001n,
      },
      loading: false,
      error: undefined,
    });
    renderBlocksList();

    expect(await screen.findByText('第 1 页 • 最新区块：18,000,001')).toBeInTheDocument();
    expect(screen.getAllByRole('columnheader').map(cell => cell.textContent)).toEqual([
      '区块',
      '时间',
      '交易数',
      '已用 gas',
      '矿工',
    ]);
    expect(screen.getByRole('button', { name: '更新的' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '更早的' })).not.toBeDisabled();
  });

  it('renders Chinese empty and error copy', async () => {
    setLocale('zh-CN');
    mockUseLatestBlocks.mockReturnValue({
      data: { blocks: [], latestBlockNumber: 18000001n },
      loading: false,
      error: undefined,
    });
    const view = renderBlocksList();
    expect(await screen.findByText('未找到区块')).toBeInTheDocument();
    view.unmount();

    mockUseLatestBlocks.mockReturnValue({
      data: undefined,
      loading: false,
      error: new Error(''),
      refetch: vi.fn(),
    });
    renderBlocksList();
    expect(await screen.findByText('获取区块失败')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '重试' })).toBeInTheDocument();
  });

  it('switches detail summary copy and block navigation live from English to Chinese', async () => {
    mockUseBlockByNumber.mockReturnValue({
      data: makeBlock(18000001),
      loading: false,
      error: undefined,
    });
    renderBlockDetail();

    expect(await screen.findByText('Block Details')).toBeInTheDocument();
    expect(screen.getByText('View 150 Transactions →')).toBeInTheDocument();
    expect(screen.getByText('Raw JSON')).toBeInTheDocument();

    act(() => setLocale('zh-CN'));

    expect(screen.getByText('区块详情')).toBeInTheDocument();
    expect(screen.queryByText('Block Details')).not.toBeInTheDocument();
    expect(screen.getByText('查看 150 笔交易 →')).toBeInTheDocument();
    expect(screen.getByText('45,678 字节')).toBeInTheDocument();
    expect(screen.getByText('原始 JSON')).toBeInTheDocument();
    expect(screen.getByText('区块（含交易）')).toBeInTheDocument();
    expect(screen.getByTitle('由区块时间戳推导——可能偏差一个槽位')).toHaveTextContent(/· 纪元/);
    const nav = screen.getByRole('navigation', { name: '区块导航' });
    expect(within(nav).getByRole('link', { name: '上一个' })).toBeInTheDocument();
    expect(within(nav).getByTitle('上一个区块')).toHaveTextContent('上一个');
    expect(within(nav).getByTitle('链头未知——下一个区块可能尚不存在')).toHaveTextContent('下一个');
  });

  it('renders the internal-transactions section in Chinese with interpolated summary counts', async () => {
    setLocale('zh-CN');
    mockHappySweep();
    renderSection();
    expandSection();

    expect(await screen.findByTestId('block-internal-txns-summary')).toHaveTextContent(
      '3 个内部调用，来自 2 笔已追踪交易',
    );
    expect(screen.getByText('内部交易（已追踪）')).toBeInTheDocument();
    expect(screen.getByTestId('block-internal-txns-scope')).toHaveTextContent(
      '按需通过此节点的 debug API 追踪——仅含内部调用，并非索引器数据',
    );
    expect(screen.getByText('2 个内部调用')).toBeInTheDocument();
    expect(screen.getByText('1 个内部调用')).toBeInTheDocument();
    expect(screen.getAllByRole('columnheader', { name: '深度' })).toHaveLength(2);
    expect(screen.getByText('错误：execution reverted')).toBeVisible();
    expect(screen.getByText('回滚（revert）：INSUFFICIENT_ALLOWANCE')).toBeVisible();
  });

  it('renders the Chinese unsupported-tracing notice with retry', async () => {
    setLocale('zh-CN');
    mockRequest.mockImplementation(({ method }) => {
      if (method === 'eth_getBlockByHash') return Promise.resolve(blockWithTxs([TX_A, TX_B]));
      return Promise.reject(
        Object.assign(
          new Error('the method debug_traceTransaction does not exist/is not available'),
          { code: -32601 },
        ),
      );
    });
    renderSection();
    expandSection();

    const unsupported = await screen.findByTestId('block-internal-txns-unsupported');
    expect(unsupported).toHaveTextContent('此 RPC 不支持内部交易追踪');
    expect(unsupported).toHaveTextContent('debug_traceTransaction');
    expect(screen.getByRole('button', { name: '重试' })).toBeInTheDocument();
  });
});
