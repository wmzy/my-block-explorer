import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MemoryRouter, createRoutes } from '@native-router/react';
import { useControl } from 'react-use-control';
import RpcConfig from '@/components/RpcConfig';
import { toast } from 'haze-ui';
import { ApiError } from '@/util/apiError';
import { clearAdminToken, getAdminToken, setAdminToken } from '@/util/adminAuth';

const {
  mockGetRpcConfigs,
  mockSaveRpcConfig,
  mockDeleteRpcConfig,
  mockTestRpcConnection,
  mockHttpGet,
} = vi.hoisted(() => ({
  mockGetRpcConfigs: vi.fn(),
  mockSaveRpcConfig: vi.fn(),
  mockDeleteRpcConfig: vi.fn(),
  mockTestRpcConnection: vi.fn(),
  mockHttpGet: vi.fn(),
}));

vi.mock('@/util/rpcConfigService', () => ({
  getRpcConfigs: mockGetRpcConfigs,
  saveRpcConfig: mockSaveRpcConfig,
  deleteRpcConfig: mockDeleteRpcConfig,
  testRpcConnection: mockTestRpcConnection,
}));

vi.mock('@/util/http', () => ({
  get: mockHttpGet,
}));

vi.mock('@/config/chains', () => ({
  getChainName: () => 'Ethereum',
}));

const CUSTOM_CONFIG = {
  id: '1',
  chainId: 1,
  name: 'My node',
  url: 'https://rpc.example',
  isCustom: true,
};

const PASSING_TEST_RESULT = {
  status: 'success',
  latency: 12,
  detectedChainId: 1,
  supportsHistory: true,
  maxEventRange: 5000,
};

const BACKEND_UNCONNECTED = new ApiError('Backend not connected — indexed data unavailable', 0);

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

async function submitCustomRpc() {
  fireEvent.click(screen.getByRole('button', { name: 'Add custom RPC' }));
  fireEvent.change(screen.getByLabelText('Node name'), { target: { value: 'My node' } });
  fireEvent.change(screen.getByLabelText('RPC URL'), { target: { value: 'https://rpc.example' } });
  fireEvent.click(screen.getByRole('button', { name: 'Test & save' }));
}

async function saveAdminToken(token: string) {
  fireEvent.change(screen.getByLabelText('Admin token (stored in this browser)'), {
    target: { value: token },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
}

describe('RpcConfig admin gating', () => {
  beforeEach(() => {
    mockGetRpcConfigs.mockReset().mockResolvedValue([]);
    mockSaveRpcConfig.mockReset().mockResolvedValue(undefined);
    mockDeleteRpcConfig.mockReset().mockResolvedValue(undefined);
    mockTestRpcConnection.mockReset().mockResolvedValue(PASSING_TEST_RESULT);
    mockHttpGet.mockReset().mockResolvedValue(undefined);
    clearAdminToken();
  });

  it('shows the current config without an admin token (reads are open)', async () => {
    mockGetRpcConfigs.mockResolvedValue([CUSTOM_CONFIG]);

    render(<OpenRpcConfig />);

    expect(await screen.findByText('https://rpc.example')).toBeInTheDocument();
    expect(screen.getByLabelText('Admin token (stored in this browser)')).toBeInTheDocument();
    expect(screen.queryByText(/Saving requires an admin token/)).not.toBeInTheDocument();
  });

  it('falls back to the default-node state without a notice when the config fetch fails', async () => {
    mockGetRpcConfigs.mockRejectedValue(new Error('network down'));

    render(<OpenRpcConfig />);

    expect(await screen.findByText(/Using the default RPC node/)).toBeInTheDocument();
    expect(screen.queryByText(/Saving requires an admin token/)).not.toBeInTheDocument();
  });

  it('warns that saved configs affect every user of the backend, with the form open or closed', async () => {
    render(<OpenRpcConfig />);
    await screen.findByText(/Using the default RPC node/);

    const hint = 'Saved RPC configs apply to this backend for ALL users, not just this browser.';
    expect(screen.getByText(hint)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Add custom RPC' }));
    expect(screen.getByText(hint)).toBeInTheDocument();
  });

  it('shows the save-scoped notice and server message when saving 403s, then clears it after a token save and retry', async () => {
    mockSaveRpcConfig
      .mockRejectedValueOnce(new ApiError('Invalid admin token.', 403))
      .mockResolvedValueOnce(undefined);

    render(<OpenRpcConfig />);
    await screen.findByText(/Using the default RPC node/);

    await submitCustomRpc();

    expect(await screen.findByText(/Saving requires an admin token/)).toBeInTheDocument();
    expect(toast.danger).toHaveBeenCalledWith('Invalid admin token.');

    await saveAdminToken('secret-token');

    await waitFor(() => {
      expect(getAdminToken()).toBe('secret-token');
    });
    await waitFor(() => {
      expect(screen.queryByText(/Saving requires an admin token/)).not.toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Test & save' }));
    await waitFor(() => {
      expect(mockSaveRpcConfig).toHaveBeenCalledTimes(2);
    });
    expect(toast.success).toHaveBeenCalledWith('RPC configuration saved successfully!');
    expect(screen.queryByText(/Saving requires an admin token/)).not.toBeInTheDocument();
  });

  it('shows the real degraded-mode cause instead of generic network advice when saving without a backend', async () => {
    mockSaveRpcConfig.mockRejectedValueOnce(BACKEND_UNCONNECTED);

    render(<OpenRpcConfig />);
    await screen.findByText(/Using the default RPC node/);

    await submitCustomRpc();

    await waitFor(() => {
      expect(toast.danger).toHaveBeenCalledWith('Backend not connected — indexed data unavailable');
    });
    expect(toast.danger).not.toHaveBeenCalledWith(
      'Failed to save configuration. Please check your network connection.',
    );
  });

  it('shows the notice when deleting the config 403s', async () => {
    mockGetRpcConfigs.mockResolvedValue([CUSTOM_CONFIG]);
    mockDeleteRpcConfig.mockRejectedValue(new ApiError('Invalid admin token.', 403));
    vi.spyOn(window, 'confirm').mockReturnValue(true);

    render(<OpenRpcConfig />);
    await screen.findByText('https://rpc.example');

    fireEvent.click(screen.getByRole('button', { name: 'Revert to default' }));

    expect(await screen.findByText(/Saving requires an admin token/)).toBeInTheDocument();
  });

  it('verifies the token against the server and toasts success when it is accepted', async () => {
    render(<OpenRpcConfig />);
    await screen.findByText(/Using the default RPC node/);

    await saveAdminToken('secret-token');

    await waitFor(() => {
      expect(mockHttpGet).toHaveBeenCalledWith('/api/sql/tables');
    });
    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith('Admin token saved & verified.');
    });
    expect(getAdminToken()).toBe('secret-token');
    expect(toast.danger).not.toHaveBeenCalled();
  });

  it('toasts the honest both-causes message when the server rejects the token with 403', async () => {
    mockHttpGet.mockRejectedValueOnce(new ApiError('Invalid admin token.', 403));

    render(<OpenRpcConfig />);
    await screen.findByText(/Using the default RPC node/);

    await saveAdminToken('wrong-token');

    await waitFor(() => {
      expect(toast.danger).toHaveBeenCalledWith(
        'Token saved, but the server rejected it — wrong token, or the server has no ADMIN_TOKEN configured.',
      );
    });
    expect(toast.success).not.toHaveBeenCalledWith('Admin token saved & verified.');
    expect(getAdminToken()).toBe('wrong-token');
  });

  it('surfaces the backend-not-connected message verbatim when verification cannot reach the server', async () => {
    mockHttpGet.mockRejectedValueOnce(BACKEND_UNCONNECTED);

    render(<OpenRpcConfig />);
    await screen.findByText(/Using the default RPC node/);

    await saveAdminToken('secret-token');

    await waitFor(() => {
      expect(toast.danger).toHaveBeenCalledWith('Backend not connected — indexed data unavailable');
    });
    expect(toast.success).not.toHaveBeenCalledWith('Admin token saved & verified.');
  });

  it('stores the entered token and refetches configs after save', async () => {
    mockGetRpcConfigs.mockResolvedValueOnce([]).mockResolvedValueOnce([CUSTOM_CONFIG]);

    render(<OpenRpcConfig />);
    await screen.findByText(/Using the default RPC node/);

    await saveAdminToken('secret-token');

    await waitFor(() => {
      expect(getAdminToken()).toBe('secret-token');
    });

    await waitFor(() => {
      expect(mockGetRpcConfigs).toHaveBeenCalledTimes(2);
    });
    expect(await screen.findByText('https://rpc.example')).toBeInTheDocument();
  });

  it('clears the stored token and refetches the config list', async () => {
    setAdminToken('secret-token');
    mockGetRpcConfigs.mockResolvedValue([CUSTOM_CONFIG]);

    render(<OpenRpcConfig />);
    expect(await screen.findByText('https://rpc.example')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));

    await waitFor(() => {
      expect(getAdminToken()).toBeNull();
    });
    await waitFor(() => {
      expect(mockGetRpcConfigs).toHaveBeenCalledTimes(2);
    });
    expect(screen.queryByText(/Saving requires an admin token/)).not.toBeInTheDocument();
  });
});

describe('RpcConfig coverage legend link', () => {
  beforeEach(() => {
    mockGetRpcConfigs.mockReset().mockResolvedValue([]);
    mockSaveRpcConfig.mockReset().mockResolvedValue(undefined);
    mockDeleteRpcConfig.mockReset().mockResolvedValue(undefined);
    mockTestRpcConnection.mockReset().mockResolvedValue(PASSING_TEST_RESULT);
    mockHttpGet.mockReset().mockResolvedValue(undefined);
    clearAdminToken();
  });

  it('links the coverage legend from a muted footer, closing the modal on navigate', () => {
    render(<OpenRpcConfig />);

    const link = screen.getByRole('link', { name: 'Coverage levels explained' });
    expect(link).toHaveAttribute('href', '/about/coverage');

    fireEvent.click(link);
    expect(screen.queryByTestId('dialog')).not.toBeInTheDocument();
  });
});
