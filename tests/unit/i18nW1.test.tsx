import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter, createRoutes } from '@native-router/react';
import { toast } from 'haze-ui';

import { CoverageBadge, aggregateCoverage, coverageWord } from '@/components/ui/CoverageBadge';
import { PageCoverageBadge } from '@/views/PageCoverageBadge';
import NotFound from '@/views/NotFound';
import { LoadingState } from '@/components/ui/LoadingState';
import { BackendOfflineState, EmptyState, ErrorState } from '@/components/ui/ErrorState';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { SetupRequiredScreen } from '@/components/ServiceSetup/SetupRequiredScreen';
import { ChainResetBanner } from '@/components/ChainResetBanner';
import { useCopyLabel } from '@/util/useCopyFeedback';
import { setLocale } from '@/i18n/locale';
import type { ChainResetState } from '@/services/chainReset';

const mocks = vi.hoisted(() => ({
  useChainResetDetection: vi.fn<() => ChainResetState>(),
  clearChainCachedData: vi.fn(),
}));

vi.mock('@/services/chainReset', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/chainReset')>();
  return {
    ...actual,
    useChainResetDetection: mocks.useChainResetDetection,
    clearChainCachedData: mocks.clearChainCachedData,
  };
});

const NullView = () => null;
const RouteStub = () => <span data-testid="route-stub" />;
const routeStub = () => createRoutes([{ path: '/', component: () => NullView }]);

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  mocks.useChainResetDetection.mockReturnValue({ suspected: false, storedHead: null });
  window.history.pushState({}, '', '/');
});

describe('coverage vocabulary and badges (zh-CN)', () => {
  it('renders the Chinese coverage words, label and route detail, and switches live', () => {
    setLocale('zh-CN');

    expect(coverageWord('live')).toBe('实时');
    expect(coverageWord('cached-immutable')).toBe('已缓存（不可变）');
    expect(aggregateCoverage([{ level: 'partial', detail: 'x' }]).label).toBe('数据覆盖度：部分');

    render(
      <MemoryRouter
        routes={createRoutes([{ path: '/about/coverage', component: () => RouteStub }])}
      >
        <PageCoverageBadge routePath="/chain/:chainId/pending" />
      </MemoryRouter>,
    );

    expect(screen.getByText('数据覆盖度：抽样')).toBeInTheDocument();
    const toggle = screen.getByTestId('coverage-badge-toggle');
    expect(toggle).toHaveAttribute('aria-label', '显示数据覆盖度详情');
    fireEvent.click(toggle);
    expect(screen.getByTestId('coverage-badge-detail')).toHaveTextContent(
      '待处理池只是单个节点的快照',
    );
    expect(screen.getByRole('link', { name: '这些等级是什么意思？' })).toBeInTheDocument();

    act(() => {
      setLocale('en');
    });
    expect(screen.getByText('Data coverage: sampled')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'What do these levels mean?' })).toBeInTheDocument();
  });

  it('keeps the CoverageBadge toggle wording localized when toggled in zh-CN', () => {
    setLocale('zh-CN');
    render(
      <MemoryRouter
        routes={createRoutes([{ path: '/about/coverage', component: () => RouteStub }])}
      >
        <CoverageBadge level="live" label="数据覆盖度：实时" detail={['详情行']} />
      </MemoryRouter>,
    );
    const toggle = screen.getByTestId('coverage-badge-toggle');
    expect(toggle).toHaveAttribute('title', '每个数据来源的覆盖度含义');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-label', '隐藏数据覆盖度详情');
  });
});

describe('state pages (zh-CN)', () => {
  it('localizes NotFound', () => {
    setLocale('zh-CN');
    render(
      <MemoryRouter routes={routeStub()}>
        <NotFound />
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: '页面未找到' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '返回首页' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '搜索' })).toBeInTheDocument();
  });

  it('localizes LoadingState, ErrorState, EmptyState and BackendOfflineState', () => {
    setLocale('zh-CN');

    const loading = render(<LoadingState />);
    expect(screen.getByText('加载中…')).toBeInTheDocument();
    act(() => {
      setLocale('en');
    });
    expect(screen.getByText('Loading...')).toBeInTheDocument();
    loading.unmount();

    setLocale('zh-CN');
    const error = render(<ErrorState message="出错了" onRetry={() => undefined} />);
    expect(screen.getByRole('button', { name: '重试' })).toBeInTheDocument();
    error.unmount();

    const empty = render(<EmptyState />);
    expect(screen.getByText('未找到数据')).toBeInTheDocument();
    empty.unmount();

    render(<BackendOfflineState onRetryConnection={vi.fn()} retryConnectionPending />);
    expect(screen.getByText('后端离线——索引数据不可用。')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '正在重试…' })).toBeDisabled();
  });

  it('localizes the ErrorBoundary fallback and copy feedback labels', () => {
    setLocale('zh-CN');
    expect(useCopyLabel('ok', 'Copy')).toBe('已复制 ✓');
    expect(useCopyLabel('fail', 'Copy')).toBe('复制失败');
    expect(useCopyLabel('idle', '复制')).toBe('复制');

    const Boom = () => {
      throw new Error('exploded');
    };
    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
    );
    expect(screen.getByRole('heading', { name: '出错了' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '重试' })).toBeInTheDocument();
  });
});

describe('SetupRequiredScreen (zh-CN)', () => {
  it('localizes the setup copy and inline code HTTPS notice', () => {
    setLocale('zh-CN');
    render(
      <SetupRequiredScreen
        error={null}
        isConnecting={false}
        onSetApiUrl={vi.fn().mockResolvedValue(true)}
        onDiscover={vi.fn()}
        isHttpsPage
      />,
    );

    expect(screen.getByRole('heading', { name: '区块浏览器设置' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '安装本地服务' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '连接远程 API' })).toBeInTheDocument();
    expect(screen.getByText(/此页面通过 HTTPS 提供/)).toBeInTheDocument();
    expect(screen.getByText('http://localhost:8201')).toBeInTheDocument();
    expect(screen.getByText('pnpm dev')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '刷新' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '连接' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '复制' })).toBeInTheDocument();
    expect(screen.getByText('或')).toBeInTheDocument();
  });
});

describe('ChainResetBanner (zh-CN)', () => {
  it('localizes the banner copy, cleared note and success toast', async () => {
    setLocale('zh-CN');
    mocks.useChainResetDetection.mockReturnValue({
      suspected: true,
      storedHead: { blockNumber: 1_200, updatedAt: 1_000 },
    });
    mocks.clearChainCachedData.mockResolvedValue({
      contractSources: 3,
      storageLayouts: 1,
      blocks: 12,
      transactions: 4,
      indexed: { events: 5, ranges: 2, scans: 1 },
    });

    render(<ChainResetBanner chainId={31337} head={4n} />);

    expect(screen.getByTestId('chain-reset-lead')).toHaveTextContent(
      '这条链看起来被重置了——缓存的合约数据可能已过期。',
    );
    expect(screen.getByTestId('chain-reset-body')).toHaveTextContent('1,200');
    expect(screen.getByRole('button', { name: '清理缓存数据' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '忽略' })).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('chain-reset-clear'));

    await waitFor(() =>
      expect(screen.getByTestId('chain-reset-cleared-note')).toHaveTextContent(
        '已清理此链的 3 个合约源代码、1 个存储布局和 16 条浏览缓存行——它们将按需重新获取。',
      ),
    );
    expect(vi.mocked(toast.success)).toHaveBeenCalledWith(
      '已清理 3 个已缓存的合约源代码、1 个存储布局和 16 条浏览缓存行——它们将按需重新获取。索引侧已清理：5 条事件行，横跨 2 个范围，另有 1 个深度扫描任务。',
    );
  });
});
