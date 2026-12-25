import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter, createRoutes } from '@native-router/react';
import { toast } from 'haze-ui';

import { setLocale } from '@/i18n/locale';
import { EventFilterPanel } from '@/components/events/EventFilterPanel';
import { EventTableHeader } from '@/components/events/eventTable/EventTableHeader';
import {
  EventTableEmptyState,
  EventTableErrorFrame,
  EventTableLoadingFrame,
} from '@/components/events/eventTable/EventTableFrames';
import { PaginationControls } from '@/components/events/eventTable/PaginationControls';
import { EventRow } from '@/components/events/eventTable/EventRow';
import { quickCreateToast } from '@/components/events/indexingRangeManager/quickCreate';
import { overlapWarningText } from '@/components/events/indexingRangeManager/overlap';
import type { IndexingRange } from '@/components/events/indexingRangeManager/types';
import { StoragePanel } from '@/views/Contract/StoragePanel';
import { useStorageLayout } from '@/services/contracts';
import type { ContractSource } from '@/views/Contract/types';

vi.mock('@/services/contracts', () => ({
  useStorageLayout: vi.fn(),
}));

const ADDRESS = '0x1234567890abcdef1234567890abcdef12345678';
const OTHER = '0xabcdefabcdefabcdefabcdefabcdefabcdefabcd';
const TX = `0x${'aa'.repeat(32)}`;
const TOPIC0 = `0x${'11'.repeat(32)}`;
const DATA = `0x${'ab'.repeat(32)}`;

const mockHookResult = (data: unknown, error?: unknown, loading = false) =>
  ({ data, loading, error, refetch: vi.fn() }) as unknown as never;

const unverifiedSource: ContractSource = {
  chainId: 1,
  address: ADDRESS,
  sourceCode: '',
  abi: '[]',
  verificationStatus: 'unverified',
  verificationSource: 'unknown',
  lastChecked: '2026-01-01T00:00:00Z',
};

const proxySource: ContractSource = {
  ...unverifiedSource,
  verificationStatus: 'verified',
  verificationSource: 'manual',
  isProxy: true,
  implementationAddress: OTHER,
};

const layout = {
  storage: [
    { astId: 1, contract: 'Vault', label: 'owner', offset: 0, slot: '0', type: 't_address' },
  ],
  types: { t_address: { encoding: 'inplace', label: 'address', numberOfBytes: '20' } },
};

const renderStoragePanel = (source: ContractSource | null, target: 'proxy' | 'impl' = 'proxy') =>
  render(
    <StoragePanel
      chainId={1}
      address={ADDRESS}
      contractSource={source}
      contractTarget={target}
    />,
  );

beforeEach(() => {
  vi.mocked(useStorageLayout).mockReset();
  vi.mocked(toast.success).mockClear();
});

describe('i18n W4 events surface', () => {
  it('renders EventFilterPanel in Chinese and switches live', () => {
    render(
      <EventFilterPanel
        abiEvents={[
          {
            type: 'event',
            name: 'Transfer',
            inputs: [
              { name: 'from', type: 'address', indexed: true },
              { name: 'ok', type: 'bool', indexed: false },
              { name: 'amount', type: 'uint256', indexed: false },
            ],
          },
        ]}
        onApply={vi.fn()}
      />,
    );

    expect(screen.getByText('Event Filters')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Apply' })).toBeInTheDocument();

    act(() => setLocale('zh-CN'));

    expect(screen.getByText('事件筛选')).toBeInTheDocument();
    expect(screen.getByLabelText('事件类型')).toBeInTheDocument();
    expect(screen.getByLabelText('起始区块')).toBeInTheDocument();
    expect(screen.getByLabelText('结束区块')).toBeInTheDocument();
    expect(screen.getByText('全部事件')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '应用' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '清除' })).toBeInTheDocument();
    expect(screen.getByText('筛选作用于完整已索引集合')).toBeInTheDocument();

    const eventSelect = screen.getByLabelText('事件类型');
    fireEvent.change(eventSelect, { target: { value: 'Transfer' } });
    expect(screen.getByPlaceholderText('0x...')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('例如 42')).toBeInTheDocument();
    expect(screen.getByText('全部')).toBeInTheDocument();

    act(() => setLocale('en'));

    expect(screen.getByText('Event Filters')).toBeInTheDocument();
  });

  it('renders event frames, header and pagination in Chinese', () => {
    setLocale('zh-CN');
    const { rerender } = render(<EventTableLoadingFrame />);
    expect(screen.getByText('正在加载事件…')).toBeInTheDocument();

    rerender(<EventTableErrorFrame error="boom" onRetry={vi.fn()} />);
    expect(screen.getByText('加载事件失败：boom')).toBeInTheDocument();

    rerender(<EventTableEmptyState hasActiveFilters={false} />);
    expect(screen.getByText('未找到事件')).toBeInTheDocument();
    expect(screen.getByText('此范围内尚未索引任何事件。')).toBeInTheDocument();

    rerender(<EventTableEmptyState hasActiveFilters={true} />);
    expect(screen.getByText('没有事件匹配当前筛选条件。')).toBeInTheDocument();

    rerender(
      <table>
        <EventTableHeader sort={{ field: 'blockNumber', direction: 'desc' }} handleSort={vi.fn()} />
      </table>,
    );
    expect(screen.getByRole('columnheader', { name: /区块/ })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: /时间/ })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: /事件/ })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: '发送方' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: '接收方' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: '价值' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: '交易哈希' })).toBeInTheDocument();

    const paginationProps = {
      pagination: {
        page: 1,
        limit: 10,
        total: 25,
        hasMore: true,
        startIndex: 1,
        endIndex: 10,
      },
      totalPages: 3,
      pageRowCount: 10,
      loading: false,
      handleFirstPage: vi.fn(),
      handlePrevPage: vi.fn(),
      handleNextPage: vi.fn(),
      handleLastPage: vi.fn(),
      pageInput: '',
      handlePageInputChange: vi.fn(),
      handlePageInputKeyPress: vi.fn(),
      handleGoToPage: vi.fn(),
      exportExceedsLimit: false,
      backendConnected: true,
      exportHref: '#',
    };
    rerender(<PaginationControls {...paginationProps} />);
    expect(screen.getByText('显示第 1–10 条，共 25 条事件')).toBeInTheDocument();
    expect(screen.getByText('第 1 / 3 页')).toBeInTheDocument();
    expect(screen.getByTitle('第一页')).toBeInTheDocument();
    expect(screen.getByTitle('上一页')).toBeInTheDocument();
    expect(screen.getByTitle('下一页')).toBeInTheDocument();
    expect(screen.getByTitle('最后一页')).toBeInTheDocument();
    expect(screen.getByText('跳转至：')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '跳转' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '导出 CSV' })).toBeInTheDocument();

    rerender(
      <PaginationControls
        {...paginationProps}
        pagination={{ ...paginationProps.pagination, total: 100001 }}
        exportExceedsLimit={true}
        backendConnected={false}
      />,
    );
    expect(
      screen.getByText('行数过多（100,001）——请缩小区块范围或筛选条件，分批导出（上限 100,000 行）。'),
    ).toBeInTheDocument();
    expect(screen.getByText('后端未连接——无法导出。')).toBeInTheDocument();
  });

  it('renders EventRow raw-log disclosure in Chinese and switches live', () => {
    const RouteStub = () => <span data-testid="route-stub" />;
    const routes = createRoutes([
      { path: '/chain/:chainId/block/:blockNumber', component: () => RouteStub },
      { path: '/chain/:chainId/tx/:txHash', component: () => RouteStub },
      { path: '/signatures', component: () => RouteStub },
    ]);
    const event = {
      blockNumber: 123,
      blockTimestamp: '2026-01-01T00:00:00.000Z',
      transactionHash: TX as `0x${string}`,
      eventName: 'Unknown',
      logIndex: 4,
      isFinalized: false,
      topic0: TOPIC0,
      data: DATA,
    };
    render(
      <MemoryRouter routes={routes}>
        <table>
          <tbody>
            <EventRow
              event={event}
              rowKey="row-1"
              chainId={1}
              emitterFallback={OTHER}
              isExpanded={true}
              onToggle={vi.fn()}
            />
          </tbody>
        </table>
      </MemoryRouter>,
    );

    expect(
      screen.getByRole('button', { name: 'Raw log for block 123, log index 4' }),
    ).toBeInTheDocument();

    act(() => setLocale('zh-CN'));

    expect(
      screen.getByRole('button', { name: '区块 123 的原始日志，日志索引 4' }),
    ).toBeInTheDocument();
    expect(screen.getByText('未最终确定')).toBeInTheDocument();
    expect(screen.getByText('区块')).toBeInTheDocument();
    expect(screen.getByText('日志索引')).toBeInTheDocument();
    expect(screen.getByText('主题')).toBeInTheDocument();
    expect(screen.getByText('数据')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '查找 topic0' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '复制地址' })).toBeInTheDocument();

    act(() => setLocale('en'));

    expect(
      screen.getByRole('button', { name: 'Raw log for block 123, log index 4' }),
    ).toBeInTheDocument();
  });

  it('localizes quick-create toasts and overlap warnings', () => {
    const range = {
      chainId: 1,
      address: ADDRESS as `0x${string}`,
      rangeId: 3,
      fromBlock: 1000n,
      toBlock: 1099n,
      direction: 'forward',
      currentBlock: null,
      status: 'pending',
      totalEventsIndexed: 0,
      errorMessage: null,
      priority: 0,
      createdAt: '',
      updatedAt: '',
    } satisfies IndexingRange;

    quickCreateToast({ started: true, fromBlock: 1000, toBlock: 1099 });
    expect(toast.success).toHaveBeenLastCalledWith('Indexing started: blocks 1,000 - 1,099');

    setLocale('zh-CN');

    quickCreateToast({ started: true, fromBlock: 1000, toBlock: 1099 });
    expect(toast.success).toHaveBeenLastCalledWith('索引已开始：区块 1,000 - 1,099');

    quickCreateToast({
      started: true,
      fromBlock: 1000,
      toBlock: 5000,
      truncatedToBlock: 2000,
    });
    expect(toast.success).toHaveBeenLastCalledWith(
      '索引已开始：区块 1,000 - 5,000——toBlock 超出链头 2,000——已截断',
    );

    quickCreateToast({ started: false, fromBlock: 1, toBlock: 2, startError: 'boom' });
    expect(toast.success).toHaveBeenLastCalledWith(
      '范围已创建：区块 1 - 2——未启动：boom',
    );

    expect(overlapWarningText(range)).toBe(
      '与已有范围 #3（1,000–1,099）重叠——重叠部分的事件将被重复索引',
    );
  });
});

describe('i18n W4 storage surface', () => {
  it('renders StoragePanel loading and unavailable states in Chinese', () => {
    setLocale('zh-CN');
    vi.mocked(useStorageLayout).mockReturnValue(mockHookResult(undefined, undefined, true));
    const { rerender } = renderStoragePanel(unverifiedSource);
    expect(screen.getByText('正在加载存储布局…')).toBeInTheDocument();

    vi.mocked(useStorageLayout).mockReturnValue(mockHookResult({ found: false }));
    rerender(
      <StoragePanel
        chainId={1}
        address={ADDRESS}
        contractSource={unverifiedSource}
        contractTarget="proxy"
      />,
    );
    expect(screen.getByText('此合约没有可用的存储布局。')).toBeInTheDocument();
  });

  it('renders the explorer in Chinese, including the proxy footnote, and switches live', () => {
    vi.mocked(useStorageLayout).mockReturnValue(
      mockHookResult({ found: true, layout, source: 'evmole' }),
    );
    renderStoragePanel(unverifiedSource);

    expect(screen.getByRole('heading', { name: 'Storage Layout' })).toBeInTheDocument();
    expect(screen.getByText('Inferred from bytecode (unverified contract)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Values: on' })).toBeInTheDocument();

    act(() => setLocale('zh-CN'));

    expect(screen.getByRole('heading', { name: '存储布局' })).toBeInTheDocument();
    expect(screen.getByText('由字节码推断（未验证合约）')).toBeInTheDocument();
    expect(screen.getByText('owner')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '值：开' })).toBeInTheDocument();
    expect(screen.getByTitle('切换实时槽位值读取')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '⟳ 刷新' })).toBeInTheDocument();
    expect(screen.getByTitle('重新读取此浏览器触及过的每个槽位')).toBeInTheDocument();

    act(() => setLocale('en'));

    expect(screen.getByText('Inferred from bytecode (unverified contract)')).toBeInTheDocument();
  });

  it('renders the proxy layout footnote in Chinese', () => {
    setLocale('zh-CN');
    vi.mocked(useStorageLayout).mockReturnValue(
      mockHookResult({ found: true, layout, source: 'fetcher' }),
    );
    renderStoragePanel(proxySource, 'impl');

    expect(
      screen.getByText(`值从 ${ADDRESS}（代理）读取——布局来自 ${OTHER}`),
    ).toBeInTheDocument();
  });
});
