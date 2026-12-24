import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, View, createRoutes, useSearchParams } from '@native-router/react';

import Contract from '@/views/Contract';
import { post } from '@/util/http';
import { ApiError } from '@/util/apiError';
import { createRpcClient } from '@/util/realTimeData';
import {
  EIP1822_PROXIABLE_SLOT,
  EIP1967_BEACON_SLOT,
  EIP1967_IMPLEMENTATION_SLOT,
} from '@/util/proxyDetection';
import type { PublicClient } from 'viem';
import { useContractCreation, useContractSource, useStorageLayout } from '@/services/contracts';

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

vi.mock('@/services/contracts', () => ({
  useContractSource: vi.fn(),
  useContractCreation: vi.fn(),
  useStorageLayout: vi.fn(),
}));

vi.mock('@/util/realTimeData', () => ({
  createRpcClient: vi.fn(),
}));

vi.mock('@/components/TopNavigation', async () => {
  const React = await import('react');
  return {
    default: (props: { currentChainId: number; onChainChange: (id: number) => void }) =>
      React.createElement('div', {
        'data-testid': 'top-navigation',
        'data-chain-id': props.currentChainId,
        'onClick': () => props.onChainChange(137),
      }),
  };
});

vi.mock('@/components/SourceCodeViewer', async () => {
  const React = await import('react');
  return {
    SourceCodeViewer: (props: { sourceCode: string }) =>
      React.createElement('pre', { 'data-testid': 'source-viewer' }, props.sourceCode),
  };
});

vi.mock('@/components/RpcConfig', async () => {
  const React = await import('react');
  return { default: () => React.createElement('div') };
});

vi.mock('@/components/events/IndexingRangeManager', async () => {
  const React = await import('react');
  return {
    default: () => React.createElement('div', { 'data-testid': 'indexing-range-manager' }),
  };
});

vi.mock('@/components/events/EventStatistics', async () => {
  const React = await import('react');
  return {
    default: () => React.createElement('div', { 'data-testid': 'event-statistics' }),
  };
});

vi.mock('@/components/events/EventTable', async () => {
  const React = await import('react');
  return {
    default: (props: { abiEvents?: Array<{ name?: string }> }) =>
      React.createElement(
        'div',
        { 'data-testid': 'event-table' },
        (props.abiEvents ?? []).map(event => event.name).join(','),
      ),
  };
});

vi.mock('@/views/Contract/ContractInteract', async () => {
  const React = await import('react');
  return {
    ContractInteract: (props: { abiOverride?: string }) =>
      React.createElement('div', {
        'data-testid': 'contract-interact',
        'data-abi-override': props.abiOverride ?? '',
      }),
  };
});

vi.mock('@/util/http', async importOriginal => {
  const actual = await importOriginal<typeof import('@/util/http')>();
  return {
    ...actual,
    get: vi.fn(async () => ({ ides: [] })),
    post: vi.fn(async () => ({})),
  };
});

const mockReconnect = vi.fn(async (): Promise<{ url: string } | null> => null);
vi.mock('@/hooks/ServiceDiscoveryContext', () => ({
  useServiceDiscovery: () => ({ reconnect: mockReconnect }),
}));

const ADDRESS = '0xabc0000000000000000000000000000000000001';

const verifiedSourceResponse = {
  contractSource: {
    chainId: 1,
    address: ADDRESS,
    name: 'TestToken',
    sourceCode: 'pragma solidity ^0.8.0;',
    abi: JSON.stringify([
      { type: 'function', name: 'name', inputs: [], outputs: [], stateMutability: 'view' },
      { type: 'event', name: 'Transfer', inputs: [] },
    ]),
    verificationStatus: 'verified',
    verificationSource: 'sourcify',
    lastChecked: '2026-01-01T00:00:00Z',
  },
};

const unverifiedSourceResponse = {
  contractSource: {
    chainId: 1,
    address: ADDRESS,
    sourceCode: '',
    abi: '',
    verificationStatus: 'unverified',
    verificationSource: 'none',
    lastChecked: '2026-01-01T00:00:00Z',
  },
};

const noEventsSourceResponse = {
  contractSource: {
    ...verifiedSourceResponse.contractSource,
    abi: JSON.stringify([
      { type: 'function', name: 'name', inputs: [], outputs: [], stateMutability: 'view' },
    ]),
  },
};

const CUSTOM_ABI = JSON.stringify([
  {
    type: 'event',
    name: 'Transfer',
    inputs: [
      { name: 'from', type: 'address', indexed: true },
      { name: 'to', type: 'address', indexed: true },
      { name: 'value', type: 'uint256', indexed: false },
    ],
  },
  {
    type: 'function',
    name: 'name',
    inputs: [],
    outputs: [{ name: '', type: 'string' }],
    stateMutability: 'view',
  },
  { type: 'constructor', inputs: [] },
]);

const CUSTOM_ABI_STORAGE_KEY = `custom-abi:1:${ADDRESS}`;

const mockHookResult = (data: unknown) =>
  ({ data, loading: false, error: undefined, refetch: vi.fn() }) as unknown as never;

const mockHookError = (error: unknown) => {
  const refetch = vi.fn();
  return { result: { data: undefined, loading: false, error, refetch } as never, refetch };
};

function SearchProbe() {
  const [searchParams] = useSearchParams();
  return <div data-testid="search-probe">{searchParams.toString()}</div>;
}

function renderAt(path: string) {
  const routes = createRoutes([
    { path: '/chain/:chainId/contract/:address', component: () => Contract },
    { path: '/chain/:chainId/contract/:address/events', component: () => Contract },
  ]);
  return render(
    <MemoryRouter routes={routes} initialEntries={[path]}>
      <SearchProbe />
      <View />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  vi.mocked(post).mockReset();
  vi.mocked(post).mockResolvedValue({});
  mockReconnect.mockReset();
  mockReconnect.mockResolvedValue(null);
  vi.mocked(useContractSource).mockReturnValue(mockHookResult(verifiedSourceResponse));
  vi.mocked(useContractCreation).mockReturnValue(mockHookResult({ found: false }));
  vi.mocked(useStorageLayout).mockReturnValue(mockHookResult(undefined));
});

describe('Contract view', () => {
  it('renders the header, contract info card and tab bar on the source tab', async () => {
    renderAt(`/chain/1/contract/${ADDRESS}`);

    expect(
      await screen.findByRole('heading', { name: 'Contract Source Code' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Ethereum/)).toBeInTheDocument();
    expect(screen.getByText(ADDRESS)).toBeInTheDocument();
    expect(screen.getByText('TestToken')).toBeInTheDocument();
    expect(screen.getByText('verified')).toBeInTheDocument();
    expect(screen.getByTestId('source-viewer')).toBeInTheDocument();
    for (const label of ['Source Code', 'ABI', 'Events (1)', 'Storage', 'Interact']) {
      expect(screen.getByRole('button', { name: label })).toBeInTheDocument();
    }
  });

  it('renders the unsupported-chain recovery state instead of a dead end', async () => {
    renderAt('/chain/1234567/contract/0xdead');

    expect(
      await screen.findByText(/Chain not supported: this explorer has no configuration/),
    ).toBeInTheDocument();
    expect(screen.getByText(/chain ID 1234567/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to Mainnet' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Open a supported chain' })).toBeInTheDocument();
    expect(screen.queryByText('Contract Source Code')).not.toBeInTheDocument();
  });

  it('defaults to the events tab on the /events subpath', async () => {
    renderAt(`/chain/1/contract/${ADDRESS}/events`);

    expect(await screen.findByTestId('event-table')).toBeInTheDocument();
    expect(screen.getByTestId('event-statistics')).toBeInTheDocument();
    expect(screen.getByTestId('indexing-range-manager')).toBeInTheDocument();
    expect(screen.queryByTestId('source-viewer')).not.toBeInTheDocument();
  });

  it('writes ?tab= on tab clicks and switches panels', async () => {
    const user = userEvent.setup();
    renderAt(`/chain/1/contract/${ADDRESS}`);

    await user.click(await screen.findByRole('button', { name: 'ABI' }));

    expect(await screen.findByRole('heading', { name: 'Contract ABI' })).toBeInTheDocument();
    expect(screen.getByTestId('search-probe')).toHaveTextContent('tab=abi');
    expect(screen.getByRole('checkbox', { name: 'name()' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'event Transfer()' })).toBeInTheDocument();
    expect(screen.queryByText(/pragma solidity/)).not.toBeInTheDocument();
  });

  it('navigates to the same contract on another chain from the top navigation', async () => {
    const user = userEvent.setup();
    renderAt(`/chain/1/contract/${ADDRESS}`);

    await user.click(await screen.findByTestId('top-navigation'));

    expect(screen.getAllByText(/Polygon/).length).toBeGreaterThan(0);
    expect(screen.getByTestId('top-navigation')).toHaveAttribute('data-chain-id', '137');
  });
});

describe('Contract view custom ABI unlock', () => {
  it('offers the Use custom ABI affordance when the server has no ABI', async () => {
    vi.mocked(useContractSource).mockReturnValue(mockHookResult(unverifiedSourceResponse));
    renderAt(`/chain/1/contract/${ADDRESS}`);

    expect(await screen.findByRole('heading', { name: 'Use custom ABI' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Events' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
  });

  it('rejects a malformed pasted ABI inline without applying it', async () => {
    vi.mocked(useContractSource).mockReturnValue(mockHookResult(unverifiedSourceResponse));
    renderAt(`/chain/1/contract/${ADDRESS}`);

    fireEvent.change(await screen.findByLabelText('Custom ABI JSON'), {
      target: { value: '{"type":"function"}' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'ABI must be a JSON array of entries with a string "type" field',
    );
    expect(screen.getByRole('button', { name: 'Events' })).toBeInTheDocument();
    expect(sessionStorage.getItem(CUSTOM_ABI_STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem(CUSTOM_ABI_STORAGE_KEY)).toBeNull();
  });

  it('unlocks Events and hands the raw ABI to Interact after Apply', async () => {
    const user = userEvent.setup();
    vi.mocked(useContractSource).mockReturnValue(mockHookResult(unverifiedSourceResponse));
    renderAt(`/chain/1/contract/${ADDRESS}`);

    fireEvent.change(await screen.findByLabelText('Custom ABI JSON'), {
      target: { value: CUSTOM_ABI },
    });
    await user.click(screen.getByRole('button', { name: 'Apply' }));

    expect(await screen.findByText('Custom ABI')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Events (1)' })).toBeInTheDocument();
    expect(localStorage.getItem(CUSTOM_ABI_STORAGE_KEY)).toBe(CUSTOM_ABI);
    expect(sessionStorage.getItem(CUSTOM_ABI_STORAGE_KEY)).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Events (1)' }));
    expect(await screen.findByTestId('event-table')).toHaveTextContent('Transfer');

    await user.click(screen.getByRole('button', { name: 'Interact' }));
    expect(await screen.findByTestId('contract-interact')).toHaveAttribute(
      'data-abi-override',
      CUSTOM_ABI,
    );
  });

  it('restores a persisted ABI on load and Clear removes it', async () => {
    const user = userEvent.setup();
    localStorage.setItem(CUSTOM_ABI_STORAGE_KEY, CUSTOM_ABI);
    vi.mocked(useContractSource).mockReturnValue(mockHookResult(unverifiedSourceResponse));
    renderAt(`/chain/1/contract/${ADDRESS}`);

    expect(await screen.findByRole('button', { name: 'Events (1)' })).toBeInTheDocument();
    expect(screen.getByLabelText('Custom ABI JSON')).toHaveValue(CUSTOM_ABI);
    expect(screen.queryByText(/no longer used/)).not.toBeInTheDocument();

    await user.click(await screen.findByRole('button', { name: 'Clear custom ABI' }));

    expect(screen.getByRole('button', { name: 'Events' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Events (1)' })).not.toBeInTheDocument();
    expect(screen.queryByText('Custom ABI')).not.toBeInTheDocument();
    expect(localStorage.getItem(CUSTOM_ABI_STORAGE_KEY)).toBeNull();
    expect(sessionStorage.getItem(CUSTOM_ABI_STORAGE_KEY)).toBeNull();
    expect(screen.getByLabelText('Custom ABI JSON')).toHaveValue('');
  });

  it('adopts a legacy sessionStorage entry into localStorage on load', async () => {
    sessionStorage.setItem(CUSTOM_ABI_STORAGE_KEY, CUSTOM_ABI);
    vi.mocked(useContractSource).mockReturnValue(mockHookResult(unverifiedSourceResponse));
    renderAt(`/chain/1/contract/${ADDRESS}`);

    expect(await screen.findByRole('button', { name: 'Events (1)' })).toBeInTheDocument();
    expect(localStorage.getItem(CUSTOM_ABI_STORAGE_KEY)).toBe(CUSTOM_ABI);
    expect(sessionStorage.getItem(CUSTOM_ABI_STORAGE_KEY)).toBeNull();
  });
});

describe('Contract view custom ABI shadowed by a server ABI', () => {
  it('warns when verification supersedes a stored paste; Keep hides it for the session', async () => {
    const user = userEvent.setup();
    localStorage.setItem(CUSTOM_ABI_STORAGE_KEY, CUSTOM_ABI);
    renderAt(`/chain/1/contract/${ADDRESS}`);

    const banner = await screen.findByRole('status');
    expect(banner).toHaveTextContent(
      'This contract is now verified server-side — your pasted custom ABI is no longer used.',
    );

    expect(screen.getByTitle(/not used while a verified source is available/)).toHaveTextContent(
      'Custom ABI',
    );

    expect(screen.getByRole('button', { name: 'Events (1)' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Use custom ABI' })).not.toBeInTheDocument();

    await user.click(within(banner).getByRole('button', { name: 'Keep' }));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Events (1)' }));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(localStorage.getItem(CUSTOM_ABI_STORAGE_KEY)).toBe(CUSTOM_ABI);
    expect(screen.getByTitle(/not used while a verified source is available/)).toBeInTheDocument();
  });

  it('Clear from the banner removes the stored paste and the banner', async () => {
    const user = userEvent.setup();
    localStorage.setItem(CUSTOM_ABI_STORAGE_KEY, CUSTOM_ABI);
    renderAt(`/chain/1/contract/${ADDRESS}`);

    const banner = await screen.findByRole('status');
    await user.click(within(banner).getByRole('button', { name: 'Clear custom ABI' }));

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(localStorage.getItem(CUSTOM_ABI_STORAGE_KEY)).toBeNull();
    expect(sessionStorage.getItem(CUSTOM_ABI_STORAGE_KEY)).toBeNull();
    expect(screen.queryByText('Custom ABI')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Events (1)' })).toBeInTheDocument();
  });

  it('shows no banner when only the server ABI exists', async () => {
    renderAt(`/chain/1/contract/${ADDRESS}`);

    expect(
      await screen.findByRole('heading', { name: 'Contract Source Code' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByText(/no longer used/)).not.toBeInTheDocument();
  });
});

describe('Contract view locked tabs and force refresh', () => {
  it('points the locked ABI and Interact tabs at the custom ABI panel', async () => {
    const user = userEvent.setup();
    vi.mocked(useContractSource).mockReturnValue(mockHookResult(unverifiedSourceResponse));
    renderAt(`/chain/1/contract/${ADDRESS}`);

    await user.click(await screen.findByRole('button', { name: 'ABI' }));
    expect(
      await screen.findByRole('heading', { name: 'Paste an ABI to unlock this tab' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open custom ABI panel' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Open custom ABI panel' }));
    expect(screen.getByLabelText('Custom ABI JSON')).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'Interact' }));
    expect(await screen.findByTestId('contract-interact')).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Paste an ABI to unlock this tab' }),
    ).not.toBeInTheDocument();
  });

  it('shows a success notice after a force refresh clears the cache', async () => {
    const user = userEvent.setup();
    renderAt(`/chain/1/contract/${ADDRESS}`);

    await user.click(await screen.findByRole('button', { name: '↻ Force Refresh' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Cache cleared — reloading source');
  });

  it('explains the admin-token requirement when the clear-cache call answers 403', async () => {
    const user = userEvent.setup();
    vi.mocked(post).mockRejectedValueOnce(new ApiError('admin token required', 403));
    renderAt(`/chain/1/contract/${ADDRESS}`);

    await user.click(await screen.findByRole('button', { name: '↻ Force Refresh' }));

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Requires admin token — set it via ⚙️ RPC → Admin token. The server must have ADMIN_TOKEN configured.',
    );
  });

  it('shows a plain failure notice for non-403 clear-cache errors', async () => {
    const user = userEvent.setup();
    vi.mocked(post).mockRejectedValueOnce(new ApiError('boom', 500));
    renderAt(`/chain/1/contract/${ADDRESS}`);

    await user.click(await screen.findByRole('button', { name: '↻ Force Refresh' }));

    expect(await screen.findByRole('status')).toHaveTextContent(/Failed to clear cache/);
  });
});

describe('Contract view Events tab visibility', () => {
  it('keeps the Events tab and surfaces the unlock hint when a verified ABI has no events', async () => {
    const user = userEvent.setup();
    vi.mocked(useContractSource).mockReturnValue(mockHookResult(noEventsSourceResponse));
    renderAt(`/chain/1/contract/${ADDRESS}`);

    const eventsTab = await screen.findByRole('button', { name: 'Events' });
    expect(screen.queryByRole('button', { name: 'Events (1)' })).not.toBeInTheDocument();

    await user.click(eventsTab);

    expect(
      await screen.findByRole('heading', { name: 'Paste an ABI with event definitions' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/current ABI has no event definitions/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open custom ABI panel' })).not.toBeInTheDocument();
    expect(screen.getByTestId('indexing-range-manager')).toBeInTheDocument();
    expect(screen.getByTestId('event-statistics')).toBeInTheDocument();
    expect(screen.getByTestId('event-table')).toBeInTheDocument();
  });

  it('offers the focus jump from the events hint when no ABI exists at all', async () => {
    const user = userEvent.setup();
    vi.mocked(useContractSource).mockReturnValue(mockHookResult(unverifiedSourceResponse));
    renderAt(`/chain/1/contract/${ADDRESS}`);

    await user.click(await screen.findByRole('button', { name: 'Events' }));

    expect(
      await screen.findByRole('heading', { name: 'Paste an ABI with event definitions' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/paste an ABI with event definitions to decode and filter events/),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Open custom ABI panel' }));
    expect(screen.getByLabelText('Custom ABI JSON')).toHaveFocus();
  });
});

describe('Contract view proxy implementation rendering', () => {
  const FACET_0 = '0xfac0000000000000000000000000000000000001';
  const FACET_1 = '0xfac1111111111111111111111111111111111111';
  const IMPL = '0x1110000000000000000000000000000000001111';

  const implementationContract = (address: string, name: string) => ({
    chainId: 1,
    address,
    name,
    sourceCode: 'pragma solidity ^0.8.20;',
    abi: '[]',
    verificationStatus: 'verified',
    verificationSource: 'sourcify',
    lastChecked: '2026-01-01T00:00:00Z',
  });

  const diamondSourceResponse = {
    contractSource: {
      ...verifiedSourceResponse.contractSource,
      isProxy: true,
      proxyType: 'diamond' as const,
      implementationAddress: FACET_0,
      implementationAddresses: [FACET_0, FACET_1],
      implementationContract: implementationContract(FACET_0, 'DiamondCutFacet'),
    },
  };

  const singleProxySourceResponse = {
    contractSource: {
      ...verifiedSourceResponse.contractSource,
      isProxy: true,
      proxyType: 'transparent' as const,
      implementationAddress: IMPL,
      implementationContract: implementationContract(IMPL, 'ImplementationV1'),
    },
  };

  it('lists every diamond facet and warns which tabs show facet[0] only', async () => {
    vi.mocked(useContractSource).mockReturnValue(mockHookResult(diamondSourceResponse));
    renderAt(`/chain/1/contract/${ADDRESS}`);

    expect(
      await screen.findByText(
        'Diamond proxy — 2 facets. Source, ABI, Events and Storage below show facet[0] only; Interact merges every facet\'s ABI.',
      ),
    ).toBeInTheDocument();

    expect(screen.getByText(`DiamondCutFacet (${FACET_0})`)).toBeInTheDocument();
    const facet1 = screen.getByRole('link', { name: new RegExp(FACET_1) });
    expect(facet1).toHaveAttribute('href', `/chain/1/contract/${FACET_1}`);

    expect(
      screen.queryByText('Implementation', { selector: 'span' }),
    ).not.toBeInTheDocument();
  });

  it('keeps the single Implementation row and no banner for ordinary proxies', async () => {
    vi.mocked(useContractSource).mockReturnValue(mockHookResult(singleProxySourceResponse));
    renderAt(`/chain/1/contract/${ADDRESS}`);

    expect(
      await screen.findByText('Implementation', { selector: 'span' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: new RegExp(IMPL) })).toHaveAttribute(
      'href',
      `/chain/1/contract/${IMPL}`,
    );
    expect(screen.queryByText(/Diamond proxy/)).not.toBeInTheDocument();
    expect(screen.queryByText('Facets')).not.toBeInTheDocument();
  });

  it('names the EIP-7702 delegation without appending "Proxy" to the badge', async () => {
    vi.mocked(useContractSource).mockReturnValue(
      mockHookResult({
        contractSource: {
          ...verifiedSourceResponse.contractSource,
          isProxy: true,
          proxyType: 'eip7702' as const,
          implementationAddress: IMPL,
        },
      }),
    );
    renderAt(`/chain/1/contract/${ADDRESS}`);

    expect(await screen.findByText('EIP-7702 Delegation')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: IMPL })).toHaveAttribute(
      'href',
      `/chain/1/contract/${IMPL}`,
    );
  });

  it('warns about conflicting implementations instead of naming one Implementation', async () => {
    const OTHER = '0x2220000000000000000000000000000000002222';
    vi.mocked(useContractSource).mockReturnValue(
      mockHookResult({
        contractSource: {
          ...singleProxySourceResponse.contractSource,
          conflictingImplementations: [
            {
              kind: 'eip1967',
              via: 'storage-slot',
              implementation: IMPL,
              slot: EIP1967_IMPLEMENTATION_SLOT,
            },
            {
              kind: 'eip1822',
              via: 'storage-slot',
              implementation: OTHER,
              slot: EIP1822_PROXIABLE_SLOT,
            },
          ],
        },
      }),
    );
    renderAt(`/chain/1/contract/${ADDRESS}`);

    const warning = await screen.findByTestId('contract-proxy-conflict-warning');
    expect(warning).toHaveAttribute('role', 'alert');
    expect(warning).toHaveTextContent(
      'Conflicting implementations — on-chain proxy signals disagree about this contract\'s implementation. Do not trust a single source; the proxy may be malformed or spoofed.',
    );

    const candidates = screen.getAllByTestId('proxy-conflict-candidate');
    expect(candidates).toHaveLength(2);
    expect(candidates[0]).toHaveTextContent('EIP-1967 Proxy');
    expect(within(candidates[0]).getByRole('link', { name: IMPL })).toHaveAttribute(
      'href',
      `/chain/1/contract/${IMPL}`,
    );
    expect(candidates[0]).toHaveTextContent(`(${EIP1967_IMPLEMENTATION_SLOT})`);
    expect(candidates[1]).toHaveTextContent('EIP-1822 Proxy');
    expect(within(candidates[1]).getByRole('link', { name: OTHER })).toHaveAttribute(
      'href',
      `/chain/1/contract/${OTHER}`,
    );
    expect(candidates[1]).toHaveTextContent(`(${EIP1822_PROXIABLE_SLOT})`);

    expect(screen.getByText('EIP-1967 Transparent Proxy')).toBeInTheDocument();
    expect(screen.queryByText('Implementation', { selector: 'span' })).not.toBeInTheDocument();
    expect(screen.queryByText('Facets', { selector: 'span' })).not.toBeInTheDocument();
  });

  it('skips the diamond facet list while implementations conflict', async () => {
    vi.mocked(useContractSource).mockReturnValue(
      mockHookResult({
        contractSource: {
          ...diamondSourceResponse.contractSource,
          conflictingImplementations: [
            { kind: 'eip1967', via: 'storage-slot', implementation: IMPL },
            { kind: 'diamond', via: 'loupe', implementation: FACET_0 },
          ],
        },
      }),
    );
    renderAt(`/chain/1/contract/${ADDRESS}`);

    expect(await screen.findByTestId('contract-proxy-conflict-warning')).toBeInTheDocument();
    expect(screen.getAllByTestId('proxy-conflict-candidate')).toHaveLength(2);
    expect(
      screen.getByText('Proxy Type', { selector: 'span' }).parentElement,
    ).toHaveTextContent('Diamond (EIP-2535) Proxy');
    expect(screen.queryByText('Facets', { selector: 'span' })).not.toBeInTheDocument();
    expect(screen.queryByText(`DiamondCutFacet (${FACET_0})`)).not.toBeInTheDocument();
  });
});

describe('Contract view unverified guidance', () => {
  it('deep-links unverified contracts to Sourcify with chain and address prefilled', async () => {
    vi.mocked(useContractSource).mockReturnValue(mockHookResult(unverifiedSourceResponse));
    renderAt(`/chain/1/contract/${ADDRESS}`);

    const link = await screen.findByRole('link', { name: /Verify at Sourcify ↗/ });
    expect(link).toHaveAttribute(
      'href',
      `https://verify.sourcify.dev/widget?chainId=1&address=${ADDRESS}`,
    );
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByText(/Force Refresh above pulls it in immediately/)).toBeInTheDocument();
  });

  it('offers no Sourcify guidance once the contract is verified', async () => {
    renderAt(`/chain/1/contract/${ADDRESS}`);

    await screen.findByText('TestToken');
    expect(screen.queryByRole('link', { name: /Verify at Sourcify ↗/ })).not.toBeInTheDocument();
  });
});

describe('Contract view backend-offline attribution', () => {
  it('attributes status-0 failures to the missing backend with a self-help path', async () => {
    vi.mocked(useContractSource).mockReturnValue(
      mockHookError(new ApiError('Backend not connected — indexed data unavailable', 0)).result,
    );
    renderAt(`/chain/1/contract/${ADDRESS}`);

    expect(
      await screen.findByText(/Backend offline — indexed data unavailable/),
    ).toBeInTheDocument();
    expect(screen.getByText(/npx my-block-explorer --port 8201/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Retry connection/ })).toBeInTheDocument();
    expect(screen.queryByText(/Error:/)).not.toBeInTheDocument();
  });

  it('keeps ordinary API errors on the plain error rendering', async () => {
    vi.mocked(useContractSource).mockReturnValue(mockHookError(new ApiError('boom', 500)).result);
    renderAt(`/chain/1/contract/${ADDRESS}`);

    expect(await screen.findByText(/Error:/)).toBeInTheDocument();
    expect(screen.getByText(/boom/)).toBeInTheDocument();
    expect(screen.queryByText(/Backend offline/)).not.toBeInTheDocument();
  });

  it('retries the connection and refetches the source once a backend answers', async () => {
    const { result, refetch } = mockHookError(
      new ApiError('Backend not connected — indexed data unavailable', 0),
    );
    vi.mocked(useContractSource).mockReturnValue(result);
    mockReconnect.mockResolvedValueOnce({ url: 'http://localhost:8201' });
    const user = userEvent.setup();
    renderAt(`/chain/1/contract/${ADDRESS}`);

    await user.click(await screen.findByRole('button', { name: /Retry connection/ }));

    await waitFor(() => expect(refetch).toHaveBeenCalled());
    expect(mockReconnect).toHaveBeenCalledTimes(1);
  });

  it('does not refetch when the reconnect still finds no backend', async () => {
    const { result, refetch } = mockHookError(
      new ApiError('Backend not connected — indexed data unavailable', 0),
    );
    vi.mocked(useContractSource).mockReturnValue(result);
    mockReconnect.mockResolvedValueOnce(null);
    const user = userEvent.setup();
    renderAt(`/chain/1/contract/${ADDRESS}`);

    await user.click(await screen.findByRole('button', { name: /Retry connection/ }));

    await waitFor(() => expect(mockReconnect).toHaveBeenCalledTimes(1));
    expect(refetch).not.toHaveBeenCalled();
  });
});

describe('Contract view not-a-contract 404 (P1-2 / C-1)', () => {
  it('renders the dedicated state with the View-as-address link instead of the generic error card', async () => {
    vi.mocked(useContractSource).mockReturnValue(
      mockHookError(
        new ApiError(`${ADDRESS} is not a contract on this chain`, 404, 'not_a_contract'),
      ).result,
    );
    renderAt(`/chain/1/contract/${ADDRESS}`);

    expect(
      await screen.findByRole('heading', { name: 'This address is not a contract on this chain' }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Error:/)).not.toBeInTheDocument();

    const link = screen.getByRole('link', { name: /View as address/ });
    expect(link).toHaveAttribute('href', `/chain/1/address/${ADDRESS}`);
    expect(screen.getByText(/externally owned account \(EOA\)/)).toBeInTheDocument();
    expect(screen.getByText(/no on-chain code/)).toBeInTheDocument();

    expect(screen.queryByRole('button', { name: 'ABI' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Interact' })).not.toBeInTheDocument();
  });

  it('keeps a plain 404 (no not_a_contract code) on the generic error rendering', async () => {
    vi.mocked(useContractSource).mockReturnValue(
      mockHookError(new ApiError('not found', 404)).result,
    );
    renderAt(`/chain/1/contract/${ADDRESS}`);

    expect(await screen.findByText(/Error:/)).toBeInTheDocument();
    expect(
      screen.queryByText('This address is not a contract on this chain'),
    ).not.toBeInTheDocument();
  });
});

describe('Contract view proxy with unverified implementation (B2)', () => {
  const IMPL = '0x1110000000000000000000000000000000001111';

  const proxyVerifiedImplUnverified = {
    contractSource: {
      ...verifiedSourceResponse.contractSource,
      name: 'TransparentProxy',
      isProxy: true,
      proxyType: 'transparent' as const,
      implementationAddress: IMPL,
      implementationContract: {
        chainId: 1,
        address: IMPL,
        sourceCode: '',
        abi: '[]',
        verificationStatus: 'unverified',
        verificationSource: 'none',
        lastChecked: '2026-01-01T00:00:00Z',
      },
    },
  };

  it('lands on the Events tab, not the locked Interact view', async () => {
    vi.mocked(useContractSource).mockReturnValue(mockHookResult(proxyVerifiedImplUnverified));
    renderAt(`/chain/1/contract/${ADDRESS}`);

    expect(await screen.findByTestId('event-table')).toBeInTheDocument();
    expect(await screen.findByTestId('search-probe')).toHaveTextContent('tab=events');
    expect(screen.queryByTestId('contract-interact')).not.toBeInTheDocument();

    expect(screen.getAllByText(/Implementation not verified/).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Switch to Proxy view' })).toBeInTheDocument();
    expect(screen.queryByText(/No ABI is available for this contract/)).not.toBeInTheDocument();
  });

  it('distinguishes the implementation tier on the locked ABI tab and switches to the Proxy view', async () => {
    const user = userEvent.setup();
    vi.mocked(useContractSource).mockReturnValue(mockHookResult(proxyVerifiedImplUnverified));
    renderAt(`/chain/1/contract/${ADDRESS}?tab=abi`);

    expect(
      await screen.findByText(
        'Implementation not verified — paste its ABI, or switch to the Proxy view to use the proxy\'s own ABI.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/No ABI is available for this contract/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Switch to Proxy view' }));
    expect(await screen.findByRole('heading', { name: 'Proxy Contract ABI' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'event Transfer()' })).toBeInTheDocument();
    expect(screen.queryByText(/Implementation not verified/)).not.toBeInTheDocument();
  });

  it('renders Interact on the unverified implementation tier so the browser can guess its ABI', async () => {
    vi.mocked(useContractSource).mockReturnValue(mockHookResult(proxyVerifiedImplUnverified));
    renderAt(`/chain/1/contract/${ADDRESS}?tab=interact`);

    const interact = await screen.findByTestId('contract-interact');
    expect(interact).toHaveAttribute('data-abi-override', '');
  });

  it('keeps the blanket no-ABI copy for a contract with no ABI anywhere', async () => {
    vi.mocked(useContractSource).mockReturnValue(mockHookResult(unverifiedSourceResponse));
    renderAt(`/chain/1/contract/${ADDRESS}?tab=abi`);

    expect(
      await screen.findByText(
        'No ABI is available for this contract. Use the custom ABI panel below the tab bar to paste one.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Switch to Proxy view' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Implementation not verified/)).not.toBeInTheDocument();
  });
});

describe('Contract view custom ABI on the ABI tab (B3)', () => {
  it('renders the pasted ABI with its provenance annotation instead of the server []', async () => {
    const user = userEvent.setup();
    localStorage.setItem(CUSTOM_ABI_STORAGE_KEY, CUSTOM_ABI);
    vi.mocked(useContractSource).mockReturnValue(
      mockHookResult({
        contractSource: { ...unverifiedSourceResponse.contractSource, abi: '[]' },
      }),
    );
    renderAt(`/chain/1/contract/${ADDRESS}`);

    await user.click(await screen.findByRole('button', { name: 'ABI' }));

    expect(await screen.findByText('Custom ABI (this browser)')).toBeInTheDocument();
    expect(
      screen.getByRole('checkbox', { name: 'event Transfer(address, address, uint256)' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'name() returns (string)' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Raw JSON' }));
    const viewer = screen.getByTestId('source-viewer');
    expect(viewer).toHaveTextContent('"type":"event"');
    expect(viewer).toHaveTextContent('"name":"Transfer"');
    expect(viewer.textContent).toBe(CUSTOM_ABI);
    expect(viewer.textContent).not.toBe('[]');
  });

  it('renders the server ABI without the annotation when no paste is in effect', async () => {
    const user = userEvent.setup();
    renderAt(`/chain/1/contract/${ADDRESS}`);

    await user.click(await screen.findByRole('button', { name: 'ABI' }));

    expect(screen.queryByText('Custom ABI (this browser)')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Raw JSON' }));
    expect(screen.getByTestId('source-viewer')).toHaveTextContent('"type": "event"');
  });
});

describe('Contract view creation gas honesty', () => {
  const creationResponse = (gasUsed: string) => ({
    found: true,
    creation: {
      txHash: '0xabc0000000000000000000000000000000000000000000000000000000000002',
      blockNumber: 42,
      creator: '0xabc0000000000000000000000000000000000003',
      timestamp: 1700000000,
      gasUsed,
      gasPrice: '1000000000',
    },
  });

  it('renders Unknown instead of a confident zero when creation gas was not recorded', async () => {
    vi.mocked(useContractCreation).mockReturnValue(mockHookResult(creationResponse('0')));
    renderAt(`/chain/1/contract/${ADDRESS}`);

    const gasValue = await screen.findByText('Unknown');
    expect(gasValue).toHaveAttribute('title', 'Creation gas not recorded by the indexer');
    expect(screen.queryByText(/0 gas/)).not.toBeInTheDocument();
  });

  it('formats a recorded creation gas normally', async () => {
    vi.mocked(useContractCreation).mockReturnValue(mockHookResult(creationResponse('21000')));
    renderAt(`/chain/1/contract/${ADDRESS}`);

    expect(await screen.findByText('21,000 gas')).toBeInTheDocument();
    expect(screen.queryByText('Unknown')).not.toBeInTheDocument();
  });
});

describe('Contract view verification source provenance', () => {
  it('names the Sourcify provenance with an explanatory tooltip', async () => {
    renderAt(`/chain/1/contract/${ADDRESS}`);

    const label = await screen.findByText('Sourcify — independent verification');
    expect(label).toHaveAttribute('title', expect.stringContaining('verify.sourcify.dev'));
    expect(screen.queryByText(/^sourcify$/)).not.toBeInTheDocument();
  });

  it('labels the Blockscan source cache as third-party', async () => {
    vi.mocked(useContractSource).mockReturnValue(
      mockHookResult({
        contractSource: {
          ...verifiedSourceResponse.contractSource,
          verificationSource: 'blockscan',
        },
      }),
    );
    renderAt(`/chain/1/contract/${ADDRESS}`);

    const label = await screen.findByText('Blockscan — third-party source cache');
    expect(label).toHaveAttribute('title', expect.stringContaining('vscode.blockscan.com'));
  });

  it('renders provenance values outside the friendly table as-is', async () => {
    vi.mocked(useContractSource).mockReturnValue(mockHookResult(unverifiedSourceResponse));
    renderAt(`/chain/1/contract/${ADDRESS}`);

    expect(await screen.findByText('none')).toBeInTheDocument();
  });
});

describe('Contract view on-chain proxy detection', () => {
  const IMPL = '0x1110000000000000000000000000000000001111';
  const BEACON = '0xbea000000000000000000000000000000000bea0';
  const BEACON_CHECKSUM = '0xBea000000000000000000000000000000000BeA0';

  const paddedSlotAddress = (address: string) =>
    `0x${'0'.repeat(24)}${address.slice(2).toLowerCase()}`;
  const ZERO_SLOT = `0x${'0'.repeat(64)}`;

  const PLAIN_RUNTIME = '0x608060405234801561001157600080fd5b50';

  type ReadContractRequest = { functionName: string };
  type ReadContractResult = string | readonly string[];
  type ReadContractBehavior =
    | ReadContractResult
    | ((request: ReadContractRequest) => ReadContractResult);

  const rpcClientMock = (behavior: {
    code?: string;
    storageBySlot?: Record<string, string>;
    readContractResult?: ReadContractBehavior;
  }) => {
    const client = {
      getCode: vi.fn(async () => behavior.code ?? '0x'),
      getStorageAt: vi.fn(
        async ({ slot }: { slot: string }) => behavior.storageBySlot?.[slot] ?? ZERO_SLOT,
      ),
      readContract: vi.fn(async (request: ReadContractRequest): Promise<ReadContractResult> => {
        const result = behavior.readContractResult;
        return typeof result === 'function' ? result(request) : result ?? '0x';
      }),
    } as unknown as PublicClient;
    vi.mocked(createRpcClient).mockResolvedValue(client);
    return client;
  };

  beforeEach(() => {
    vi.mocked(createRpcClient).mockReset();
  });

  it('probes unverified contracts and links the EIP-1967 slot implementation', async () => {
    vi.mocked(useContractSource).mockReturnValue(mockHookResult(unverifiedSourceResponse));
    const client = rpcClientMock({
      code: PLAIN_RUNTIME,
      storageBySlot: { [EIP1967_IMPLEMENTATION_SLOT]: paddedSlotAddress(IMPL) },
    });
    renderAt(`/chain/1/contract/${ADDRESS}`);

    expect(await screen.findByRole('heading', { name: 'Proxy Detection' })).toBeInTheDocument();
    expect(screen.getByText('EIP-1967 Proxy')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: IMPL });
    expect(link).toHaveAttribute('href', `/chain/1/contract/${IMPL}`);
    expect(screen.getByText(new RegExp(EIP1967_IMPLEMENTATION_SLOT.slice(2)))).toBeInTheDocument();
    expect(
      screen.getByText(
        /Detected on-chain via implementation storage slot — not verified source data/,
      ),
    ).toBeInTheDocument();
    expect(client.getStorageAt).toHaveBeenCalledTimes(4);
  });

  it('answers EIP-1167 clones from bytecode while still probing slots for conflicts', async () => {
    vi.mocked(useContractSource).mockReturnValue(mockHookResult(unverifiedSourceResponse));
    const cloneRuntime = `0x363d3d373d3d3d363d73${IMPL.slice(2)}5af43d82803e903d91602b57fd5bf3`;
    const client = rpcClientMock({ code: cloneRuntime });
    renderAt(`/chain/1/contract/${ADDRESS}`);

    expect(await screen.findByRole('heading', { name: 'Proxy Detection' })).toBeInTheDocument();
    expect(screen.getByText('Minimal (EIP-1167) Proxy')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: IMPL })).toHaveAttribute(
      'href',
      `/chain/1/contract/${IMPL}`,
    );
    expect(
      screen.getByText(/Detected on-chain via runtime bytecode pattern — not verified source data/),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('proxy-inferred-badge')).not.toBeInTheDocument();
    expect(client.getStorageAt).toHaveBeenCalledTimes(4);
    expect(client.readContract).toHaveBeenCalledTimes(1);
  });

  it('static-calls the beacon for the real implementation', async () => {
    vi.mocked(useContractSource).mockReturnValue(mockHookResult(unverifiedSourceResponse));
    const client = rpcClientMock({
      code: PLAIN_RUNTIME,
      storageBySlot: { [EIP1967_BEACON_SLOT]: paddedSlotAddress(BEACON) },
      readContractResult: IMPL,
    });
    renderAt(`/chain/1/contract/${ADDRESS}`);

    expect(await screen.findByText('Beacon (EIP-1967) Proxy')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: IMPL })).toHaveAttribute(
      'href',
      `/chain/1/contract/${IMPL}`,
    );
    expect(client.readContract).toHaveBeenCalledWith(
      expect.objectContaining({ address: BEACON_CHECKSUM, functionName: 'implementation' }),
    );
  });

  it('renders no card when every probe honestly answers nothing', async () => {
    vi.mocked(useContractSource).mockReturnValue(mockHookResult(unverifiedSourceResponse));
    const client = rpcClientMock({ code: PLAIN_RUNTIME });
    renderAt(`/chain/1/contract/${ADDRESS}`);

    expect(
      await screen.findByRole('heading', { name: 'Contract Information' }),
    ).toBeInTheDocument();
    expect(client.getStorageAt).toHaveBeenCalledTimes(4);
    expect(screen.queryByRole('heading', { name: 'Proxy Detection' })).not.toBeInTheDocument();
  });

  it('renders no card when no RPC client can be created', async () => {
    vi.mocked(useContractSource).mockReturnValue(mockHookResult(unverifiedSourceResponse));
    vi.mocked(createRpcClient).mockRejectedValueOnce(new Error('no rpc for chain'));
    renderAt(`/chain/1/contract/${ADDRESS}`);

    expect(
      await screen.findByRole('heading', { name: 'Contract Information' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Proxy Detection' })).not.toBeInTheDocument();
    expect(screen.queryByText(/not verified source data/)).not.toBeInTheDocument();
  });

  it('never probes and renders unchanged when the server resolved the proxy', async () => {
    vi.mocked(useContractSource).mockReturnValue(
      mockHookResult({
        contractSource: {
          ...verifiedSourceResponse.contractSource,
          isProxy: true,
          proxyType: 'transparent' as const,
          implementationAddress: IMPL,
          implementationContract: {
            chainId: 1,
            address: IMPL,
            name: 'ImplementationV1',
            sourceCode: 'pragma solidity ^0.8.20;',
            abi: '[]',
            verificationStatus: 'verified',
            verificationSource: 'sourcify',
            lastChecked: '2026-01-01T00:00:00Z',
          },
        },
      }),
    );
    renderAt(`/chain/1/contract/${ADDRESS}`);

    expect(
      await screen.findByText('Implementation', { selector: 'span' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: new RegExp(IMPL) })).toHaveAttribute(
      'href',
      `/chain/1/contract/${IMPL}`,
    );
    expect(screen.queryByRole('heading', { name: 'Proxy Detection' })).not.toBeInTheDocument();
    expect(vi.mocked(createRpcClient)).not.toHaveBeenCalled();
  });

  it('never probes plain verified contracts either (no layout shift)', async () => {
    renderAt(`/chain/1/contract/${ADDRESS}`);

    expect(await screen.findByText('TestToken')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Proxy Detection' })).not.toBeInTheDocument();
    expect(vi.mocked(createRpcClient)).not.toHaveBeenCalled();
  });

  const OTHER = '0x2220000000000000000000000000000000002222';
  const DELEGATE = '0x7700000000000000000000000000000000000777';
  const MASTER_COPY = '0x9990000000000000000000000000000000009999';
  const FACET_A = '0x3000000000000000000000000000000000000001';
  const FACET_B = '0x3000000000000000000000000000000000000002';

  it('lists every conflicting signal instead of one authoritative implementation', async () => {
    vi.mocked(useContractSource).mockReturnValue(mockHookResult(unverifiedSourceResponse));
    rpcClientMock({
      code: PLAIN_RUNTIME,
      storageBySlot: {
        [EIP1967_IMPLEMENTATION_SLOT]: paddedSlotAddress(IMPL),
        [EIP1822_PROXIABLE_SLOT]: paddedSlotAddress(OTHER),
      },
    });
    renderAt(`/chain/1/contract/${ADDRESS}`);

    const warning = await screen.findByTestId('proxy-conflict-warning');
    expect(warning).toHaveAttribute('role', 'alert');
    expect(warning).toHaveTextContent(
      'Conflicting implementations — on-chain signals disagree about this proxy\'s implementation. Do not trust a single source; the proxy may be malformed or spoofed.',
    );

    const candidates = screen.getAllByTestId('proxy-conflict-candidate');
    expect(candidates).toHaveLength(2);
    expect(candidates[0]).toHaveTextContent('EIP-1967 Proxy');
    expect(within(candidates[0]).getByRole('link', { name: IMPL })).toHaveAttribute(
      'href',
      `/chain/1/contract/${IMPL}`,
    );
    expect(candidates[0]).toHaveTextContent(
      `implementation storage slot (${EIP1967_IMPLEMENTATION_SLOT})`,
    );
    expect(candidates[1]).toHaveTextContent('EIP-1822 Proxy');
    expect(within(candidates[1]).getByRole('link', { name: OTHER })).toHaveAttribute(
      'href',
      `/chain/1/contract/${OTHER}`,
    );
    expect(candidates[1]).toHaveTextContent(
      `implementation storage slot (${EIP1822_PROXIABLE_SLOT})`,
    );

    expect(screen.queryByText('Implementation', { selector: 'span' })).not.toBeInTheDocument();
    expect(screen.queryByText('Detected Via', { selector: 'span' })).not.toBeInTheDocument();
    expect(
      screen.getByText(/Conflicting on-chain signals — not verified source data/),
    ).toBeInTheDocument();
  });

  it('marks a clone-with-immutable-args implementation as inferred', async () => {
    vi.mocked(useContractSource).mockReturnValue(mockHookResult(unverifiedSourceResponse));
    const cloneWithArgsRuntime = `0x363d3d373d3d3d363d73${IMPL.slice(2)}5af43d82803e903d91602b57fd5bf3${'0'.repeat(62)}42`;
    rpcClientMock({ code: cloneWithArgsRuntime });
    renderAt(`/chain/1/contract/${ADDRESS}`);

    expect(await screen.findByRole('heading', { name: 'Proxy Detection' })).toBeInTheDocument();
    expect(screen.getByText('Minimal (EIP-1167) Proxy')).toBeInTheDocument();
    expect(screen.getByTestId('proxy-inferred-badge')).toHaveTextContent('inferred');
    expect(screen.getByRole('link', { name: IMPL })).toHaveAttribute(
      'href',
      `/chain/1/contract/${IMPL}`,
    );
    expect(
      screen.getByText(
        /Detected on-chain via runtime bytecode pattern \(inferred\) — not verified source data/,
      ),
    ).toBeInTheDocument();
  });

  it('lists every facet of an EIP-2535 diamond answered by facetAddresses()', async () => {
    vi.mocked(useContractSource).mockReturnValue(mockHookResult(unverifiedSourceResponse));
    rpcClientMock({
      code: PLAIN_RUNTIME,
      readContractResult: ({ functionName }) =>
        functionName === 'facetAddresses' ? [FACET_A, FACET_B] : '0x',
    });
    renderAt(`/chain/1/contract/${ADDRESS}`);

    expect(await screen.findByText('Diamond (EIP-2535) Proxy')).toBeInTheDocument();
    expect(screen.getByText('Facets', { selector: 'span' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: FACET_A })).toHaveAttribute(
      'href',
      `/chain/1/contract/${FACET_A}`,
    );
    expect(screen.getByRole('link', { name: FACET_B })).toHaveAttribute(
      'href',
      `/chain/1/contract/${FACET_B}`,
    );
    expect(screen.queryByText('Implementation', { selector: 'span' })).not.toBeInTheDocument();
    expect(
      screen.getByText(
        /Detected on-chain via facetAddresses\(\) loupe call — not verified source data/,
      ),
    ).toBeInTheDocument();
  });

  it('links the delegate of an EIP-7702 delegated account', async () => {
    vi.mocked(useContractSource).mockReturnValue(mockHookResult(unverifiedSourceResponse));
    rpcClientMock({ code: `0xef0100${DELEGATE.slice(2)}` });
    renderAt(`/chain/1/contract/${ADDRESS}`);

    expect(await screen.findByText('EIP-7702 Delegated Account')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: DELEGATE })).toHaveAttribute(
      'href',
      `/chain/1/contract/${DELEGATE}`,
    );
    expect(screen.queryByTestId('proxy-inferred-badge')).not.toBeInTheDocument();
    expect(
      screen.getByText(/Detected on-chain via runtime bytecode pattern — not verified source data/),
    ).toBeInTheDocument();
  });

  it('reads the Gnosis Safe masterCopy() getter as the implementation', async () => {
    vi.mocked(useContractSource).mockReturnValue(mockHookResult(unverifiedSourceResponse));
    const client = rpcClientMock({
      code: `0x608060405273ffffffffffffffffffffffffffffffffffffffff6000541663a619486e8152506004016020806101a08339810160408190529081019061014091610160916100e6565b9052905060405180910390f3`,
      readContractResult: MASTER_COPY,
    });
    renderAt(`/chain/1/contract/${ADDRESS}`);

    expect(await screen.findByText('Gnosis Safe Proxy')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: MASTER_COPY })).toHaveAttribute(
      'href',
      `/chain/1/contract/${MASTER_COPY}`,
    );
    expect(client.readContract).toHaveBeenCalledWith(
      expect.objectContaining({ functionName: 'masterCopy' }),
    );
    expect(
      screen.getByText(
        /Detected on-chain via implementation\(\) \/ masterCopy\(\) getter call — not verified source data/,
      ),
    ).toBeInTheDocument();
  });
});
