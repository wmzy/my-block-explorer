import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import './pages/helpers/topNavigationMock';
import { renderAtRoutes } from './pages/helpers/renderAtRoutes';
import { TX_HASH, needsChainResponse } from './pages/helpers/home/searchFixtures';
import CommandPalette from '@/components/CommandPalette';
import { SearchBox } from '@/components/topNavigation/SearchBox';
import Search from '@/views/Search';
import { setLocale } from '@/i18n/locale';
import { ApiError } from '@/util/apiError';
import type { SearchNotice } from '@/services/searchDispatch';

const {
  mockFetchSearch,
  mockFetchChainSearch,
  mockRecordHistory,
  mockReadRememberedChainId,
  mockGetPreferredChainId,
  mockRunSearchDispatch,
  mockReadHistory,
  mockClearHistory,
  mockRemoveHistory,
} = vi.hoisted(() => ({
  mockFetchSearch: vi.fn(),
  mockFetchChainSearch: vi.fn(),
  mockRecordHistory: vi.fn(),
  mockReadRememberedChainId: vi.fn(),
  mockGetPreferredChainId: vi.fn((): number => 1),
  mockRunSearchDispatch: vi.fn(),
  mockReadHistory: vi.fn((): Array<{ query: string; chainId: number }> => []),
  mockClearHistory: vi.fn((): Array<{ query: string; chainId: number }> => []),
  mockRemoveHistory: vi.fn((): Array<{ query: string; chainId: number }> => []),
}));

vi.mock('@/services/search', () => ({
  fetchSearch: mockFetchSearch,
  fetchChainSearch: mockFetchChainSearch,
}));

vi.mock('@/services/searchDispatch', () => ({
  runSearchDispatch: mockRunSearchDispatch,
  recordSearchAtClick: vi.fn(() => null),
  openEnsSearchDestination: vi.fn(() => []),
  recordSearchLanding: vi.fn(),
  resolveEnsForSearch: vi.fn(async () => ({ status: 'not-found' })),
}));

vi.mock('@/services/searchHistory', () => ({
  recordSearchHistoryEntry: mockRecordHistory,
  readSearchHistory: mockReadHistory,
  clearSearchHistory: mockClearHistory,
  removeSearchHistoryEntry: mockRemoveHistory,
}));

vi.mock('@/views/Home/Landing', () => ({
  readRememberedChainId: mockReadRememberedChainId,
  getPreferredChainId: mockGetPreferredChainId,
}));

vi.mock('@/config/chains', () => ({
  getChainInfo: (chainId: number) => {
    if (chainId === 1) return { id: 1, name: 'Ethereum', nativeCurrency: { symbol: 'ETH' } };
    if (chainId === 137) return { id: 137, name: 'Polygon', nativeCurrency: { symbol: 'MATIC' } };
    return null;
  },
  getChainName: (chainId: number) => {
    if (chainId === 1) return 'Ethereum';
    if (chainId === 137) return 'Polygon';
    return `Chain ${chainId}`;
  },
}));

type DispatchPorts = { onNotice: (notice: SearchNotice) => void };

const PaletteHost = () => (
  <>
    <span data-testid="palette-host" />
    <CommandPalette />
  </>
);
const SearchBoxHost = () => <SearchBox currentChainId={1} />;
const UnknownChainSearchBoxHost = () => <SearchBox currentChainId={9999} />;

const renderPalette = () => renderAtRoutes('/', [{ path: '/', component: () => PaletteHost }]);

const renderSearchBox = (unknownChain = false) =>
  renderAtRoutes('/', [
    {
      path: '/',
      component: () => (unknownChain ? UnknownChainSearchBoxHost : SearchBoxHost),
    },
  ]);

const renderSearchAt = (path: string) =>
  renderAtRoutes(path, [
    { path: '/search', component: () => Search },
    { path: '/chain/:chainId/contract/:address', component: () => () => <div>contract-page</div> },
    { path: '/chain/:chainId/token/:address', component: () => () => <div>token-page</div> },
    { path: '/chain/:chainId/address/:address', component: () => () => <div>address-page</div> },
  ]);

beforeEach(() => {
  vi.clearAllMocks();
  mockReadRememberedChainId.mockReturnValue(undefined);
  mockReadHistory.mockReturnValue([]);
  mockGetPreferredChainId.mockReturnValue(1);
});

describe('Command palette (zh-CN)', () => {
  it('localizes action titles, chain-parameterized hints, the admin chip and switches live', async () => {
    setLocale('zh-CN');
    renderPalette();
    await screen.findByTestId('palette-host');
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });

    const dialog = screen.getByRole('dialog', { name: '命令面板' });
    expect(within(dialog).getByRole('combobox', { name: '搜索操作' })).toHaveAttribute(
      'placeholder',
      '跳转到页面或工具…',
    );
    expect(within(dialog).getByRole('option', { name: /^区块/ })).toBeInTheDocument();
    expect(within(dialog).getByText('Ethereum 上的最新区块')).toBeInTheDocument();
    expect(within(dialog).getByRole('option', { name: /SQL 控制台/ })).toBeInTheDocument();
    expect(within(dialog).getAllByText('管理员')).toHaveLength(2);

    act(() => {
      setLocale('en');
    });
    expect(screen.getByRole('dialog', { name: 'Command palette' })).toBeInTheDocument();
    expect(screen.getByText('Latest blocks on Ethereum')).toBeInTheDocument();
  });

  it('shows the translated empty state and footnote', async () => {
    setLocale('zh-CN');
    renderPalette();
    await screen.findByTestId('palette-host');
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });

    const input = screen.getByRole('combobox', { name: '搜索操作' });
    fireEvent.change(input, { target: { value: 'zzz' } });

    expect(screen.getByText('没有匹配的操作——工具页面列出了所有工具。')).toBeInTheDocument();
    expect(screen.getByText('↑ ↓ 移动 · Enter 打开 · Esc 关闭')).toBeInTheDocument();
  });
});

describe('SearchBox (zh-CN)', () => {
  it('localizes placeholder, recent searches and the miss notice, and switches live', async () => {
    setLocale('zh-CN');
    mockReadHistory.mockReturnValue([{ query: '0xabc', chainId: 1 }]);
    mockRunSearchDispatch.mockImplementation(
      async (_query: string, _chainId: number, ports: DispatchPorts) => {
        ports.onNotice({ kind: 'miss', query: '0xdef' });
      },
    );
    renderSearchBox();

    const input = await screen.findByPlaceholderText('在 Ethereum 上搜索…');
    fireEvent.focus(input);
    expect(await screen.findByText('最近搜索')).toBeInTheDocument();
    expect(screen.getByText('清除')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '从历史记录中移除 0xabc' })).toBeInTheDocument();

    fireEvent.change(input, { target: { value: '0xdef' } });
    fireEvent.click(screen.getByText('搜索'));

    expect(
      await screen.findByText('在 Ethereum 上未找到该哈希——它可能存在于其他网络'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '选择网络 →' })).toBeInTheDocument();

    act(() => {
      setLocale('en');
    });
    expect(
      screen.queryByText('在 Ethereum 上未找到该哈希——它可能存在于其他网络'),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText('Hash not found on Ethereum — it may exist on another network'),
    ).toBeInTheDocument();
    expect(screen.getByText('Search')).toBeInTheDocument();
  });

  it('uses the current-chain wording for an unknown chain and translates the fallback note', async () => {
    setLocale('zh-CN');
    mockRunSearchDispatch.mockImplementation(
      async (_query: string, _chainId: number, ports: DispatchPorts) => {
        ports.onNotice({ kind: 'unreachable', query: '0xdef', fallbackNote: true });
      },
    );
    renderSearchBox(true);

    const input = await screen.findByPlaceholderText('在当前链上搜索…');
    fireEvent.change(input, { target: { value: '0xdef' } });
    fireEvent.click(screen.getByText('搜索'));

    expect(
      await screen.findByText(
        '搜索不可用——无法连接到本浏览器的后端；直接通过 RPC 检查当前链未发现匹配（完整的跨链搜索需要后端）',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('重试')).toBeInTheDocument();
  });
});

describe('Search page (zh-CN)', () => {
  it('localizes the form, example labels and the network picker, and switches live', async () => {
    setLocale('zh-CN');
    mockFetchSearch.mockResolvedValue(needsChainResponse);
    renderSearchAt(`/search?q=${TX_HASH}`);

    expect(await screen.findByText('区块链搜索')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('输入地址、交易哈希或区块编号…')).toBeInTheDocument();
    expect(screen.getByText('示例搜索：')).toBeInTheDocument();
    expect(screen.getByText('地址')).toBeInTheDocument();
    expect(screen.getByText('交易哈希')).toBeInTheDocument();
    expect(screen.getByText('区块编号')).toBeInTheDocument();

    expect(await screen.findByText('热门网络')).toBeInTheDocument();
    expect(screen.getByText('请选择要搜索的区块链网络：')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('按名称、ID 或符号筛选网络…')).toBeInTheDocument();
    expect(screen.getByText('链 ID：1 • ETH')).toBeInTheDocument();

    act(() => {
      setLocale('en');
    });
    expect(screen.getByText('Popular networks')).toBeInTheDocument();
    expect(screen.getByText('Chain ID:1 • ETH')).toBeInTheDocument();
    expect(screen.getByText('Blockchain Search')).toBeInTheDocument();
  });

  it('localizes the local contracts and known tokens sections, the search context and the miss line', async () => {
    setLocale('zh-CN');
    mockFetchSearch.mockResolvedValue({
      found: false,
      type: 'unknown',
      query: 'uni',
      searchedChainId: 1,
      localContracts: [
        {
          chainId: 1,
          address: '0xabc0000000000000000000000000000000000001',
          name: null,
          isVerified: true,
        },
      ],
      tokenHits: [
        {
          chainId: 137,
          address: '0xabc0000000000000000000000000000000000002',
          matchText: 'USDC',
          source: 'known-token',
        },
      ],
    });
    renderSearchAt('/search?q=uni&chain=1');

    expect(await screen.findByText('本地合约')).toBeInTheDocument();
    expect(
      screen.getByText('匹配你本地缓存的源代码——打开合约页面可缓存更多。'),
    ).toBeInTheDocument();
    expect(screen.getByText('未命名合约')).toBeInTheDocument();
    expect(screen.getByText('已验证')).toBeInTheDocument();
    expect(screen.getByText('已知代币和标签（精选）')).toBeInTheDocument();
    expect(
      screen.getByText('精选的已知代币和你添加的标签——并非此链上的全部代币。'),
    ).toBeInTheDocument();
    expect(screen.getByText('已知代币')).toBeInTheDocument();
    expect(screen.getByText('已在 Ethereum 上搜索')).toBeInTheDocument();
    expect(screen.getByText('未找到“uni”的结果')).toBeInTheDocument();

    act(() => {
      setLocale('en');
    });
    expect(screen.getByText('Local contracts')).toBeInTheDocument();
    expect(screen.getByText('No results found for "uni"')).toBeInTheDocument();
  });

  it('re-translates an unreachable-backend error on a live switch', async () => {
    setLocale('zh-CN');
    mockFetchSearch.mockRejectedValue(new ApiError('Failed to fetch', 0));
    renderSearchAt('/search?q=hello&chain=1');

    expect(
      await screen.findByText('搜索不可用——无法连接到本浏览器的后端'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '重试' })).toBeInTheDocument();

    act(() => {
      setLocale('en');
    });
    expect(
      screen.getByText('Search unavailable — cannot reach the explorer backend'),
    ).toBeInTheDocument();
  });
});
