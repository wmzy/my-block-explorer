import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import { AddCustomChainForm } from '@/components/AddCustomChainForm';
import { ConnectionStatus } from '@/components/ServiceSetup/ConnectionStatus';
import { DegradedModeBanner } from '@/components/ServiceSetup/DegradedModeBanner';
import { ScanningScreen } from '@/components/ServiceSetup/ScanningScreen';
import { SwitchedBackendBanner } from '@/components/ServiceSetup/SwitchedBackendBanner';
import { ChainSelector } from '@/components/topNavigation/ChainSelector';
import { ThemeToggle } from '@/components/topNavigation/ThemeToggle';
import TopNavigation from '@/components/topNavigation/TopNavigation';
import { ServiceDiscoveryContext } from '@/hooks/ServiceDiscoveryContext';
import type { ServiceInfo } from '@/hooks/useAutoDiscovery';
import { setLocale } from '@/i18n/locale';

const { mockRouter, mockNavigate } = vi.hoisted(() => ({
  mockRouter: { name: 'mock-router' },
  mockNavigate: vi.fn((): Promise<void> => Promise.resolve(undefined)),
}));
vi.mock('@native-router/react', () => ({
  useRouter: () => mockRouter,
}));
vi.mock('@native-router/core', () => ({
  navigate: mockNavigate,
}));

vi.mock('@/services/devNode', () => ({
  useDevNode: () => ({ checking: false, probe: null }),
}));

vi.mock('../../src/components/RpcConfig', () => ({
  default: () => null,
}));

vi.mock('../../src/components/CommandPalette', () => ({
  openCommandPalette: vi.fn(),
}));

const { mockIsBackendUnreachable } = vi.hoisted(() => ({
  mockIsBackendUnreachable: vi.fn(() => false),
}));
vi.mock('../../src/util/http', () => ({
  api: { mockApiBase: true },
  get: vi.fn(),
  post: vi.fn(),
  withSignal: (o: unknown) => o,
  isBackendUnreachable: mockIsBackendUnreachable,
}));

vi.mock('../../src/util/realTimeData', () => ({
  createRpcClient: vi.fn(() => Promise.resolve({})),
  invalidateRpcClients: vi.fn(),
  absorbCustomChainRpcUrls: vi.fn(),
}));

vi.mock('../../src/config/chains', () => ({
  getChainInfo: (chainId: number) => {
    const chains = {
      1: { id: 1, name: 'Ethereum', nativeCurrency: { symbol: 'ETH' } },
      137: { id: 137, name: 'Polygon', nativeCurrency: { symbol: 'MATIC' } },
    };
    return chains[chainId as keyof typeof chains] || null;
  },
  getChainName: (chainId: number) => {
    const names = { 1: 'Ethereum', 137: 'Polygon' };
    return names[chainId as keyof typeof names] || `Chain ${chainId}`;
  },
  getChainSymbol: (chainId: number) => {
    const symbols = { 1: 'ETH', 137: 'MATIC' };
    return symbols[chainId as keyof typeof symbols] || 'UNKNOWN';
  },
  getChainType: (chainId: number) => (chainId === 5 ? 'testnet' : 'mainnet'),
  isPopularChain: (chainId: number) => [1, 137].includes(chainId),
  getSortedChains: () => [
    { id: 1, name: 'Ethereum', nativeCurrency: { symbol: 'ETH' } },
    { id: 137, name: 'Polygon', nativeCurrency: { symbol: 'MATIC' } },
  ],
  searchChains: (query: string) =>
    [
      { id: 1, name: 'Ethereum', nativeCurrency: { symbol: 'ETH' } },
      { id: 137, name: 'Polygon', nativeCurrency: { symbol: 'MATIC' } },
    ].filter(
      chain =>
        chain.name.toLowerCase().includes(query.toLowerCase()) ||
        chain.id.toString().includes(query),
    ),
}));

function discoveryContextWith(
  serviceInfo: ServiceInfo | null,
  status: 'found' | 'not-found' = 'found',
) {
  return {
    status,
    serviceInfo,
    error: null,
    isScanning: false,
    isConnected: serviceInfo !== null,
    switchedFromManual: null,
    discover: vi.fn(),
    autoDiscover: vi.fn(),
    setApiUrl: vi.fn(),
    disconnect: vi.fn(),
    reconnect: vi.fn(),
  };
}

const SERVICE_INFO: ServiceInfo = {
  host: 'localhost',
  port: 8201,
  url: 'http://localhost:8201',
  version: '1.2.3',
};

function renderTopNavigation(currentChainId = 1) {
  return render(
    <ServiceDiscoveryContext.Provider value={discoveryContextWith(SERVICE_INFO)}>
      <TopNavigation currentChainId={currentChainId} onChainChange={vi.fn()} onSearch={vi.fn()} />
    </ServiceDiscoveryContext.Provider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
});

describe('TopNavigation shell (zh-CN)', () => {
  it('localizes the palette trigger, theme toggle, chain meta and backend chip, and switches live', () => {
    setLocale('zh-CN');
    renderTopNavigation();

    // The product name is a brand: it stays untranslated.
    expect(screen.getByText('My Block Explorer')).toBeInTheDocument();
    const paletteTrigger = screen.getByRole('button', { name: '命令面板（Ctrl+K）' });
    expect(paletteTrigger).toHaveAttribute('title', '命令面板（Ctrl+K）');
    expect(screen.getByRole('button', { name: '主题：跟随系统。切换到浅色' })).toBeInTheDocument();
    expect(screen.getByText('ID：1 • ETH ⭐')).toBeInTheDocument();
    expect(screen.getByText('v1.2.3')).toHaveAttribute(
      'title',
      '后端 http://localhost:8201（v1.2.3）',
    );

    act(() => {
      setLocale('en');
    });
    expect(screen.getByRole('button', { name: 'Command palette (Ctrl+K)' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Theme: system. Switch to light' }),
    ).toBeInTheDocument();
    expect(screen.getByText('ID: 1 • ETH ⭐')).toBeInTheDocument();
  });

  it('localizes ThemeToggle on its own and re-renders on a live locale switch', () => {
    setLocale('zh-CN');
    render(<ThemeToggle />);
    expect(screen.getByRole('button', { name: '主题：跟随系统。切换到浅色' })).toBeInTheDocument();

    act(() => {
      setLocale('en');
    });
    expect(
      screen.getByRole('button', { name: 'Theme: system. Switch to light' }),
    ).toBeInTheDocument();
  });
});

describe('ChainSelector (zh-CN)', () => {
  it('localizes the trigger, search hints (parameterized count), empty state and footer copy', async () => {
    setLocale('zh-CN');
    render(<ChainSelector currentChainId={5} onChainChange={vi.fn()} />);

    expect(screen.getByText('链 5')).toBeInTheDocument();
    expect(screen.getByText('测试网')).toBeInTheDocument();
    // Unknown chain: the missing symbol must stay blank rather than render "undefined".
    expect(screen.getByText('ID：5 •')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /链 5/ }));
    const filterInput = await screen.findByPlaceholderText('搜索链名称、ID 或符号…');
    expect(screen.getByRole('listbox', { name: '链列表' })).toBeInTheDocument();

    fireEvent.change(filterInput, { target: { value: 'Polygon' } });
    expect(screen.getByText('找到 1 条链')).toBeInTheDocument();
    expect(screen.getByText('↑↓ 高亮 · Enter 选择')).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /Polygon/ })).toHaveTextContent('ID：137 • MATIC');

    fireEvent.change(filterInput, { target: { value: 'zzz' } });
    expect(screen.getByText('找到 0 条链')).toBeInTheDocument();
    expect(screen.getByText('未找到匹配的链')).toBeInTheDocument();
    expect(screen.queryByText('↑↓ 高亮 · Enter 选择')).not.toBeInTheDocument();

    fireEvent.change(filterInput, { target: { value: 'eth' } });
    fireEvent.click(screen.getByRole('button', { name: '+ 通过 RPC 添加链' }));
    expect(screen.getByPlaceholderText('RPC URL（http://127.0.0.1:8545）')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '添加链' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '← 返回链列表' })).toBeInTheDocument();

    // English output stays byte-identical to the pre-i18n rendering (including the
    // pre-existing missing space before the count in the "Found" hint).
    act(() => {
      setLocale('en');
    });
    expect(screen.getByText('Found1 chains')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('RPC URL (http://127.0.0.1:8545)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add chain' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '← Back to chain list' })).toBeInTheDocument();
  });
});

describe('ServiceSetup shell (zh-CN)', () => {
  it('localizes the scanning screen for single and multiple ports', () => {
    setLocale('zh-CN');
    const multi = render(<ScanningScreen ports={[8201, 8202, 8203]} />);
    expect(screen.getByText('正在扫描本地服务…')).toBeInTheDocument();
    expect(screen.getByText('正在并行检查端口 8201–8203')).toBeInTheDocument();
    expect(screen.getByText('同时探测 3 个端口')).toBeInTheDocument();
    multi.unmount();

    render(<ScanningScreen ports={[8201]} />);
    expect(screen.getByText('正在检查端口 8201')).toBeInTheDocument();
    expect(screen.getByText('最多只需几秒钟')).toBeInTheDocument();
  });

  it('localizes the degraded and switched-backend banners', () => {
    setLocale('zh-CN');
    const degraded = render(<DegradedModeBanner onOpenSetup={vi.fn()} onDismiss={vi.fn()} />);
    expect(
      screen.getByText('未找到后端——索引数据（合约、事件、搜索建议）不可用。'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '打开设置' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '忽略' })).toBeInTheDocument();
    degraded.unmount();

    render(
      <SwitchedBackendBanner configured="http://a:1" using="http://b:2" onDismiss={vi.fn()} />,
    );
    expect(
      screen.getByText(
        '配置的后端 http://a:1 无法访问——正在改用 http://b:2。不同后端之间的索引数据（合约、事件）可能有所不同。',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '忽略' })).toBeInTheDocument();
  });

  it('localizes the connection badge and its expanded panel', () => {
    setLocale('zh-CN');
    render(
      <ServiceDiscoveryContext.Provider value={discoveryContextWith(null, 'not-found')}>
        <ConnectionStatus />
      </ServiceDiscoveryContext.Provider>,
    );

    fireEvent.click(screen.getByRole('button', { name: '已断开' }));
    expect(screen.getByText('状态')).toBeInTheDocument();
    expect(screen.getByText('URL')).toBeInTheDocument();
    expect(screen.getByText('未配置')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '重新连接' })).toBeInTheDocument();
  });
});

describe('AddCustomChainForm (zh-CN)', () => {
  it('localizes the labels, expected-chain hint and validation errors', () => {
    setLocale('zh-CN');
    render(<AddCustomChainForm onAdded={vi.fn()} expectedChainId={5} />);

    const urlInput = screen.getByLabelText('RPC URL');
    expect(urlInput).toHaveAttribute('placeholder', 'RPC URL（http://127.0.0.1:8545）');
    expect(screen.getByLabelText('链名称')).toHaveAttribute('placeholder', '名称（可选）');
    expect(screen.getByLabelText('原生代币符号')).toHaveAttribute('placeholder', '符号');
    expect(screen.getByLabelText('原生代币小数位数')).toHaveAttribute('placeholder', '小数位数');
    expect(screen.getByText('此页面面向链 5——实际注册的是 RPC 所报告的网络。')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '添加链' }));
    expect(screen.getByRole('alert')).toHaveTextContent('请输入该链的 RPC URL（http 或 https）。');

    fireEvent.change(urlInput, { target: { value: 'http://127.0.0.1:8545' } });
    fireEvent.change(screen.getByLabelText('原生代币小数位数'), { target: { value: '1.5' } });
    fireEvent.click(screen.getByRole('button', { name: '添加链' }));
    expect(screen.getByRole('alert')).toHaveTextContent('小数位数必须是整数（通常为 18）。');
  });
});
