import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, View, createRoutes } from '@native-router/react';
import '@testing-library/jest-dom/vitest';
import Ops, { formatChainLabel, formatStatusCounts } from '@/views/Ops';
import { adminGateFromError } from '@/util/adminGate';
import { ApiError } from '@/util/apiError';
import type { OpsArtifacts, OpsSummary } from '@/services/opsSummary';

const { mockUseOpsSummary, mockFetchPreview, mockRequestUninstall, mockRescanArtifacts } =
  vi.hoisted(() => ({
    mockUseOpsSummary: vi.fn(),
    mockFetchPreview: vi.fn(),
    mockRequestUninstall: vi.fn(),
    mockRescanArtifacts: vi.fn(),
  }));

const { mockReconnect } = vi.hoisted(() => ({ mockReconnect: vi.fn() }));

vi.mock('@/hooks/ServiceDiscoveryContext', () => ({
  useServiceDiscovery: () => ({ reconnect: mockReconnect }),
}));
vi.mock('@/components/TopNavigation', () => ({
  default: () => <div data-testid="top-navigation" />,
}));

vi.mock('@/services/opsSummary', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/opsSummary')>();
  return {
    ...actual,
    useOpsSummary: (...args: unknown[]) => mockUseOpsSummary(...args),
    fetchUninstallPreview: (...args: unknown[]) => mockFetchPreview(...args),
    requestBackendUninstall: (...args: unknown[]) => mockRequestUninstall(...args),
    rescanArtifacts: (...args: unknown[]) => mockRescanArtifacts(...args),
  };
});

vi.mock('@/views/Home/Landing', () => ({
  readRememberedChainId: () => 1,
}));

vi.mock('@/services/metadataPacks', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/metadataPacks')>();
  const pack = {
    id: 'token-logos',
    name: 'Token logos',
    description: 'Token icons keyed by chain and address.',
    source: 'Trust Wallet assets',
    sourceUrl: 'https://github.com/trustwallet/assets',
    license: 'MIT',
    notes: 'Catalog-only; downloaded on demand.',
    datasets: [{ label: 'ethereum tokenlist.json', chainId: 1, url: 'https://example.test/a' }],
    installed: true,
    installedAt: '2026-12-24T10:00:00.000Z',
    updatedAt: '2026-12-24T10:00:00.000Z',
    itemCount: 120,
    inCatalog: true,
  };
  return {
    ...actual,
    useMetadataPacks: () => ({
      data: { packs: [pack] },
      loading: false,
      error: undefined,
      fetching: false,
      refetch: vi.fn(),
    }),
  };
});

const refetch = vi.fn();

const FULL_ARTIFACTS: OpsArtifacts = {
  configured: true,
  dirs: ['/srv/app/out'],
  missingDirs: ['/srv/app/missing-artifacts'],
  running: false,
  lastScanAt: '2026-09-25T09:59:00.000Z',
  durationMs: 1840,
  counts: { artifacts: 4, verified: 1, alreadyVerified: 1, unmatched: 1, skipped: 0, errors: 1 },
  items: [
    {
      dir: '/srv/app/out',
      path: '/srv/app/out/Counter.json',
      kind: 'foundry-artifact',
      contractName: 'Counter',
      compilerVersion: '0.8.24+commit.e11b9ed9',
      status: 'verified',
      chainId: 31337,
      address: '0xabc0000000000000000000000000000000000def',
      tier: 'exact',
    },
    {
      dir: '/srv/app/out',
      path: '/srv/app/out/Token.json',
      kind: 'foundry-artifact',
      contractName: 'Token',
      status: 'already-verified',
      chainId: 31337,
      address: '0xabc0000000000000000000000000000000000def',
      tier: 'matches-metadata-only',
    },
    {
      dir: '/srv/app/out',
      path: '/srv/app/out/Orphan.json',
      kind: 'foundry-artifact',
      contractName: 'Orphan',
      status: 'unmatched',
      reason: 'No configured chain has a contract with matching runtime bytecode.',
    },
    {
      dir: '/srv/app/out',
      path: '/srv/app/out/Broken.json',
      kind: 'hardhat-build-info',
      contractName: 'Broken',
      status: 'error',
      reason: 'solc 0.8.99 is not available in the compiler cache.',
    },
  ],
  chainErrors: [{ chainId: 8453, message: 'eth_getCode failed: 400 block range too large' }],
};

const FULL_SUMMARY: OpsSummary = {
  meta: { version: '1.2.3', uptimeSeconds: 3725, timestamp: '2026-09-25T10:00:00.000Z' },
  storage: {
    mainDbBytes: 21_840_000,
    perChainDbFiles: [
      {
        chainType: 'mainnet',
        name: 'ethereum',
        chainId: 1,
        bytes: 4_194_304,
        mtime: '2026-09-24T01:02:03.000Z',
      },
      {
        chainType: 'mainnet',
        name: 'backups-2026',
        chainId: null,
        bytes: 512,
        mtime: '2026-09-24T01:02:03.000Z',
      },
    ],
    solcCache: { files: 1, bytes: 8_842_000 },
  },
  indexing: {
    total: 3,
    chains: [
      { chainId: 1, statuses: { completed: 2, error: 1 }, total: 3 },
      { chainId: 11155111, statuses: { indexing: 1 }, total: 1 },
    ],
  },
  watch: {
    total: 1,
    subscriptions: [
      {
        chainId: 1,
        address: '0xabc0000000000000000000000000000000000abc',
        webhookConfigured: true,
      },
    ],
  },
  rateLimit: {
    buckets: [
      { name: 'ops-summary', capacity: 3, requestsPerMinute: 6, hits: 12, rejected: 0 },
      { name: 'sql-query', capacity: 3, requestsPerMinute: 6, hits: 4, rejected: 1 },
    ],
  },
  deepScan: { total: 2, byStatus: { running: 1, paused: 1 } },
  artifacts: FULL_ARTIFACTS,
};

const summaryQuery = (data: OpsSummary | undefined, error: Error | undefined = undefined) => ({
  data,
  loading: false,
  fetching: false,
  error,
  failureCount: 0,
  stale: false,
  dataUpdatedAt: 123,
  refetch,
});

const routes = createRoutes([{ path: '/ops', component: () => Ops }]);

const renderOps = async () => {
  render(
    <MemoryRouter routes={routes} initialEntries={['/ops']}>
      <View />
    </MemoryRouter>,
  );
  expect(await screen.findByText('Ops Dashboard')).toBeInTheDocument();
};

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  mockUseOpsSummary.mockReturnValue(summaryQuery(FULL_SUMMARY));
});

describe('cards render from a full summary', () => {
  it('renders the backend meta card with version, uptime and the refresh affordances', async () => {
    await renderOps();

    expect(screen.getByText('1.2.3')).toBeInTheDocument();
    expect(screen.getByText('1h 2m')).toBeInTheDocument();
    expect(screen.getByText('2026-09-25T10:00:00.000Z')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeInTheDocument();
    expect(screen.getByText(/Auto-refresh: 30s while visible/)).toBeInTheDocument();
  });

  it('renders the storage card: sizes, per-chain files, odd names flagged', async () => {
    await renderOps();

    expect(screen.getByText('20.83 MB')).toBeInTheDocument();
    expect(screen.getByText('ethereum (1)')).toBeInTheDocument();
    expect(screen.getAllByText('mainnet')).toHaveLength(2);
    expect(screen.getByText('4 MB')).toBeInTheDocument();
    expect(screen.getByText('backups-2026')).toBeInTheDocument();
    expect(screen.getByText('(id unknown)')).toBeInTheDocument();
  });

  it('renders per-chain indexing counts and deep-scan counts', async () => {
    await renderOps();

    expect(screen.getByText('chain 1')).toBeInTheDocument();
    expect(screen.getByText(/2 completed, 1 error/)).toBeInTheDocument();
    expect(screen.getByText('chain 11,155,111')).toBeInTheDocument();
    expect(screen.getByText(/1 paused, 1 running/)).toBeInTheDocument();
  });

  it('renders the watch subscription with its webhook flag', async () => {
    await renderOps();

    expect(screen.getByText(/0xabc0000000000000000000000000000000000abc/)).toBeInTheDocument();
    expect(screen.getByText('webhook configured')).toBeInTheDocument();
  });

  it('renders the rate-limit buckets table with totals and no per-client data', async () => {
    await renderOps();

    expect(screen.getByRole('columnheader', { name: 'Bucket' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: 'ops-summary' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: 'sql-query' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: '12' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: '1' })).toBeInTheDocument();
    expect(screen.getByText(/no per-client data/i)).toBeInTheDocument();
  });

  it('renders the metadata packs card with the catalog-only install flow and labels CSV tools', async () => {
    await renderOps();

    const card = screen.getByTestId('ops-metadata-packs-card');
    expect(card).toBeInTheDocument();
    expect(within(card).getByText('Metadata packs')).toBeInTheDocument();
    expect(within(card).getByTestId('ops-pack-row')).toBeInTheDocument();
    expect(within(card).getByText('Token logos')).toBeInTheDocument();
    expect(within(card).getByTestId('labels-csv-export')).toBeInTheDocument();
    expect(within(card).getByTestId('labels-csv-import')).toHaveAttribute(
      'accept',
      '.csv,text/csv',
    );
  });

  it('renders the mandatory Backup & Durability card with the three-modes copy', async () => {
    await renderOps();

    expect(screen.getByText('Backup & durability')).toBeInTheDocument();
    expect(
      screen.getByText(
        /Event indexes are hours of compute: stop the server and copy the data\/ directory for a cold backup\./,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/address labels/)).toBeInTheDocument();
    expect(
      screen.getByText(/lives in this browser only: theme, value unit, IPFS/i),
    ).toBeInTheDocument();
    expect(screen.queryByText(/\(labels, watchlist/i)).not.toBeInTheDocument();
  });
});

describe('honest degraded and empty states', () => {
  it('renders ONLY the failing section as unavailable, with its own Retry', async () => {
    mockUseOpsSummary.mockReturnValue(
      summaryQuery({
        ...FULL_SUMMARY,
        watch: { error: 'unavailable' },
      }),
    );
    await renderOps();

    expect(screen.getByText(/Watch status unavailable/)).toBeInTheDocument();
    expect(screen.getByText(/migrations apply at server boot/)).toBeInTheDocument();
    expect(screen.getByText('1.2.3')).toBeInTheDocument();
    expect(screen.getByText(/2 completed, 1 error/)).toBeInTheDocument();

    const retry = screen.getAllByRole('button', { name: 'Retry' })[0];
    fireEvent.click(retry);
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('renders every section unavailable when all collectors failed', async () => {
    mockUseOpsSummary.mockReturnValue(
      summaryQuery({
        meta: FULL_SUMMARY.meta,
        storage: { error: 'unavailable' },
        indexing: { error: 'unavailable' },
        watch: { error: 'unavailable' },
        rateLimit: { error: 'unavailable' },
        deepScan: { error: 'unavailable' },
        artifacts: { error: 'unavailable' },
      }),
    );
    await renderOps();

    expect(screen.getByText(/Storage status unavailable/)).toBeInTheDocument();
    expect(screen.getByText(/Indexing status unavailable/)).toBeInTheDocument();
    expect(screen.getByText(/Watch status unavailable/)).toBeInTheDocument();
    expect(screen.getByText(/Rate-limit status unavailable/)).toBeInTheDocument();
    expect(screen.getByText(/Deep-scan status unavailable/)).toBeInTheDocument();
    expect(screen.getByText(/Artifact verification status unavailable/)).toBeInTheDocument();
    expect(screen.getByText('1.2.3')).toBeInTheDocument();
    expect(screen.getByText(/copy the data\/ directory/)).toBeInTheDocument();
  });

  it('says so plainly when nothing has been indexed, watched or scanned yet', async () => {
    mockUseOpsSummary.mockReturnValue(
      summaryQuery({
        ...FULL_SUMMARY,
        storage: {
          mainDbBytes: null,
          perChainDbFiles: [],
          solcCache: { files: 0, bytes: 0 },
        },
        indexing: { total: 0, chains: [] },
        watch: { total: 0, subscriptions: [] },
        deepScan: { total: 0, byStatus: {} },
      }),
    );
    await renderOps();

    expect(screen.getByText(/size unknown/)).toBeInTheDocument();
    expect(screen.getByText(/No per-chain event databases yet/)).toBeInTheDocument();
    expect(screen.getByText(/No indexing ranges configured yet/)).toBeInTheDocument();
    expect(screen.getByText(/No watch subscriptions on this backend/)).toBeInTheDocument();
    expect(screen.getByText(/No deep-scan jobs recorded/)).toBeInTheDocument();
  });
});

const zeroArtifactCounts: OpsArtifacts['counts'] = {
  artifacts: 0,
  verified: 0,
  alreadyVerified: 0,
  unmatched: 0,
  skipped: 0,
  errors: 0,
};

const artifactSummary = (overrides: Partial<OpsArtifacts>): OpsSummary => ({
  ...FULL_SUMMARY,
  artifacts: { ...FULL_ARTIFACTS, ...overrides },
});

describe('artifact verification card', () => {
  beforeEach(() => {
    mockRescanArtifacts.mockReset();
  });

  it('renders the scan state, counts, dirs, chain errors and every item with its status and reason', async () => {
    await renderOps();

    const card = screen.getByTestId('ops-artifacts-card');
    expect(within(card).getByText('Artifact verification')).toBeInTheDocument();
    expect(within(card).getByTitle('2026-09-25T09:59:00.000Z')).toHaveTextContent(/Sep 25, 2026/);
    expect(within(card).getByText('1,840 ms')).toBeInTheDocument();
    expect(within(card).getByTestId('ops-artifacts-running')).toHaveTextContent('idle');
    expect(within(card).getByTestId('ops-artifacts-count-artifacts')).toHaveTextContent('4');
    expect(within(card).getByTestId('ops-artifacts-count-verified')).toHaveTextContent('1');
    expect(within(card).getByTestId('ops-artifacts-count-alreadyVerified')).toHaveTextContent('1');
    expect(within(card).getByTestId('ops-artifacts-count-unmatched')).toHaveTextContent('1');
    expect(within(card).getByTestId('ops-artifacts-count-skipped')).toHaveTextContent('0');
    expect(within(card).getByTestId('ops-artifacts-count-errors')).toHaveTextContent('1');
    expect(within(card).getByText('/srv/app/out')).toBeInTheDocument();
    expect(within(card).getByText('/srv/app/missing-artifacts')).toBeInTheDocument();
    expect(within(card).getByText('missing — not found on disk')).toBeInTheDocument();
    expect(within(card).getByText('chain 8,453')).toBeInTheDocument();
    expect(
      within(card).getByText(/eth_getCode failed: 400 block range too large/),
    ).toBeInTheDocument();

    const items = within(card).getAllByTestId('ops-artifact-item');
    expect(items).toHaveLength(4);
    expect(within(items[0]).getByText('Counter')).toBeInTheDocument();
    expect(within(items[0]).getByText('foundry-artifact')).toBeInTheDocument();
    expect(within(items[0]).getByText('/srv/app/out/Counter.json')).toBeInTheDocument();
    expect(within(items[0]).getByTestId('ops-artifact-status')).toHaveTextContent('verified');
    expect(within(items[0]).getByText('tier: exact')).toBeInTheDocument();
    const link = within(items[0]).getByRole('link');
    expect(link).toHaveAttribute(
      'href',
      '/chain/31337/contract/0xabc0000000000000000000000000000000000def',
    );
    expect(link).toHaveTextContent('chain 31,337 · 0xabc000...000def');
    expect(within(items[0]).queryByText(/No configured chain/)).not.toBeInTheDocument();

    expect(within(items[1]).getByTestId('ops-artifact-status')).toHaveTextContent(
      'already-verified',
    );
    expect(within(items[1]).getByText('tier: matches-metadata-only')).toBeInTheDocument();

    expect(within(items[2]).getByTestId('ops-artifact-status')).toHaveTextContent('unmatched');
    expect(
      within(items[2]).getByText(
        /No configured chain has a contract with matching runtime bytecode\./,
      ),
    ).toBeInTheDocument();

    expect(within(items[3]).getByTestId('ops-artifact-status')).toHaveTextContent('error');
    expect(within(items[3]).getByText('hardhat-build-info')).toBeInTheDocument();
    expect(
      within(items[3]).getByText(/solc 0\.8\.99 is not available in the compiler cache\./),
    ).toBeInTheDocument();
  });

  it('explains that ARTIFACT_DIRS is unset and disables Rescan when unconfigured', async () => {
    mockUseOpsSummary.mockReturnValue(
      summaryQuery(
        artifactSummary({
          configured: false,
          dirs: [],
          missingDirs: [],
          lastScanAt: null,
          durationMs: null,
          counts: zeroArtifactCounts,
          items: [],
          chainErrors: [],
        }),
      ),
    );
    await renderOps();

    const note = screen.getByTestId('ops-artifacts-unconfigured');
    expect(note).toHaveTextContent(/ARTIFACT_DIRS is not set/);
    expect(note).toHaveTextContent(/Foundry out\/ or Hardhat/);
    expect(screen.getByTestId('ops-artifacts-rescan')).toBeDisabled();
    expect(screen.queryByTestId('ops-artifact-item')).not.toBeInTheDocument();
    expect(screen.queryByText('No scan yet')).not.toBeInTheDocument();
  });

  it('says "No scan yet" before the first scan and reports an empty scan afterwards', async () => {
    mockUseOpsSummary.mockReturnValue(
      summaryQuery(
        artifactSummary({
          lastScanAt: null,
          durationMs: null,
          missingDirs: [],
          counts: zeroArtifactCounts,
          items: [],
          chainErrors: [],
        }),
      ),
    );
    await renderOps();
    expect(screen.getByText('No scan yet')).toBeInTheDocument();
    expect(screen.queryByText(/No build artifacts found/)).not.toBeInTheDocument();

    mockUseOpsSummary.mockReturnValue(
      summaryQuery(
        artifactSummary({
          missingDirs: [],
          counts: zeroArtifactCounts,
          items: [],
          chainErrors: [],
        }),
      ),
    );
    await renderOps();
    expect(
      screen.getByText(/No build artifacts found in the configured directories/),
    ).toBeInTheDocument();
  });

  it('shows the running indicator and disables Rescan while a server scan is running', async () => {
    mockUseOpsSummary.mockReturnValue(summaryQuery(artifactSummary({ running: true })));
    await renderOps();

    expect(screen.getByTestId('ops-artifacts-running')).toHaveTextContent('running');
    expect(screen.getByTestId('ops-artifacts-rescan')).toBeDisabled();
  });

  it('shows scanError verbatim and the "showing first N of M" line when items are truncated', async () => {
    mockUseOpsSummary.mockReturnValue(
      summaryQuery(
        artifactSummary({
          scanError: 'EACCES: permission denied, scandir /srv/app/out',
          counts: { ...zeroArtifactCounts, artifacts: 120, errors: 1 },
        }),
      ),
    );
    await renderOps();

    expect(screen.getByTestId('ops-artifacts-scan-error')).toHaveTextContent(
      'Last scan failed: EACCES: permission denied, scandir /srv/app/out',
    );
    expect(screen.getByTestId('ops-artifacts-truncated')).toHaveTextContent(
      'Showing first 4 of 120 artifacts.',
    );
  });

  it('surfaces a degraded artifact section as unavailable with its own Retry', async () => {
    mockUseOpsSummary.mockReturnValue(
      summaryQuery({ ...FULL_SUMMARY, artifacts: { error: 'unavailable' } }),
    );
    await renderOps();

    const card = screen.getByTestId('ops-artifacts-card');
    expect(within(card).getByText(/Artifact verification status unavailable/)).toBeInTheDocument();
    expect(within(card).queryByTestId('ops-artifacts-rescan')).not.toBeInTheDocument();
    fireEvent.click(within(card).getByRole('button', { name: 'Retry' }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('rescan success: calls rescanArtifacts once, reports the result and refetches the summary', async () => {
    mockRescanArtifacts.mockResolvedValue({
      ...FULL_ARTIFACTS,
      counts: {
        artifacts: 4,
        verified: 2,
        alreadyVerified: 1,
        unmatched: 0,
        skipped: 0,
        errors: 1,
      },
    });
    await renderOps();

    fireEvent.click(screen.getByTestId('ops-artifacts-rescan'));

    await waitFor(() => expect(mockRescanArtifacts).toHaveBeenCalledTimes(1));
    expect(mockRescanArtifacts).toHaveBeenCalledWith();
    await waitFor(() => expect(refetch).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId('ops-artifacts-rescan-note')).toHaveTextContent(
      'Rescan finished — 4 artifacts checked: 2 verified, 1 already verified, 0 unmatched, 0 skipped, 1 error.',
    );
  });

  it('rescan admin-gated failure: shows a readable admin-token hint instead of the raw 403', async () => {
    mockRescanArtifacts.mockRejectedValue(new ApiError('Invalid admin token.', 403));
    await renderOps();

    fireEvent.click(screen.getByTestId('ops-artifacts-rescan'));

    const error = await screen.findByTestId('ops-artifacts-error');
    expect(error).toHaveTextContent(/requires an admin token/);
    expect(error).toHaveTextContent(/RPC\/settings modal/);
    expect(error.textContent ?? '').not.toBe('Invalid admin token.');
    expect(refetch).not.toHaveBeenCalled();
  });

  it('rescan with ADMIN_TOKEN unset on the server: explains the disabled gate', async () => {
    mockRescanArtifacts.mockRejectedValue(
      new ApiError(
        'Admin operations are disabled. Set ADMIN_TOKEN on the server to enable them.',
        403,
      ),
    );
    await renderOps();

    fireEvent.click(screen.getByTestId('ops-artifacts-rescan'));

    expect(await screen.findByTestId('ops-artifacts-error')).toHaveTextContent(
      /ADMIN_TOKEN is unset/,
    );
    expect(refetch).not.toHaveBeenCalled();
  });

  it('rescan plain failure: shows the error text verbatim and does not refetch', async () => {
    mockRescanArtifacts.mockRejectedValue(new ApiError('Disk full while scanning', 500));
    await renderOps();

    fireEvent.click(screen.getByTestId('ops-artifacts-rescan'));

    expect(await screen.findByTestId('ops-artifacts-error')).toHaveTextContent(
      'Disk full while scanning',
    );
    expect(refetch).not.toHaveBeenCalled();
  });
});

describe('page-level failure states', () => {
  it('renders the OPT-IN gate setup card (not the dashboard) on a 403', async () => {
    mockUseOpsSummary.mockReturnValue(
      summaryQuery(undefined, new ApiError('Invalid admin token.', 403)),
    );
    await renderOps();

    expect(await screen.findByText(/Ops dashboard is locked/)).toBeInTheDocument();
    expect(screen.getByText(/ADMIN_TOKEN configured/)).toBeInTheDocument();
    expect(screen.getByText(/⚙️ RPC/)).toBeInTheDocument();
    expect(screen.queryByText('1.2.3')).not.toBeInTheDocument();
  });

  it('renders the backend-offline self-help card and retries the connection', async () => {
    mockUseOpsSummary.mockReturnValue(
      summaryQuery(undefined, new ApiError('Backend not connected — indexed data unavailable', 0)),
    );
    await renderOps();

    expect(await screen.findByText(/Backend offline/)).toBeInTheDocument();
    mockReconnect.mockResolvedValue({ baseUrl: 'http://127.0.0.1:8201' });
    fireEvent.click(screen.getByRole('button', { name: 'Retry connection' }));
    await waitFor(() => expect(refetch).toHaveBeenCalledTimes(1));
  });

  it('surfaces a 429 with its wait', async () => {
    mockUseOpsSummary.mockReturnValue(
      summaryQuery(
        undefined,
        new ApiError('Rate limit exceeded for ops-summary; retry after 3s.', 429),
      ),
    );
    await renderOps();

    expect(await screen.findByText(/Retry in 3s/)).toBeInTheDocument();
  });

  it('renders any other failure verbatim (the message is the fact)', async () => {
    mockUseOpsSummary.mockReturnValue(
      summaryQuery(undefined, new ApiError('Something failed upstream', 500)),
    );
    await renderOps();

    expect(await screen.findByText('Something failed upstream')).toBeInTheDocument();
  });

  it('renders the loading state before the first summary lands', async () => {
    mockUseOpsSummary.mockReturnValue(summaryQuery(undefined));
    await renderOps();

    expect(screen.getByText(/Loading the ops summary/)).toBeInTheDocument();
  });
});

describe('pure display helpers', () => {
  it('formatStatusCounts orders known statuses and appends unknown ones', () => {
    expect(formatStatusCounts({ completed: 2, error: 1 })).toBe('2 completed, 1 error');
    expect(formatStatusCounts({ indexing: 1, paused: 0, pending: 2 })).toBe(
      '1 indexing, 2 pending',
    );
    expect(formatStatusCounts({ weird: 3, error: 1 })).toBe('1 error, 3 weird');
    expect(formatStatusCounts({})).toBe('none');
  });

  it('formatChainLabel pairs the name with the id, or falls back to the stem', () => {
    expect(formatChainLabel('ethereum', 1)).toBe('ethereum (1)');
    expect(formatChainLabel('backups-2026', null)).toBe('backups-2026');
  });

  it('adminGateFromError classifies the two 403 faces and nothing else', () => {
    expect(
      adminGateFromError(
        new ApiError(
          'Admin operations are disabled. Set ADMIN_TOKEN on the server to enable them.',
          403,
        ),
      ),
    ).toBe('unconfigured');
    expect(adminGateFromError(new ApiError('Invalid admin token.', 403))).toBe('unauthorized');
    expect(adminGateFromError(new ApiError('Invalid admin token.', 401))).toBeNull();
    expect(adminGateFromError(new Error('Invalid admin token.'))).toBeNull();
  });
});

describe('manual refresh', () => {
  it('refetches the summary from the header card Refresh button', async () => {
    await renderOps();

    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(refetch).toHaveBeenCalledTimes(1));
  });
});
