import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter, createRoutes } from '@native-router/react';

import { renderAtRoutes } from './pages/helpers/renderAtRoutes';
import { renderNftHoldings } from './pages/helpers/token/renderNftHoldings';
import { TxFilterBar } from '@/views/Address/TxFilterBar';
import TokenTransfers from '@/views/Address/TokenTransfers';
import InternalTxns from '@/views/Address/InternalTxns';
import { ApprovalSection, type ApprovalsPage } from '@/views/Address/approvals';
import { BalanceHistory, type BalanceHistoryPage } from '@/views/Address/BalanceHistory';
import type { TokenTransfer, TokenTransferPage } from '@/services/tokenTransfers';
import { setLocale } from '@/i18n/locale';

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  request: vi.fn(),
  fetchInternalTransactions: vi.fn(),
  transfersPage: undefined as TokenTransferPage | undefined,
  transfersLoading: false,
  metas: undefined as Map<string, { symbol: string | null; decimals: number | null }> | undefined,
  token721: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
}));

vi.mock('@/util/http', () => ({
  get: (...args: unknown[]) => mocks.get(...args),
  longRunningApi: {},
  withSignal: (o: unknown) => o,
  isBackendUnreachable: () => false,
}));

vi.mock('@/util/realTimeData', () => ({
  createRpcClient: async () => ({
    request: (...args: unknown[]) => mocks.request(...args),
    readContract: async (call: { address: string; functionName: string }) => {
      if (
        call.functionName === 'symbol' &&
        call.address.toLowerCase() === mocks.token721.toLowerCase()
      ) {
        return 'PUNK';
      }
      throw new Error('execution reverted');
    },
  }),
}));

vi.mock('@/services/tokenTransfers', () => ({
  useTokenTransfers: () => ({
    data: mocks.transfersPage,
    loading: mocks.transfersLoading,
    fetching: false,
    error: undefined,
    refetch: vi.fn(),
  }),
  requestTokenTransfersRefresh: () => undefined,
}));

vi.mock('@/services/tokenMetadata', () => ({
  useTokenOverview: () => undefined,
  useTokenMetadata: () => mocks.metas,
}));

vi.mock('@/services/signatures', () => ({
  useSignaturesBatched: () => ({}),
}));

vi.mock('@/services/addressScan', () => ({
  fetchInternalTransactions: (...args: unknown[]) => mocks.fetchInternalTransactions(...args),
}));

vi.mock('@/services/nftMetadata', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/nftMetadata')>();
  return { ...actual, useNftMetadata: () => undefined };
});

const VIEWED = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const HOLDER = '0x1234567890abcdef1234567890abcdef12345678';
const OTHER = '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';
const TOKEN_A = '0xcccccccccccccccccccccccccccccccccccccccc';
const TOKEN_721 = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const TOKEN_1155 = '0xdddddddddddddddddddddddddddddddddddddddd';
const SPENDER = '0x9999999999999999999999999999999999999999';
const TX_A = `0x${'aa'.repeat(32)}`;

const WEI = 1_000_000_000_000_000_000n;

const transferOf = (fields: Partial<TokenTransfer>): TokenTransfer => ({
  txHash: TX_A,
  blockNumber: 18_000_004,
  logIndex: 0,
  token: TOKEN_A,
  standard: 'erc1155-single',
  logStandard: 'erc1155',
  from: HOLDER,
  to: OTHER,
  value: '3',
  tokenIds: ['5'],
  amounts: ['3'],
  direction: 'out',
  ...fields,
});

const traceWithInternalPayout = () => ({
  type: 'CALL',
  from: OTHER,
  to: TOKEN_A,
  value: '0x0',
  gas: '0x8ac6f0',
  gasUsed: '0x186a0',
  input: '0x',
  calls: [
    {
      type: 'CALL',
      from: TOKEN_A,
      to: VIEWED,
      value: '0x6f05b59d3b20000',
      gas: '0x5208',
      gasUsed: '0x5208',
      input: '0x',
    },
  ],
});

const settledBalancePage = (address: string): BalanceHistoryPage => ({
  chainId: 1,
  address,
  transactions: [
    {
      hash: '0xtx200',
      blockNumber: '200',
      fromAddress: OTHER,
      toAddress: address,
      value: (3n * WEI).toString(),
    },
    {
      hash: '0xtx100',
      blockNumber: '100',
      fromAddress: address,
      toAddress: OTHER,
      value: WEI.toString(),
    },
  ],
  total: 2,
  coverage: 'partial',
  searchWindowBlocks: 2_500_000,
  balancePoints: [
    { blockNumber: '100', timestamp: '2026-01-01T00:00:00Z', cumulativeValue: '0' },
    { blockNumber: '100', timestamp: '2026-01-01T00:00:00Z', cumulativeValue: (-WEI).toString() },
    {
      blockNumber: '200',
      timestamp: '2026-01-02T00:00:00Z',
      cumulativeValue: (2n * WEI).toString(),
    },
  ],
  balancePointsCount: 3,
});

const emptyBalancePage = (address: string): BalanceHistoryPage => ({
  chainId: 1,
  address,
  transactions: [],
  total: 0,
  coverage: 'none',
  reason: 'zero-balance',
  balancePoints: [],
  balancePointsCount: 0,
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.transfersPage = undefined;
  mocks.transfersLoading = false;
  mocks.metas = undefined;
  mocks.fetchInternalTransactions.mockResolvedValue(null);
  mocks.request.mockResolvedValue(traceWithInternalPayout());
});

describe('Address activity panels in zh-CN', () => {
  it('renders TokenTransfers headers, direction, window note and pagination in Chinese', async () => {
    setLocale('zh-CN');
    mocks.transfersPage = {
      transfers: [transferOf({})],
      nextCursor: null,
      coverage: 'complete',
      windowBlocks: 50_000,
      scannedAt: '2026-01-01T00:00:00Z',
    };
    const Host = () => <TokenTransfers chainId={1} address={HOLDER} isContract={false} />;
    renderAtRoutes('/', [{ path: '/', component: () => Promise.resolve(Host) }]);

    expect(await screen.findByRole('columnheader', { name: '交易哈希' })).toBeInTheDocument();
    expect(screen.getAllByRole('columnheader').map(cell => cell.textContent)).toEqual([
      '交易哈希',
      '区块',
      '时间',
      '方向',
      '代币',
      '标准',
      '发送方',
      '接收方',
      '数量',
    ]);
    expect(screen.getByText('转出')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '全部' })).toBeInTheDocument();
    expect(screen.getAllByText('ERC-1155').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('已扫描最近的 50,000 个区块。')).toBeInTheDocument();
    expect(screen.queryByText('Scanned within the last 50,000 blocks.')).not.toBeInTheDocument();
    expect(screen.getByText(/^扫描于 /)).toBeInTheDocument();
    expect(screen.getByText('第 1 页')).toBeInTheDocument();
    expect(screen.getByText('扫描结果不提供时间戳。')).toBeInTheDocument();
  });

  it('switches TxFilterBar labels, placeholder and validation error live from English to Chinese', () => {
    const props = {
      onToggle: () => undefined,
      values: { from: '0x123', to: '', min: '', max: '', method: '' },
      urlParamCount: 0,
      onApply: () => undefined,
      onClear: () => undefined,
    };
    render(<TxFilterBar open {...props} />);

    expect(screen.getByText('Filters')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Apply' })).toBeInTheDocument();
    expect(screen.getByText('From')).toBeInTheDocument();
    expect(screen.getAllByPlaceholderText('wei, e.g. 1000000000000000000')).toHaveLength(2);
    expect(
      screen.getByText('Invalid address format — expected 0x followed by 40 hex characters'),
    ).toBeInTheDocument();

    act(() => setLocale('zh-CN'));

    expect(screen.getByText('筛选')).toBeInTheDocument();
    expect(screen.queryByText('Filters')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '应用' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '清除' })).toBeInTheDocument();
    expect(screen.getByText('发送方')).toBeInTheDocument();
    expect(screen.getAllByPlaceholderText('wei，例如 1000000000000000000')).toHaveLength(2);
    expect(screen.getByText('地址格式无效——应为 0x 后跟 40 个十六进制字符')).toBeInTheDocument();
  });

  it('renders InternalTxns scope note, summary and headers in Chinese', async () => {
    setLocale('zh-CN');
    const Host = () => (
      <InternalTxns
        chainId={1}
        address={VIEWED}
        transactions={[{ hash: TX_A }, { hash: `0x${'bb'.repeat(32)}` }]}
        txLoading={false}
        txError={undefined}
        txPage={1}
      />
    );
    renderAtRoutes('/', [{ path: '/', component: () => Promise.resolve(Host) }]);

    expect(await screen.findByTestId('internal-txns-summary')).toHaveTextContent(
      '2 笔内部转账，来自 2 笔已追踪交易 · 已追踪前 2 笔已发现交易',
    );
    expect(screen.getByTestId('internal-txns-scope-note')).toHaveTextContent(
      '按需通过 debug_traceTransaction 追踪所选窗口内前 25 笔已发现交易中的内部转账——这并非完整索引，且发现过程本身只是启发式的。',
    );
    expect(screen.getByRole('columnheader', { name: '父交易' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: '类型' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: '深度' })).toBeInTheDocument();
    expect(screen.getByText('追踪深度')).toBeInTheDocument();
  });

  it('renders NftHoldings title, badges, per-row counts and caveat in Chinese', async () => {
    setLocale('zh-CN');
    const transfers: TokenTransfer[] = [
      transferOf({
        token: TOKEN_721,
        standard: 'erc20-or-erc721',
        logStandard: 'erc721',
        value: '1',
        blockNumber: 10,
        tokenIds: undefined,
        amounts: undefined,
        direction: 'in',
        from: OTHER,
        to: HOLDER,
      }),
      transferOf({
        token: TOKEN_1155,
        standard: 'erc1155-single',
        value: '10',
        tokenIds: ['5'],
        amounts: ['10'],
        blockNumber: 50,
        direction: 'in',
        from: OTHER,
        to: HOLDER,
      }),
    ];
    renderNftHoldings(() => ({ transfers, address: HOLDER, chainId: 1, loading: false }));

    expect(await screen.findByText('NFT 持仓（已发现）')).toBeInTheDocument();
    expect(screen.getByText('ERC-721')).toBeInTheDocument();
    expect(screen.getByText('ERC-1155')).toBeInTheDocument();
    expect(screen.getByText('1 个代币 ID')).toBeInTheDocument();
    expect(screen.getByText('1 个 ID · 共 10 个单位')).toBeInTheDocument();
    expect(screen.getByText('最近活动区块 10')).toBeInTheDocument();
    expect(screen.getByText('最近活动区块 50')).toBeInTheDocument();
    expect(screen.getByText('基于已扫描的转账窗口发现——可能不完整。')).toBeInTheDocument();
  });

  it('renders BalanceHistory chart labels, facts, caveats and tick titles in Chinese', async () => {
    setLocale('zh-CN');
    const address = '0x1111111111111111111111111111111111111111';
    mocks.get.mockResolvedValue(settledBalancePage(address));
    render(
      <BalanceHistory chainId={1} address={address} currentBalance={2n * WEI} defaultExpanded />,
    );

    expect(await screen.findByTestId('balance-chart')).toBeInTheDocument();
    expect(screen.getByText('余额随时间变化（已发现）')).toBeInTheDocument();
    expect(screen.getByText('2 笔交易')).toBeInTheDocument();
    expect(screen.getByText('当前')).toBeInTheDocument();
    expect(screen.getByText('最低')).toBeInTheDocument();
    expect(screen.getByText('最高')).toBeInTheDocument();
    expect(screen.getByText('已搜索最近的 2,500,000 个区块')).toBeInTheDocument();
    expect(screen.getByTestId('balance-history-caveats')).toHaveTextContent(
      '基于已发现的交易计算——可能不完整。',
    );
    expect(screen.getByTestId('balance-chart')).toHaveAttribute(
      'aria-label',
      '基于 2 笔已发现交易的余额随时间变化',
    );
    const titles = Array.from(
      screen
        .getAllByTestId('balance-point')
        .map(tick => tick.querySelector('title')?.textContent ?? ''),
    );
    expect(titles).toContain('区块 #100——-1 ETH');
    expect(titles).toContain('区块 #200——2 ETH');
    expect(titles.some(t => t.startsWith('最早一笔已发现交易（区块 #100）之前的'))).toBe(true);
    expect(
      titles.some(
        t => t.includes('估算余额') || t.includes('推算余额') || t.includes('已发现变动'),
      ),
    ).toBe(true);
  });

  it('renders BalanceHistory empty copy in Chinese', async () => {
    setLocale('zh-CN');
    const address = '0x2222222222222222222222222222222222222222';
    mocks.get.mockResolvedValue(emptyBalancePage(address));
    render(<BalanceHistory chainId={1} address={address} currentBalance={null} defaultExpanded />);

    expect(await screen.findByTestId('balance-history-empty')).toHaveTextContent(
      '余额为零——没有可绘制的内容。',
    );
    expect(screen.getByText('余额随时间变化（已发现）')).toBeInTheDocument();
  });

  it('renders ApprovalSection rows, history and caveats in Chinese', async () => {
    setLocale('zh-CN');
    const address = '0x3333333333333333333333333333333333333333';
    const page: ApprovalsPage = {
      chainId: 1,
      address,
      approvals: [
        {
          token: TOKEN_A,
          spender: SPENDER,
          kind: 'erc20',
          allowance: '1500000000000000000',
          isMax: false,
        },
        {
          token: TOKEN_721,
          spender: SPENDER,
          kind: 'erc721',
          tokenId: '7',
          allowance: '0',
          isMax: false,
        },
      ],
      history: [
        {
          kind: 'erc20',
          approvalEvent: 'Approval',
          token: TOKEN_A,
          owner: address,
          spender: SPENDER,
          blockNumber: 100,
          txHash: TX_A,
          value: '500',
        },
      ],
      scannedAt: '2026-09-22T00:00:00.000Z',
      windowBlocks: 100_000,
      coverage: 'complete',
      pairCount: 2,
      truncated: false,
    };
    mocks.get.mockResolvedValue(page);
    mocks.metas = new Map([
      [TOKEN_A, { symbol: 'TKN', decimals: 18 }],
      [TOKEN_721, { symbol: 'NFT', decimals: null }],
    ]);
    const NullView = () => null;
    const hostRoutes = createRoutes([{ path: '/', component: () => NullView }]);
    render(
      <MemoryRouter routes={hostRoutes} initialEntries={['/']}>
        <ApprovalSection chainId={1} address={address} />
      </MemoryRouter>,
    );

    expect(await screen.findAllByTestId('approval-row')).toHaveLength(2);
    expect(screen.getByText('授权（已发现）')).toBeInTheDocument();
    expect(screen.getByText('在 revoke.cash 上管理 ↗')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: '额度 / 范围' })).toBeInTheDocument();
    expect(screen.getByText('1.5 TKN')).toBeInTheDocument();
    expect(screen.getByText('已授权')).toBeInTheDocument();
    expect(screen.getAllByText('撤销授权')).not.toHaveLength(0);
    expect(screen.getByTestId('approvals-caveats')).toHaveTextContent(
      '基于已扫描窗口发现；当前值在最新区块读取。',
    );
    expect(screen.getByTestId('approvals-caveats')).toHaveTextContent(
      '已在最近的 100,000 个区块中搜索授权日志。',
    );
    expect(screen.getByText('授权历史')).toBeInTheDocument();
    expect(screen.getByTestId('approval-history-table')).toHaveTextContent('数值');
    expect(screen.getByTestId('approval-history-caveats')).toHaveTextContent(
      '来自同一扫描窗口的原始授权事件——这不是完整的授权历史。',
    );
  });
});
