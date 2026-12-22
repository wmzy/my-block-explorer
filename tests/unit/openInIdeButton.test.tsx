import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { toast } from 'haze-ui';
import { OpenInIdeButton } from '@/views/Contract/OpenInIdeButton';
import { ApiError } from '@/util/apiError';

const { mockGet, mockPost } = vi.hoisted(() => ({
  mockGet: vi.fn(),
  mockPost: vi.fn(),
}));

vi.mock('@/util/http', () => ({
  get: mockGet,
  post: mockPost,
}));

const ADDRESS = '0xabc0000000000000000000000000000000000001';

describe('OpenInIdeButton', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders nothing when no IDEs are detected', async () => {
    mockGet.mockResolvedValue({ ides: [] });

    const { container } = render(<OpenInIdeButton chainId={1} address={ADDRESS} />);

    await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(1));
    expect(container.querySelector('button')).toBeNull();
    expect(container.textContent).toBe('');
  });

  it('renders nothing when the detection call fails', async () => {
    mockGet.mockRejectedValue(new Error('network down'));

    const { container } = render(<OpenInIdeButton chainId={1} address={ADDRESS} />);

    await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(container.querySelector('button')).toBeNull());
  });

  it('opens the single detected IDE directly, without a toast', async () => {
    mockGet.mockResolvedValue({ ides: [{ id: 'vscode', displayName: 'VS Code' }] });
    mockPost.mockResolvedValue({});

    render(<OpenInIdeButton chainId={1} address={ADDRESS} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Open in VS Code' }));

    await waitFor(() =>
      expect(mockPost).toHaveBeenCalledWith(`/api/chains/1/contracts/${ADDRESS}/open-in-ide`, {
        ide: 'vscode',
      }),
    );
    expect(vi.mocked(toast.danger)).not.toHaveBeenCalled();
  });

  it('surfaces open failures via a toast instead of failing silently', async () => {
    mockGet.mockResolvedValue({ ides: [{ id: 'vscode', displayName: 'VS Code' }] });
    mockPost.mockRejectedValue(new Error('bridge unreachable'));

    render(<OpenInIdeButton chainId={1} address={ADDRESS} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Open in VS Code' }));

    await waitFor(() =>
      expect(vi.mocked(toast.danger)).toHaveBeenCalledWith('Failed to open in IDE: bridge unreachable'),
    );
  });

  it('points a 403 at the admin-token gate with the established guidance', async () => {
    mockGet.mockResolvedValue({ ides: [{ id: 'vscode', displayName: 'VS Code' }] });
    mockPost.mockRejectedValue(new ApiError('admin token required', 403));

    render(<OpenInIdeButton chainId={1} address={ADDRESS} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Open in VS Code' }));

    await waitFor(() =>
      expect(vi.mocked(toast.danger)).toHaveBeenCalledWith(
        'Failed to open in IDE: requires admin token — set it via ⚙️ RPC → Admin token. The server must have ADMIN_TOKEN configured.',
      ),
    );
  });

  it('never shows the previous contract\'s IDEs after a prop change', async () => {
    const deferred: Array<{ settle: (v: unknown, ok: boolean) => void }> = [];
    mockGet.mockImplementation(
      () =>
        new Promise((resolve, reject) =>
          deferred.push({ settle: (v, ok) => (ok ? resolve(v) : reject(v)) }),
        ),
    );

    const ADDRESS_A = '0xaaa0000000000000000000000000000000000001';
    const ADDRESS_B = '0xbbb0000000000000000000000000000000000002';
    const { rerender, container } = render(<OpenInIdeButton chainId={1} address={ADDRESS_A} />);
    await waitFor(() => expect(deferred).toHaveLength(1));

    rerender(<OpenInIdeButton chainId={1} address={ADDRESS_B} />);
    await waitFor(() => expect(deferred).toHaveLength(2));

    deferred[1].settle({ ides: [{ id: 'idea', displayName: 'IntelliJ' }] }, true);
    await screen.findByRole('button', { name: 'Open in IntelliJ' });
    deferred[0].settle({ ides: [{ id: 'vscode', displayName: 'VS Code' }] }, true);

    await waitFor(() => {
      expect(container.textContent).not.toContain('VS Code');
    });
    expect(screen.getByRole('button', { name: 'Open in IntelliJ' })).toBeInTheDocument();
  });

  it('never shows a stale IDE list when the newer detection FAILS', async () => {
    const deferred: Array<{ settle: (v: unknown, ok: boolean) => void }> = [];
    mockGet.mockImplementation(
      () =>
        new Promise((resolve, reject) =>
          deferred.push({ settle: (v, ok) => (ok ? resolve(v) : reject(v)) }),
        ),
    );

    const ADDRESS_A = '0xaaa0000000000000000000000000000000000001';
    const ADDRESS_B = '0xbbb0000000000000000000000000000000000002';
    const { rerender, container } = render(<OpenInIdeButton chainId={1} address={ADDRESS_A} />);
    await waitFor(() => expect(deferred).toHaveLength(1));

    rerender(<OpenInIdeButton chainId={1} address={ADDRESS_B} />);
    await waitFor(() => expect(deferred).toHaveLength(2));

    deferred[1].settle(new Error('network down'), false);
    await waitFor(() => expect(container.querySelector('button')).toBeNull());
    deferred[0].settle({ ides: [{ id: 'vscode', displayName: 'VS Code' }] }, true);

    await waitFor(() => {
      expect(container.textContent).not.toContain('VS Code');
    });
    expect(container.querySelector('button')).toBeNull();
  });
});
