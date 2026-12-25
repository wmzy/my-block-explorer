import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter, View, createRoutes } from '@native-router/react';
import './pages/helpers/topNavigationMock';

import { renderAt } from './pages/helpers/testBed';
import { setLocale } from '@/i18n/locale';
import { ApiError } from '@/util/apiError';
import { formatStatusCounts, uninstallErrorText } from '@/views/Ops';
import { buildToolCards } from '@/views/Tools';
import { classifySignatureQuery } from '@/views/Signatures';
import { AdminErrorNotice } from '@/views/adminConsoleShared';
import CoverageLegend from '@/views/Coverage/Legend';
import Help from '@/views/Help';
import ToolsPage from '@/views/Tools';

const { mockReadRememberedChainId } = vi.hoisted(() => ({
  mockReadRememberedChainId: vi.fn<() => number | undefined>(),
}));
vi.mock('@/views/Home/Landing', () => ({
  readRememberedChainId: () => mockReadRememberedChainId(),
}));
vi.mock('@/config/chains', () => ({
  getChainName: (chainId: number) => (chainId === 137 ? 'Polygon' : `Chain ${chainId}`),
}));

beforeEach(() => {
  mockReadRememberedChainId.mockReturnValue(137);
});

describe('i18n W5 pure helpers', () => {
  it('localizes Ops status counts and uninstall error copy at call time', () => {
    expect(formatStatusCounts({ completed: 2, error: 1 })).toBe('2 completed, 1 error');
    expect(formatStatusCounts({})).toBe('none');

    setLocale('zh-CN');
    expect(formatStatusCounts({ completed: 2, error: 1 })).toBe('2 项已完成, 1 项错误');
    expect(formatStatusCounts({ weird: 3, error: 1 })).toBe('1 项错误, 3 项weird');
    expect(formatStatusCounts({})).toBe('无');
    expect(uninstallErrorText(new ApiError('Invalid admin token.', 403))).toContain(
      '需要服务器端的管理员令牌',
    );
    expect(
      uninstallErrorText(
        new ApiError(
          'Admin operations are disabled. Set ADMIN_TOKEN on the server to enable them.',
          403,
        ),
      ),
    ).toContain('未配置 ADMIN_TOKEN');
    expect(uninstallErrorText(new ApiError('…retry after 7s.', 429))).toBe(
      '请求过多——请在 7 秒后重试。',
    );
    expect(uninstallErrorText(new ApiError('Network error', 0))).toContain('后端不可达');

    setLocale('en');
    expect(formatStatusCounts({ completed: 2, error: 1 })).toBe('2 completed, 1 error');
    expect(uninstallErrorText(new ApiError('…retry after 7s.', 429))).toBe(
      'Too many requests — retry after 7s.',
    );
  });

  it('localizes signature query guidance and tool cards', () => {
    setLocale('zh-CN');
    expect(classifySignatureQuery('')).toEqual({
      kind: 'invalid',
      reason:
        '请输入 4 字节函数选择器（0x + 8 个十六进制字符）或 32 字节事件 topic0（0x + 64 个十六进制字符）。',
    });
    expect(classifySignatureQuery('0x1234')).toEqual({
      kind: 'invalid',
      reason:
        '"0x1234" 在 0x 后有 4 个十六进制字符——函数选择器恰好为 8 个，事件 topic0 恰好为 64 个。长度是严格的：补零或截断会指向不同的选择器，因此请输入精确宽度的形式。',
    });

    const cards = buildToolCards(137, 'Polygon');
    expect(cards.find(card => card.id === 'blocks')?.title).toBe('区块');
    expect(cards.find(card => card.id === 'blocks')?.scopeNote).toBe('Polygon · 已记住的链');
    const bare = buildToolCards(undefined, undefined);
    expect(bare[0]?.unavailableNote).toBe(
      '尚未记住任何链——请先打开任意链页面，然后此卡片会链接到那里。',
    );

    setLocale('en');
    expect(buildToolCards(137, 'Polygon').find(card => card.id === 'blocks')?.title).toBe(
      'Blocks',
    );
    expect(buildToolCards(undefined, undefined)[0]?.unavailableNote).toBe(
      'No chain remembered yet — open any chain page first, then this card links there.',
    );
  });
});

describe('i18n W5 rendered surfaces', () => {
  it('renders the coverage legend in Chinese and switches live', () => {
    render(<CoverageLegend />);

    expect(screen.getByRole('heading', { name: 'Data Coverage' })).toBeInTheDocument();
    expect(screen.getByText('The six levels')).toBeInTheDocument();

    act(() => setLocale('zh-CN'));

    expect(screen.getByRole('heading', { name: '数据覆盖度' })).toBeInTheDocument();
    expect(screen.getByText('六个等级')).toBeInTheDocument();
    expect(screen.getByText('实时')).toBeInTheDocument();
    expect(screen.getByText('已缓存（不可变）')).toBeInTheDocument();
    expect(screen.getByText('在打开页面时从节点读取。')).toBeInTheDocument();
    expect(screen.getAllByText(/示例：/)).toHaveLength(6);
    expect(
      screen.getByText('为什么数字可能与 Etherscan/Blockscout 不同'),
    ).toBeInTheDocument();

    act(() => setLocale('en'));

    expect(screen.getByRole('heading', { name: 'Data Coverage' })).toBeInTheDocument();
  });

  it('renders the Help index in Chinese and switches live', async () => {
    const routes = createRoutes([{ path: '/help', component: () => Help }]);
    render(
      <MemoryRouter routes={routes} initialEntries={['/help']}>
        <View />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { name: 'Help' })).toBeInTheDocument();

    act(() => setLocale('zh-CN'));

    expect(screen.getByRole('heading', { name: '帮助' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '主题' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '键盘快捷键' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '术语表' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '常见问题' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '两篇位于别处的说明' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '数据覆盖度' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '工具' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '工具页' })).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: '阅读 →' }).length).toBeGreaterThan(0);

    act(() => setLocale('en'));

    expect(screen.getByRole('heading', { name: 'Help' })).toBeInTheDocument();
  });

  it('renders the Tools page in Chinese and switches live', async () => {
    renderAt('/tools', '/tools', ToolsPage);

    expect(await screen.findByRole('heading', { name: 'Tools' })).toBeInTheDocument();

    act(() => setLocale('zh-CN'));

    expect(screen.getByRole('heading', { name: '工具' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '打开 区块' })).toBeInTheDocument();
    expect(screen.getAllByText('Polygon · 已记住的链')).toHaveLength(8);
    expect(screen.getAllByText('管理员')).toHaveLength(2);
    expect(screen.getAllByRole('link', { name: /^打开 / }).length).toBeGreaterThanOrEqual(12);
    expect(screen.getAllByText('打开 →').length).toBeGreaterThanOrEqual(12);

    act(() => setLocale('en'));

    expect(screen.getByRole('heading', { name: 'Tools' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Blocks' })).toBeInTheDocument();
  });

  it('renders the admin rate-limit notice in Chinese and switches live', () => {
    render(
      <AdminErrorNotice
        error={new ApiError('Rate limit exceeded; retry after 3s.', 429)}
        onRetryConnection={vi.fn()}
        retryConnectionPending={false}
        rateCopy="the ops summary allows 6 requests per minute."
        fallbackCopy="Failed to load the ops summary."
      />,
    );

    expect(screen.getByText(/Rate limited —/)).toBeInTheDocument();

    act(() => setLocale('zh-CN'));

    expect(screen.getByText(/已触发速率限制——/)).toBeInTheDocument();
    expect(screen.getByText(/请在 3 秒后重试。/)).toBeInTheDocument();

    act(() => setLocale('en'));

    expect(screen.getByText(/Retry in 3s\./)).toBeInTheDocument();
  });
});
