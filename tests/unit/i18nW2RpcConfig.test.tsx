import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { useControl } from 'react-use-control';
import { MemoryRouter, createRoutes } from '@native-router/react';
import RpcConfig from '@/components/RpcConfig';
import { toast } from 'haze-ui';
import { clearAdminToken } from '@/util/adminAuth';
import { setLocale, tPlural } from '@/i18n/locale';
import { serializeBackup, type BackupParts } from '@/util/localBackup';
import { THEME_STORAGE_KEY } from '@/util/storageKeys';

const {
  mockGetRpcConfigs,
  mockHttpGet,
  mockCollectBackupParts,
  mockExportBackupFile,
  mockExecuteRestore,
} = vi.hoisted(() => ({
  mockGetRpcConfigs: vi.fn(),
  mockHttpGet: vi.fn(),
  mockCollectBackupParts: vi.fn(),
  mockExportBackupFile: vi.fn(),
  mockExecuteRestore: vi.fn(),
}));

vi.mock('@/util/rpcConfigService', () => ({
  getRpcConfigs: mockGetRpcConfigs,
  saveRpcConfig: vi.fn(),
  deleteRpcConfig: vi.fn(),
  testRpcConnection: vi.fn(),
}));

vi.mock('@/util/http', () => ({
  get: mockHttpGet,
}));

vi.mock('@/config/chains', () => ({
  getChainName: () => 'Ethereum',
}));

vi.mock('@/services/backupRestore', () => ({
  collectBackupParts: mockCollectBackupParts,
  exportBackupFile: mockExportBackupFile,
  executeRestore: mockExecuteRestore,
}));

const BlankPage = () => null;
function OpenRpcConfig() {
  const [, , control] = useControl<boolean>(true);
  return (
    <MemoryRouter
      routes={createRoutes([{ path: '/about/coverage', component: () => BlankPage }])}
      initialEntries={['/about/coverage']}
    >
      <RpcConfig open={control} chainId={1} />
    </MemoryRouter>
  );
}

const CUSTOM_CONFIG = {
  id: '1',
  chainId: 1,
  name: 'My node',
  url: 'https://rpc.example',
  isCustom: true,
  maxEventRange: 15000,
};

const BACKUP_PARTS: BackupParts = {
  labels: [
    {
      chainId: 1,
      address: '0x1234567890abcdef1234567890abcdef12345678',
      label: 'Cold wallet',
      note: null,
      source: 'user',
      updatedAt: null,
    },
  ],
  customChains: [
    { chainId: 31337, name: 'Anvil', symbol: 'ETH', decimals: 18, rpcUrl: 'http://127.0.0.1:8545' },
  ],
  rpcConfigs: [
    {
      chainId: 1,
      name: 'Ethereum',
      url: 'https://eth.example/rpc',
      supportsHistory: true,
      maxEventRange: 10_000,
    },
  ],
  browser: {
    watchlist: null,
    theme: 'dark',
    locale: null,
    ipfsGateway: 'https://pin.mydomain.dev',
    customAbis: [],
    privateNotes: [],
  },
};

beforeEach(() => {
  mockGetRpcConfigs.mockReset().mockResolvedValue([]);
  mockHttpGet.mockReset().mockResolvedValue(undefined);
  mockCollectBackupParts.mockReset();
  mockExportBackupFile.mockReset();
  mockExecuteRestore.mockReset();
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.danger).mockClear();
  localStorage.clear();
  clearAdminToken();
});

describe('RpcConfig settings modal (zh-CN)', () => {
  it('renders title, status fields, action buttons and the coverage link in zh-CN', async () => {
    setLocale('zh-CN');
    mockGetRpcConfigs.mockResolvedValue([CUSTOM_CONFIG]);
    render(<OpenRpcConfig />);

    expect(screen.getByRole('heading', { name: 'Ethereum RPC 配置' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '当前状态' })).toBeInTheDocument();
    expect(await screen.findByText('✅ 正在使用自定义 RPC 节点')).toBeInTheDocument();
    expect(screen.getByText('📊 事件查询范围：15000 个区块')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '恢复为默认节点' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '添加自定义 RPC' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '覆盖度等级说明' })).toBeInTheDocument();
  });

  it('labels the admin token field and toasts the verified message in zh-CN', async () => {
    setLocale('zh-CN');
    render(<OpenRpcConfig />);
    await screen.findByText('🔄 正在使用默认 RPC 节点');

    expect(screen.getByRole('heading', { name: '管理员令牌' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('管理员令牌（保存在此浏览器）'), {
      target: { value: 'secret-token' },
    });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    await waitFor(() => {
      expect(mockHttpGet).toHaveBeenCalledWith('/api/sql/tables');
    });
    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith('管理员令牌已保存并通过验证。');
    });
    expect(toast.danger).not.toHaveBeenCalled();
  });

  it('renders the backup section and interpolates export notes in zh-CN', async () => {
    setLocale('zh-CN');
    render(<OpenRpcConfig />);

    expect(await screen.findByRole('heading', { name: '备份与恢复' })).toBeInTheDocument();
    expect(screen.getByText(/将你的地址标签、自定义链和此浏览器的偏好设置/)).toBeInTheDocument();

    mockCollectBackupParts.mockResolvedValue({
      ...BACKUP_PARTS,
      notes: ['server data skipped — backend unreachable'],
    });
    fireEvent.click(screen.getByRole('button', { name: '导出备份' }));
    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith(
        '备份已导出——附带说明：\nserver data skipped — backend unreachable',
      );
    });

    mockCollectBackupParts.mockResolvedValue(BACKUP_PARTS);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '导出备份' })).toBeEnabled(),
    );
    fireEvent.click(screen.getByRole('button', { name: '导出备份' }));
    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith('备份已导出到 explorer-backup.json。');
    });
  });

  it('lists the restore plan in zh-CN with interpolated counts and overwrite notes', async () => {
    setLocale('zh-CN');
    localStorage.setItem(THEME_STORAGE_KEY, 'light');
    render(<OpenRpcConfig />);

    const input = document.querySelector('input[type="file"]');
    if (input === null) throw new Error('backup file input not rendered');
    const file = new File([JSON.stringify(serializeBackup(BACKUP_PARTS))], 'explorer-backup.json', {
      type: 'application/json',
    });
    fireEvent.change(input, { target: { files: [file] } });

    const confirm = await screen.findByTestId('restore-confirm');
    expect(confirm).toHaveTextContent('恢复此备份？');
    expect(confirm).toHaveTextContent('1 个地址标签将保存到后端');
    expect(confirm).toHaveTextContent('1 条自定义链将重新注册（每个 RPC 都会在服务端探测）');
    expect(confirm).toHaveTextContent('1 项 RPC 端点覆盖将被保存');
    expect(confirm).toHaveTextContent('2 个浏览器偏好键将被写入（其中 1 项将覆盖当前值）');
    expect(screen.getByRole('button', { name: '立即恢复' })).toBeEnabled();
  });

  it('re-renders the modal copy live when the locale changes while open', async () => {
    render(<OpenRpcConfig />);
    await screen.findByText('🔄 Using the default RPC node');

    expect(screen.getByRole('heading', { name: 'Ethereum RPC Configuration' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Admin token' })).toBeInTheDocument();

    act(() => {
      setLocale('zh-CN');
    });

    expect(screen.getByRole('heading', { name: 'Ethereum RPC 配置' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '管理员令牌' })).toBeInTheDocument();
    expect(screen.getByText('🔄 正在使用默认 RPC 节点')).toBeInTheDocument();
  });

  it('picks the Chinese plural pair for the legacy watchlist report line', () => {
    setLocale('zh-CN');
    expect(tPlural('rpcConfig.backup.reportLegacyWatchlist', 1)).toBe(
      '⚠️ 已跳过 1 条旧版浏览器监听列表条目——旧列表未记录链 ID；请在“监听列表”面板中重新添加。',
    );
    expect(tPlural('rpcConfig.backup.reportLegacyWatchlist', 3)).toBe(
      '⚠️ 已跳过 3 条旧版浏览器监听列表条目——旧列表未记录链 ID；请在“监听列表”面板中重新添加。',
    );

    setLocale('en');
    expect(tPlural('rpcConfig.backup.reportLegacyWatchlist', 1)).toContain(
      '1 legacy browser watchlist entry skipped',
    );
    expect(tPlural('rpcConfig.backup.reportLegacyWatchlist', 2)).toContain(
      '2 legacy browser watchlist entries skipped',
    );
  });
});
