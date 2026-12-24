import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, createRoutes } from '@native-router/react';
import '@testing-library/jest-dom';
import { encodeAbiParameters, encodeFunctionData, parseAbi } from 'viem';

// Shared helper mocks register their vi.mock calls on import; keep them ahead of
// the view imports so the mocked modules are wired before the views evaluate.
import './pages/helpers/topNavigationMock';
import './pages/helpers/copyableHashMock';
import './pages/helpers/ensUnresolvedMock';
import './pages/helpers/home/unsupportedChainStateMock';
import { mockUseLatestBlocksFeed } from './pages/helpers/homeFeedLiveHeadGapMock';
import { mockUseFinalityHeads } from './pages/helpers/finalityHeadsMock';
import { mockUsePendingTransactions } from './pages/helpers/home/txpoolMock';
import { renderAt } from './pages/helpers/testBed';
import { createTxDetailChainsMock } from './pages/helpers/txDetail/chainsMock';
import { hookResult, txFactory } from './pages/helpers/txDetail/fixtures';
import { renderTransactionDetail } from './pages/helpers/txDetail/renderTransactionDetail';

import TransactionsList from '@/views/Transactions/List';
import PendingPage from '@/views/Transactions/Pending';
import { CallTraceCard } from '@/views/Transactions/CallTrace';
import { resolveTraceAbis } from '@/views/Transactions/traceAbi';
import { createRpcClient } from '@/util/realTimeData';
import { useContractSource, useStorageLayout } from '@/services/contracts';
import { useTokenMetadata } from '@/services/tokenMetadata';
import { useNativeUsdPrice, useTokenUsdPrices } from '@/services/prices';
import { useSignatures, useSignaturesBatched } from '@/services/signatures';
import { useLatestTransactions, useTransactionByHash } from '@/services/chainRpc';
import { setLocale } from '@/i18n/locale';
import type { PoolEntry, TxPoolResult } from '@/services/txpool';

vi.mock('@/config/chains', () =>
  createTxDetailChainsMock({ extra: { ensureBuiltInChainsLoaded: () => Promise.resolve() } }),
);

vi.mock('@/services/chainRpc', () => ({
  useLatestTransactions: vi.fn(),
  useTransactionByHash: vi.fn(),
}));

vi.mock('@/services/signatures', () => ({
  useSignatures: vi.fn(() => ({})),
  useSignaturesBatched: vi.fn(() => ({})),
}));

vi.mock('@/services/contracts', () => ({
  useContractSource: vi.fn(() => ({ data: undefined })),
  useStorageLayout: vi.fn(() => ({ data: undefined, loading: false, error: null })),
}));

vi.mock('@/services/tokenMetadata', () => ({
  useTokenMetadata: vi.fn(() => new Map()),
}));

vi.mock('@/services/prices', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/prices')>();
  return {
    ...actual,
    useNativeUsdPrice: vi.fn(() => null),
    useTokenUsdPrices: vi.fn(() => new Map()),
  };
});

vi.mock('@/util/realTimeData', () => ({
  createRpcClient: vi.fn(),
}));

vi.mock('@/views/Transactions/traceAbi', () => ({
  resolveTraceAbis: vi.fn(),
  TRACE_ABI_BUDGET_MS: 10_000,
}));

const TRACE_TX_HASH = `0x${'ab'.repeat(32)}`;
const SENDER = '0x1111111111111111111111111111111111111111';
const TARGET = '0x2222222222222222222222222222222222222222';
const READER = '0x4444444444444444444444444444444444444444';
const TARGET_LOWER = TARGET.toLowerCase();
const READER_LOWER = READER.toLowerCase();

const tokenAbi = parseAbi(['function transfer(address to, uint256 amount) returns (bool ok)']);
const forwardAbi = parseAbi(['function forward(bytes data) returns (bytes result)']);

const transferInput = encodeFunctionData({
  abi: tokenAbi,
  functionName: 'transfer',
  args: [SENDER, 1000n],
});
const forwardInput = encodeFunctionData({
  abi: forwardAbi,
  functionName: 'forward',
  args: [transferInput],
});
const okOutput = encodeAbiParameters([{ type: 'bool' }], [true]);
const forwardOutput = encodeAbiParameters([{ type: 'bytes' }], [okOutput]);

const decodedTrace = () => ({
  type: 'CALL',
  from: SENDER,
  to: TARGET,
  gas: '0x8ac6f0',
  gasUsed: '0x186a0',
  input: forwardInput,
  output: forwardOutput,
  calls: [
    {
      type: 'CALL',
      from: TARGET,
      to: READER,
      gas: '0x5208',
      gasUsed: '0x2b46',
      input: transferInput,
      output: okOutput,
    },
  ],
});

const failedTrace = () => ({
  type: 'CALL',
  from: SENDER,
  to: TARGET,
  value: '0xde0b6b3a7640000',
  gas: '0x8ac6f0',
  gasUsed: '0x186a0',
  input: `0xa9059cbb${'00'.repeat(64)}`,
  output: '0x',
  calls: [
    {
      type: 'STATICCALL',
      from: TARGET,
      to: READER,
      gas: '0x1d4c0',
      gasUsed: '0x5208',
      input: '0x18160ddd',
      output: `0x${'00'.repeat(31)}01`,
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

const Blank = () => null;
const callTraceRoutes = createRoutes([
  { path: '/chain/:chainId/address/:address', component: () => Promise.resolve(Blank) },
  { path: '/chain/:chainId/tx/:txHash', component: () => Promise.resolve(Blank) },
]);

const renderCallTrace = () =>
  render(
    <MemoryRouter routes={callTraceRoutes} initialEntries={['/chain/1/tx/0xdeadbeef']}>
      <CallTraceCard chainId={1} txHash={TRACE_TX_HASH} txGasUsed="100000" />
    </MemoryRouter>,
  );

const traceAbiCallback = () => {
  const onResolved = vi.mocked(resolveTraceAbis).mock.calls[0]?.[2]?.onResolved;
  if (onResolved === undefined) throw new Error('resolveTraceAbis was not called with onResolved');
  return onResolved;
};

const GWEI = 1_000_000_000n;

const CONFLICT_LOWER = '0xabc1111111111111111111111111111111111111';
const CONFLICT_UPPER = '0xABC1111111111111111111111111111111111111';
const OTHER = '0x2222222222222222222222222222222222222222';
const HASH_WIN = `0x${'aa'.repeat(32)}`;
const HASH_LOSE = `0x${'bb'.repeat(32)}`;
const HASH_SOLO = `0x${'cc'.repeat(32)}`;

const poolEntry = (overrides: Partial<PoolEntry> & { hash: string }): PoolEntry => ({
  from: CONFLICT_LOWER,
  to: OTHER,
  value: 0n,
  nonce: 5,
  account: CONFLICT_LOWER,
  accountNonce: 5,
  ...overrides,
});

const conflictPool = (): PoolEntry[] => [
  poolEntry({ hash: HASH_WIN, maxFeePerGas: 30n * GWEI, maxPriorityFeePerGas: 2n * GWEI }),
  poolEntry({ hash: HASH_LOSE, from: CONFLICT_UPPER, gasPrice: 10n * GWEI }),
  poolEntry({
    hash: HASH_SOLO,
    from: OTHER,
    account: OTHER,
    nonce: 9,
    gasPrice: 5n * GWEI,
    to: null,
  }),
];

const okPool = (pending: PoolEntry[], queuedCount = 0): TxPoolResult => ({
  status: 'ok',
  chainId: 1,
  pending,
  pendingCount: pending.length,
  queuedCount,
  truncated: false,
});

const listTx = (blockNumber: number, status = 1) => ({
  hash: `0xtx${blockNumber}`,
  blockNumber: String(blockNumber),
  fromAddress: '0x1234567890abcdef1234567890abcdef12345678',
  toAddress: '0xabcdefabcdefabcdefabcdefabcdefabcdefabcd',
  value: '1000000000000000000',
  status,
  timestamp: '2024-01-01T00:00:00Z',
});

const requestMock = vi.fn<(...args: unknown[]) => Promise<unknown>>();

describe('transactions core views (zh-CN)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseLatestBlocksFeed.mockReturnValue({ data: { latestBlockNumber: 18000001n } });
    mockUseFinalityHeads.mockReturnValue({ data: undefined });
    mockUsePendingTransactions.mockReturnValue({ data: undefined, loading: false });
    vi.mocked(useLatestTransactions).mockReturnValue({
      data: undefined,
      loading: false,
      error: undefined,
    } as never);
    vi.mocked(useTransactionByHash).mockReturnValue(hookResult(undefined));
    vi.mocked(useContractSource).mockReturnValue({ data: undefined } as never);
    vi.mocked(useStorageLayout).mockReturnValue({
      data: undefined,
      loading: false,
      error: null,
    } as never);
    vi.mocked(useTokenMetadata).mockReturnValue(new Map());
    vi.mocked(useNativeUsdPrice).mockReturnValue(null);
    vi.mocked(useTokenUsdPrices).mockReturnValue(new Map());
    vi.mocked(useSignatures).mockReturnValue({});
    vi.mocked(useSignaturesBatched).mockReturnValue({});
    requestMock.mockResolvedValue({});
    vi.mocked(createRpcClient).mockResolvedValue({ request: requestMock } as never);
    vi.mocked(resolveTraceAbis).mockResolvedValue({ resolved: new Map(), timedOut: [] });
  });

  it('localizes the transactions list headers, anchor notice, pagination and empty state', async () => {
    setLocale('zh-CN');
    vi.mocked(useLatestTransactions).mockReturnValue({
      data: {
        transactions: [listTx(18000001, 1)],
        latestBlockNumber: 18000001n,
        hasMore: true,
        nextCursor: 17999980n,
      },
      loading: false,
      error: undefined,
    } as never);

    const view = renderAt(
      '/chain/1/transactions?block=18000002',
      '/chain/:chainId/transactions',
      TransactionsList,
    );

    expect(await screen.findByText('交易 · 锚定于区块 #18,000,002')).toBeInTheDocument();
    expect(screen.getByText('显示最新')).toBeInTheDocument();
    expect(
      screen.getByText('锚定区块 18,000,002 尚未产生——正在显示最近的更早交易'),
    ).toBeInTheDocument();
    for (const header of ['交易哈希', '方法', '区块', '时间', '从', '到', '价值', '状态']) {
      expect(screen.getByRole('columnheader', { name: header })).toBeInTheDocument();
    }
    expect(screen.getByText('第 1 页 • 最新区块：18,000,001')).toBeInTheDocument();
    expect(screen.getByText('更新的')).toBeDisabled();
    expect(screen.getByText('更早的')).not.toBeDisabled();

    act(() => {
      setLocale('en');
    });
    expect(screen.getByRole('columnheader', { name: 'Txn Hash' })).toBeInTheDocument();
    expect(screen.getByText('Transactions · anchored at Block #18,000,002')).toBeInTheDocument();
    expect(screen.getByText('Show latest')).toBeInTheDocument();

    act(() => {
      setLocale('zh-CN');
    });
    view.unmount();

    vi.mocked(useLatestTransactions).mockReturnValue({
      data: { transactions: [], latestBlockNumber: 18000001n, hasMore: false },
      loading: false,
      error: undefined,
    } as never);
    renderAt('/chain/1/transactions', '/chain/:chainId/transactions', TransactionsList);
    expect(await screen.findByText('未找到交易')).toBeInTheDocument();
  });

  it('localizes the pending pool unsupported state', async () => {
    setLocale('zh-CN');
    mockUsePendingTransactions.mockReturnValue({
      data: { status: 'unsupported', chainId: 1, message: 'txpool is private on this endpoint' },
      loading: false,
    });

    renderAt('/chain/1/pending', '/chain/:chainId/pending', PendingPage);

    expect(await screen.findByText('待处理交易')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '广播已签名的交易 →' })).toBeInTheDocument();
    expect(await screen.findByTestId('pending-unsupported')).toHaveTextContent('待处理池不可用');
    expect(screen.getByText('txpool is private on this endpoint')).toBeInTheDocument();
    expect(screen.getByText(/是否开放待处理池由节点运营者决定/)).toBeInTheDocument();
  });

  it('localizes the pending pool table, analysis strip and conflict grouping', async () => {
    setLocale('zh-CN');
    mockUsePendingTransactions.mockReturnValue({ data: okPool(conflictPool(), 2), loading: false });

    renderAt('/chain/1/pending', '/chain/:chainId/pending', PendingPage);

    expect(await screen.findByText('待处理交易')).toBeInTheDocument();
    expect(screen.getByTestId('pending-counts')).toHaveTextContent('3 笔待处理 · 2 笔排队中');
    expect(screen.getByTestId('pending-analysis')).toHaveTextContent(
      '3 笔待处理 · 2 个账户 · 1 组可替换冲突 · 费用上限 最小 5 · p25 5 · 中位数 10 · 最大 30 gwei · 小费（仅 1559）p25 2 · 中位数 2 gwei',
    );
    expect(screen.getByTestId('pending-analysis-derivation')).toHaveTextContent(
      '基于此节点当前的待处理池快照推导——其他节点的视图可能不同。',
    );
    for (const header of ['交易哈希', '从', '到', '价值', 'gas 价格', 'nonce']) {
      expect(screen.getByRole('columnheader', { name: header })).toBeInTheDocument();
    }
    expect(screen.getByText('合约创建')).toBeInTheDocument();
    expect(screen.getByText(/待处理池条目不带时间戳/)).toBeInTheDocument();

    const badges = screen.getAllByTestId('pending-replaceable');
    expect(badges).toHaveLength(2);
    for (const badge of badges) {
      expect(badge).toHaveAttribute(
        'title',
        '2 笔交易争夺同一发送方和 nonce——0xaaaaaaaa...aaaaaaaa 目前最有可能获胜',
      );
      expect(within(badge).getByText('可替换')).toBeInTheDocument();
    }

    fireEvent.click(screen.getByRole('button', { name: '按冲突分组' }));

    const groupHeader = await screen.findByTestId('pending-conflict-group');
    expect(groupHeader).toHaveTextContent(
      '0xabc111...111111 · nonce 5 · 2 笔相互竞争的交易——可能获胜者排在前面',
    );
    expect(screen.getByRole('button', { name: '平铺列表' })).toBeInTheDocument();
  });

  it('localizes the transaction detail summary labels and raw JSON sections', async () => {
    setLocale('zh-CN');
    const makeDetailTx = txFactory();
    vi.mocked(useTransactionByHash).mockReturnValue(
      hookResult(makeDetailTx({ timestamp: '2024-01-01T00:00:00Z' })),
    );

    renderTransactionDetail();

    expect(await screen.findAllByText('交易详情')).toHaveLength(2);
    for (const label of [
      '交易哈希',
      '状态',
      '区块编号',
      '确认数',
      '交易索引',
      '从',
      '到',
      '价值',
      '数值单位',
      'gas 上限',
      '已用 gas',
      '交易手续费',
      'gas 价格',
      'nonce',
      '交易类型',
      '时间戳',
    ]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    expect(screen.getByText('EIP-1559')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('raw-json-header'));

    expect(await screen.findAllByTestId('raw-json-payload')).toHaveLength(2);
    expect(screen.getByTestId('raw-json-header')).toHaveTextContent('原始 JSON');
    expect(screen.getAllByText('交易').length).toBeGreaterThan(0);
    expect(screen.getByText('回执')).toBeInTheDocument();
  });

  it('localizes the call-trace card, interpolates nested refs and switches live', async () => {
    setLocale('zh-CN');
    vi.mocked(resolveTraceAbis).mockImplementation(() => new Promise<never>(() => undefined));
    requestMock.mockResolvedValue(decodedTrace());
    renderCallTrace();

    expect(screen.getByText('调用追踪')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('call-trace-header'));

    expect(await screen.findByText('2 次调用 · 深度 1')).toBeInTheDocument();
    expect(screen.getByTestId('call-trace-mode-decoded')).toHaveTextContent('已解码');
    expect(screen.getByTestId('call-trace-mode-raw')).toHaveTextContent('原始');
    expect(screen.getByTestId('call-trace-abi-pending')).toHaveTextContent('正在解析合约 ABI…');

    const onResolved = traceAbiCallback();
    act(() => {
      onResolved(TARGET_LOWER, [{ abi: forwardAbi, kind: 'verified', label: 'full match' }]);
      onResolved(READER_LOWER, [{ abi: tokenAbi, kind: 'verified', label: 'full match' }]);
    });

    const calls = screen.getAllByTestId('trace-decoded-call');
    expect(calls).toHaveLength(2);
    expect(calls[0]).toHaveTextContent(
      'forward(data: 0xa9059cbb…000003e8 → 调用 #0) → 返回 result: 0x00000000…00000001',
    );
    expect(screen.getByTestId('trace-nested-ref')).toHaveTextContent('→ 调用 #0');

    act(() => {
      setLocale('en');
    });
    expect(screen.getByText('2 calls · depth 1')).toBeInTheDocument();
    expect(screen.getByTestId('call-trace-mode-decoded')).toHaveTextContent('Decoded');
    expect(screen.getByTestId('trace-nested-ref')).toHaveTextContent('→ call #0');
    expect(screen.getAllByTestId('trace-decoded-call')[0]).toHaveTextContent(
      'forward(data: 0xa9059cbb…000003e8 → call #0) → returns result: 0x00000000…00000001',
    );
  });

  it('localizes the failed-call meta and error/revert lines, including after a live switch', async () => {
    setLocale('zh-CN');
    requestMock.mockResolvedValue(failedTrace());
    renderCallTrace();
    fireEvent.click(screen.getByTestId('call-trace-header'));

    expect(await screen.findByText('3 次调用 · 深度 2 · 1 个失败')).toBeVisible();
    expect(screen.getByText('错误：execution reverted')).toBeVisible();
    expect(screen.getByText('回滚（revert）：INSUFFICIENT_ALLOWANCE')).toBeVisible();

    act(() => {
      setLocale('en');
    });
    expect(screen.getByText('3 calls · depth 2 · 1 failed')).toBeVisible();
    expect(screen.getByText('error: execution reverted')).toBeVisible();
    expect(screen.getByText('revert: INSUFFICIENT_ALLOWANCE')).toBeVisible();
  });
});
