import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { getAddress } from 'viem';
import '@testing-library/jest-dom';
import { getApiBase } from '@/util/apiBase';
import { renderAt } from './helpers/testBed';
import './helpers/topNavigationMock';
import './helpers/copyableHashMock';
import TokensList from '@/views/Tokens/List';
import { tokenDirectoryAddressesKey, type TokenDirectoryReads } from '@/services/tokenDirectory';

vi.mock('@/config/chains', () => ({
  getChainInfo: (chainId: number) => {
    if (chainId === 1) return { id: 1, name: 'Ethereum', nativeCurrency: { symbol: 'ETH' } };
    if (chainId === 31337) return { id: 31337, name: 'Anvil', nativeCurrency: { symbol: 'ETH' } };
    return null;
  },
  getChainName: (chainId: number) => (chainId === 1 ? 'Ethereum' : 'Anvil'),
  getChainSymbol: () => 'ETH',
  isChainSupported: (chainId: number) => chainId === 1 || chainId === 31337,
  POPULAR_CHAINS: [{ id: 1, name: 'Ethereum' }],
  getSortedChains: () => [{ id: 1, name: 'Ethereum' }],
}));

vi.mock('@/services/tokenDirectory', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/tokenDirectory')>();
  return {
    ...actual,
    useTokenDirectoryReads: (...args: unknown[]) => mockUseTokenDirectoryReads(...args),
  };
});

vi.mock('@/services/prices', () => ({
  useTokenUsdPrices: (...args: unknown[]) => mockUseTokenUsdPrices(...args),
}));

type ReadsHookResult = {
  data?: {
    chainId: number;
    addressesKey: string;
    reads: Map<string, TokenDirectoryReads>;
  };
  loading: boolean;
  fetching?: boolean;
  error?: Error;
  refetch?: () => void;
};

const mockUseTokenDirectoryReads = vi.fn<(...args: unknown[]) => ReadsHookResult>();
const mockUseTokenUsdPrices =
  vi.fn<(...args: unknown[]) => Map<string, { usd: number; fetchedAt: number }>>();
const mockUseMetadataPacks = vi.fn();

vi.mock('@/services/metadataPacks', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/metadataPacks')>();
  return {
    ...actual,
    useMetadataPacks: (...args: unknown[]) => mockUseMetadataPacks(...args),
  };
});

const tokenLogoPacks = (installed: boolean) => ({
  data: {
    packs: [
      {
        id: 'token-logos',
        name: 'Token logos',
        description: 'Token icons',
        source: 'Trust Wallet',
        sourceUrl: 'https://example.test/logos',
        license: 'MIT',
        notes: '',
        datasets: [],
        installed,
        installedAt: installed ? '2026-12-24T10:00:00.000Z' : null,
        updatedAt: installed ? '2026-12-24T10:00:00.000Z' : null,
        itemCount: installed ? 10 : null,
        inCatalog: true,
      },
    ],
  },
  loading: false,
  error: undefined,
});

const WETH = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2';
const WETH_LOWER = WETH.toLowerCase();
const VIEWED_CHECKSUMMED = getAddress(`0x${'77'.repeat(20)}`);
const VIEWED = VIEWED_CHECKSUMMED.toLowerCase();

const CAVEAT =
  'Known tokens on this chain — a curated list plus tokens opened in this browser. Not a complete registry.';

const echoSettle = (reads: Map<string, TokenDirectoryReads>) => {
  mockUseTokenDirectoryReads.mockImplementation((chainId: unknown, addresses: unknown) => ({
    data: {
      chainId: chainId as number,
      addressesKey: tokenDirectoryAddressesKey(addresses as readonly string[]),
      reads,
    },
    loading: false,
    refetch: () => undefined,
  }));
};

const renderTokensList = (path: string) => renderAt(path, '/chain/:chainId/tokens', TokensList);

const seedViewedToken = () => {
  localStorage.setItem(
    'be:viewedTokens:1',
    JSON.stringify([
      {
        address: VIEWED_CHECKSUMMED,
        symbol: 'MOON',
        name: 'MoonToken',
        firstSeen: '2026-09-24T00:00:00.000Z',
      },
    ]),
  );
};

const baseReads = () => {
  const reads = new Map<string, TokenDirectoryReads>();
  reads.set(WETH_LOWER, {
    name: 'Wrapped Ether',
    symbol: 'WETH',
    decimals: 18,
    totalSupply: 1_000_000n,
  });
  reads.set(VIEWED, {
    name: 'MoonToken',
    symbol: 'MOON',
    decimals: null,
    totalSupply: null,
  });
  return reads;
};

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  seedViewedToken();
  mockUseTokenDirectoryReads.mockReturnValue({ data: undefined, loading: true });
  mockUseTokenUsdPrices.mockReturnValue(new Map());
  mockUseMetadataPacks.mockReturnValue(tokenLogoPacks(false));
});

describe('Tokens directory page', () => {
  it('renders curated and viewed rows with links, standards, prices, chips and the caveat', async () => {
    echoSettle(baseReads());
    const prices = new Map([[WETH_LOWER, { usd: 2740.68, fetchedAt: Date.now() }]]);
    mockUseTokenUsdPrices.mockReturnValue(prices);

    renderTokensList('/chain/1/tokens');

    expect(await screen.findByText('WETH')).toBeInTheDocument();
    expect(screen.getAllByText('Curated')).toHaveLength(16);
    expect(screen.getAllByText('Viewed')).toHaveLength(1);

    const wethLink = screen.getByRole('link', { name: 'WETH' });
    expect(wethLink.getAttribute('href')).toBe(`/chain/1/token/${WETH}`);
    expect(screen.getByText('Wrapped Ether')).toBeInTheDocument();
    expect(screen.getAllByText('ERC-20')).toHaveLength(1);
    expect(screen.getByText('$2,740.68')).toBeInTheDocument();

    const moonLink = screen.getByRole('link', { name: 'MOON' });
    expect(moonLink.getAttribute('href')).toBe(`/chain/1/token/${VIEWED_CHECKSUMMED}`);

    expect(screen.getAllByText('—')).toHaveLength(16);

    expect(screen.getByText(CAVEAT)).toBeInTheDocument();
  });

  it('shows no token logos while the token-logos pack is not installed', async () => {
    echoSettle(baseReads());

    renderTokensList('/chain/1/tokens');

    expect(await screen.findByText('WETH')).toBeInTheDocument();
    expect(screen.queryByTestId('token-logo')).not.toBeInTheDocument();
  });

  it('prefixes each token cell with a 20px logo once the token-logos pack is installed', async () => {
    echoSettle(baseReads());
    mockUseMetadataPacks.mockReturnValue(tokenLogoPacks(true));

    renderTokensList('/chain/1/tokens');

    const wethLink = await screen.findByRole('link', { name: 'WETH' });
    const cell = wethLink.closest('td');
    expect(cell).not.toBeNull();
    const logo = within(cell as HTMLElement).getByTestId('token-logo');
    expect(logo).toHaveAttribute('width', '20');
    expect(logo).toHaveAttribute('height', '20');
    expect(logo).toHaveAttribute('src', `${getApiBase()}/api/chains/1/tokens/${WETH}/logo`);
    // One logo per rendered row: 16 curated + 1 viewed token.
    expect(screen.getAllByTestId('token-logo')).toHaveLength(17);
  });

  it('deep-links ?q= to a filtered shareable view with the count note', async () => {
    echoSettle(baseReads());

    renderTokensList('/chain/1/tokens?q=pepe');

    expect(await screen.findByText('PEPE')).toBeInTheDocument();
    expect(screen.getByText('1 of 17 tokens match "pepe"')).toBeInTheDocument();
    expect(screen.queryByText('WETH')).not.toBeInTheDocument();
    expect(screen.getByText(CAVEAT)).toBeInTheDocument();
  });

  it('debounces the filter box into ?q=', async () => {
    echoSettle(baseReads());

    renderTokensList('/chain/1/tokens');

    const input = await screen.findByPlaceholderText('Filter by symbol, name or address...');
    fireEvent.change(input, { target: { value: 'link' } });
    await waitFor(() => expect(screen.getByTestId('search-probe').textContent).toBe('q=link'), {
      timeout: 2000,
    });
    expect(screen.getByText('LINK')).toBeInTheDocument();
  });

  it('renders the explained empty state with the caveat for a chain with no directory', async () => {
    echoSettle(new Map());

    renderTokensList('/chain/31337/tokens');

    expect(
      await screen.findByText(
        'No known tokens on this chain yet — open a token page to add it here',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(CAVEAT)).toBeInTheDocument();
  });

  it('renders the filtered empty state when ?q= matches nothing', async () => {
    echoSettle(new Map());

    renderTokensList('/chain/1/tokens?q=zzz');

    expect(await screen.findByText('No tokens match "zzz"')).toBeInTheDocument();
    expect(screen.getByText(CAVEAT)).toBeInTheDocument();
  });

  it('renders the retryable error state on enrichment failure, not an empty list', async () => {
    mockUseTokenDirectoryReads.mockReturnValue({
      data: undefined,
      loading: false,
      error: new Error('Could not read token details from the RPC'),
      refetch: () => undefined,
    });

    renderTokensList('/chain/1/tokens');

    expect(
      await screen.findByText('Could not read token details from the RPC'),
    ).toBeInTheDocument();
    expect(screen.getByText('Retry')).toBeInTheDocument();
    expect(screen.queryByText('WETH')).not.toBeInTheDocument();
    expect(screen.queryByText(/No tokens match/)).not.toBeInTheDocument();
    expect(screen.getByText(CAVEAT)).toBeInTheDocument();
  });

  it('refuses a settle whose echo does not match the rendered directory', async () => {
    mockUseTokenDirectoryReads.mockReturnValue({
      data: {
        chainId: 1,
        addressesKey: tokenDirectoryAddressesKey([`0x${'de'.repeat(20)}`]),
        reads: new Map(),
      },
      loading: false,
    });

    renderTokensList('/chain/1/tokens');

    await screen.findByText(CAVEAT);
    expect(screen.queryByText('WETH')).not.toBeInTheDocument();
    expect(screen.queryByText(/No known tokens/)).not.toBeInTheDocument();
    expect(screen.queryByText(/No tokens match/)).not.toBeInTheDocument();
  });
});
