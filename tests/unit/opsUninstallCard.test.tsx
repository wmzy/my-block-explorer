import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, View, createRoutes } from '@native-router/react';
import '@testing-library/jest-dom/vitest';
import Ops, { uninstallErrorText } from '@/views/Ops';
import { ApiError } from '@/util/apiError';
import type { OpsSummary, UninstallPreview } from '@/services/opsSummary';

const { mockUseOpsSummary, mockFetchPreview, mockRequestUninstall } = vi.hoisted(() => ({
  mockUseOpsSummary: vi.fn(),
  mockFetchPreview: vi.fn(),
  mockRequestUninstall: vi.fn(),
}));

const { mockReconnect } = vi.hoisted(() => ({ mockReconnect: vi.fn() }));

vi.mock('@/hooks/ServiceDiscoveryContext', () => ({
  useServiceDiscovery: () => ({ reconnect: mockReconnect }),
}));
vi.mock('@/components/TopNavigation', () => ({
  default: () => <div data-testid="top-navigation" />,
}));

vi.mock('@/views/Home/Landing', () => ({
  readRememberedChainId: () => 1,
}));

vi.mock('@/services/metadataPacks', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/metadataPacks')>();
  return {
    ...actual,
    useMetadataPacks: () => ({
      data: { packs: [] },
      loading: false,
      error: undefined,
      fetching: false,
      refetch: vi.fn(),
    }),
  };
});

vi.mock('@/services/opsSummary', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/opsSummary')>();
  return {
    ...actual,
    useOpsSummary: (...args: unknown[]) => mockUseOpsSummary(...args),
    fetchUninstallPreview: (...args: unknown[]) => mockFetchPreview(...args),
    requestBackendUninstall: (...args: unknown[]) => mockRequestUninstall(...args),
  };
});

const refetch = vi.fn();

const FULL_SUMMARY: OpsSummary = {
  meta: { version: '1.2.3', uptimeSeconds: 60, timestamp: '2026-09-30T10:00:00.000Z' },
  storage: {
    mainDbBytes: 1000,
    perChainDbFiles: [],
    solcCache: { files: 0, bytes: 0 },
  },
  indexing: { total: 0, chains: [] },
  watch: { total: 0, subscriptions: [] },
  rateLimit: { buckets: [] },
  deepScan: { total: 0, byStatus: {} },
  artifacts: {
    configured: false,
    dirs: [],
    missingDirs: [],
    running: false,
    lastScanAt: null,
    durationMs: null,
    counts: { artifacts: 0, verified: 0, alreadyVerified: 0, unmatched: 0, skipped: 0, errors: 0 },
    items: [],
    chainErrors: [],
  },
};

const PREVIEW: UninstallPreview = {
  targets: [
    {
      kind: 'data-dir',
      path: '/srv/explorer/data',
      label: 'data',
      exists: true,
      bytes: 21_840_000,
      files: 3,
    },
    {
      kind: 'tmp-scratch',
      path: '/tmp/block-explorer-contracts',
      label: '…/block-explorer-contracts',
      exists: false,
      bytes: 0,
      files: 0,
    },
  ],
  existingBytes: 21_840_000,
  existingFiles: 3,
  confirmPhrase: 'uninstall',
};

const routes = createRoutes([{ path: '/ops', component: () => Ops }]);

const renderOps = async () => {
  render(
    <MemoryRouter routes={routes} initialEntries={['/ops']}>
      <View />
    </MemoryRouter>,
  );
  expect(await screen.findByText('Ops Dashboard')).toBeInTheDocument();
};

const openDialog = async () => {
  fireEvent.click(screen.getByTestId('uninstall-button'));
  await waitFor(() => {
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
};

const typePhrase = (phrase: string) => {
  fireEvent.change(screen.getByTestId('uninstall-confirm-input'), {
    target: { value: phrase },
  });
};

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  mockUseOpsSummary.mockReturnValue({
    data: FULL_SUMMARY,
    loading: false,
    fetching: false,
    error: undefined,
    failureCount: 0,
    stale: false,
    dataUpdatedAt: 123,
    refetch,
  });
  mockFetchPreview.mockResolvedValue(PREVIEW);
  mockRequestUninstall.mockResolvedValue({ status: 'scheduled', graceMs: 1500 });
});

describe('the danger card', () => {
  it('renders as part of a loaded dashboard', async () => {
    await renderOps();
    expect(screen.getByTestId('uninstall-button')).toBeInTheDocument();
    expect(screen.getByText(/The in-server equivalent of/)).toBeInTheDocument();
  });

  it('does not render when the summary failed or is gated', async () => {
    mockUseOpsSummary.mockReturnValue({
      data: undefined,
      loading: false,
      fetching: false,
      error: new ApiError('Invalid admin token.', 403),
      failureCount: 1,
      stale: false,
      dataUpdatedAt: 0,
      refetch,
    });
    await renderOps();
    expect(screen.queryByTestId('uninstall-button')).not.toBeInTheDocument();
  });
});

const executeButton = (): HTMLButtonElement => screen.getByTestId('uninstall-execute');

describe('preview flow', () => {
  it('opens the dialog, loads the enumeration and renders every target honestly', async () => {
    await renderOps();
    await openDialog();

    await waitFor(() => {
      expect(screen.getByTestId('uninstall-preview')).toBeInTheDocument();
    });
    expect(mockFetchPreview).toHaveBeenCalledTimes(1);
    expect(screen.getByText('data')).toBeInTheDocument();
    expect(screen.getAllByText(/20.83 MB/)).toHaveLength(2);
    expect(screen.getAllByText(/3 files?/)).toHaveLength(2);
    expect(screen.getByText('not present')).toBeInTheDocument();
    expect(screen.getByText('uninstall', { selector: 'code' })).toBeInTheDocument();
  });

  it('keeps Erase disabled until the phrase matches exactly', async () => {
    await renderOps();
    await openDialog();
    await waitFor(() => {
      expect(screen.getByTestId('uninstall-preview')).toBeInTheDocument();
    });

    const execute = executeButton();
    expect(execute.disabled).toBe(true);
    typePhrase('uninstal');
    expect(execute.disabled).toBe(true);
    typePhrase('uninstall');
    expect(execute.disabled).toBe(false);
  });

  it('disables Erase entirely when nothing exists to delete', async () => {
    mockFetchPreview.mockResolvedValue({
      ...PREVIEW,
      targets: PREVIEW.targets.map(target => ({ ...target, exists: false })),
      existingBytes: 0,
      existingFiles: 0,
    });
    await renderOps();
    await openDialog();

    await waitFor(() => {
      expect(screen.getByText(/Nothing to delete/)).toBeInTheDocument();
    });
    typePhrase('uninstall');
    expect(executeButton().disabled).toBe(true);
  });

  it('classifies a preview failure and offers Retry', async () => {
    mockFetchPreview.mockRejectedValue(new ApiError('Invalid admin token.', 403));
    await renderOps();
    await openDialog();

    const error = await screen.findByTestId('uninstall-error');
    expect(error).toHaveTextContent(/requires an admin token/);

    mockFetchPreview.mockResolvedValue(PREVIEW);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(screen.getByTestId('uninstall-preview')).toBeInTheDocument();
    });
  });

  it('renders the fail-closed face for an unconfigured server, with the CLI alternative', async () => {
    mockFetchPreview.mockRejectedValue(
      new ApiError(
        'Admin operations are disabled. Set ADMIN_TOKEN on the server to enable them.',
        403,
      ),
    );
    await renderOps();
    await openDialog();

    const error = await screen.findByTestId('uninstall-error');
    expect(error).toHaveTextContent(/no ADMIN_TOKEN configured/);
    expect(error).toHaveTextContent(/fails closed/);
    expect(error).toHaveTextContent(/reload this page/);
    expect(error).toHaveTextContent(/my-block-explorer uninstall/);
    expect(screen.queryByTestId('uninstall-preview')).not.toBeInTheDocument();
  });
});

describe('execute flow', () => {
  it('sends the verbatim phrase, swaps to the terminal state and toasts', async () => {
    await renderOps();
    await openDialog();
    await waitFor(() => {
      expect(screen.getByTestId('uninstall-preview')).toBeInTheDocument();
    });

    typePhrase('uninstall');
    fireEvent.click(screen.getByTestId('uninstall-execute'));

    await waitFor(() => {
      expect(screen.getByTestId('uninstall-accepted')).toBeInTheDocument();
    });
    expect(mockRequestUninstall).toHaveBeenCalledWith('uninstall');
    const { toast } = await import('haze-ui');
    expect(toast.danger).toHaveBeenCalledWith(
      'Erasure scheduled — the backend is shutting down and exits after deleting.',
      { duration: 8000 },
    );
  });

  it('falls back to the confirm state with the classified error on failure', async () => {
    mockRequestUninstall.mockRejectedValue(new ApiError('…retry after 7s.', 429));
    await renderOps();
    await openDialog();
    await waitFor(() => {
      expect(screen.getByTestId('uninstall-preview')).toBeInTheDocument();
    });

    typePhrase('uninstall');
    fireEvent.click(screen.getByTestId('uninstall-execute'));

    await waitFor(() => {
      expect(screen.getByTestId('uninstall-error')).toBeInTheDocument();
    });
    expect(screen.getByTestId('uninstall-error')).toHaveTextContent(/retry after 7s/);
    expect(screen.getByTestId('uninstall-confirm-input')).toBeInTheDocument();
  });
});

describe('uninstallErrorText — pure classification', () => {
  it('covers the gate faces, the limiter wait and an unreachable backend', () => {
    expect(uninstallErrorText(new ApiError('Invalid admin token.', 403))).toMatch(
      /requires an admin token/,
    );
    expect(
      uninstallErrorText(
        new ApiError(
          'Admin operations are disabled. Set ADMIN_TOKEN on the server to enable them.',
          403,
        ),
      ),
    ).toMatch(/no ADMIN_TOKEN configured.*fails closed.*my-block-explorer uninstall/s);
    expect(uninstallErrorText(new ApiError('…retry after 3s.', 429))).toBe(
      'Too many requests — retry after 3s.',
    );
    expect(uninstallErrorText(new ApiError('Network error', 0))).toMatch(/unreachable/);
    expect(uninstallErrorText(new Error('plain failure'))).toBe('plain failure');
  });
});
