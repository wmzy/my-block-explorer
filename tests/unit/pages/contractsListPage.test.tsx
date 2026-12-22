import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, View, createRoutes } from '@native-router/react';
import '@testing-library/jest-dom';
import { SearchProbe } from './helpers/testBed';
import { NavButton } from './helpers/navButton';
import './helpers/topNavigationMock';
import './helpers/copyableHashMock';
import ContractsList from '@/views/Contracts/List';

vi.mock('@/config/chains', () => ({
  getChainInfo: (chainId: number) => {
    if (chainId === 1) return { id: 1, name: 'Ethereum', nativeCurrency: { symbol: 'ETH' } };
    return null;
  },
  getChainName: (chainId: number) => (chainId === 1 ? 'Ethereum' : 'Unknown'),
  getChainSymbol: () => 'ETH',
  isChainSupported: (chainId: number) => chainId === 1,
  POPULAR_CHAINS: [{ id: 1, name: 'Ethereum' }],
  getSortedChains: () => [{ id: 1, name: 'Ethereum' }],
}));

vi.mock('@/util/format', async importOriginal => {
  const actual = await importOriginal<typeof import('@/util/format')>();
  return { ...actual, formatRelativeTime: () => '5 min ago' };
});

type DirectoryHookResult = {
  data?: {
    chainId: number;
    chainName: string;
    contracts: Array<{
      chainId: number;
      address: string;
      name: string | null;
      isVerified: boolean;
      verificationSource: string | null;
      updatedAt: string | null;
    }>;
    total: number;
    q: string | null;
    offset: number;
  };
  loading: boolean;
  fetching?: boolean;
  error?: Error;
  refetch?: () => void;
};

const mockUseContractDirectory = vi.fn<(...args: unknown[]) => DirectoryHookResult>();

vi.mock('@/services/contractDirectory', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/contractDirectory')>();
  return {
    ...actual,
    useContractDirectory: (...args: unknown[]) => mockUseContractDirectory(...args),
  };
});

const ADDR_A = '0xabc0000000000000000000000000000000000001';
const ADDR_B = '0xdef0000000000000000000000000000000000002';

const row = (overrides: Partial<DirectoryHookResult['data']> = {}) => ({
  chainId: 1,
  chainName: 'Ethereum',
  contracts: [
    {
      chainId: 1,
      address: ADDR_A,
      name: 'Uniswap V2',
      isVerified: true,
      verificationSource: 'sourcify',
      updatedAt: '2026-09-01T00:00:00.000Z',
    },
    {
      chainId: 1,
      address: ADDR_B,
      name: null,
      isVerified: false,
      verificationSource: null,
      updatedAt: null,
    },
  ],
  total: 2,
  q: null,
  offset: 0,
  ...overrides,
});

const mockEchoSettle = (overrides: Partial<DirectoryHookResult['data']> = {}) => {
  mockUseContractDirectory.mockImplementation((chainId: unknown, q: unknown, offset: unknown) => ({
    data: row({
      chainId: chainId as number,
      q: (q as string | undefined) ?? null,
      offset: offset as number,
      ...overrides,
    }),
    loading: false,
  }));
};

const renderContractsList = (path: string, navTargets: string[] = []) =>
  render(
    <MemoryRouter
      routes={createRoutes([{ path: '/chain/:chainId/contracts', component: () => ContractsList }])}
      initialEntries={[path]}
    >
      <View />
      <SearchProbe />
      {navTargets.map(to => (
        <NavButton key={to} to={to} />
      ))}
    </MemoryRouter>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  mockUseContractDirectory.mockReturnValue({ data: undefined, loading: true });
});

describe('Contracts directory page', () => {
  it('renders rows with contract links, badges and cached dates', async () => {
    mockUseContractDirectory.mockReturnValue({ data: row(), loading: false });

    renderContractsList('/chain/1/contracts');

    expect(await screen.findByText('Uniswap V2')).toBeInTheDocument();
    const links = screen.getAllByRole('link');
    expect(links.map(l => l.getAttribute('href'))).toEqual([
      `/chain/1/contract/${ADDR_A}`,
      `/chain/1/contract/${ADDR_A}`,
      `/chain/1/contract/${ADDR_B}`,
    ]);
    expect(screen.getByText('Verified')).toBeInTheDocument();
    expect(screen.getByText('sourcify')).toBeInTheDocument();
    expect(screen.getByText('Unverified')).toBeInTheDocument();
    expect(screen.getByTitle('2026-09-01T00:00:00.000Z')).toHaveTextContent('5 min ago');
    expect(screen.getAllByText('—')).toHaveLength(2);
    expect(screen.getByText(/Cached contract sources on this explorer/)).toBeInTheDocument();
    expect(screen.getByText(/Page 1 • 2 cached contracts/)).toBeInTheDocument();
  });

  it('renders the explained empty state for a cold cache', async () => {
    mockUseContractDirectory.mockReturnValue({
      data: row({ contracts: [], total: 0 }),
      loading: false,
    });

    renderContractsList('/chain/1/contracts');

    expect(
      await screen.findByText('No cached contracts yet — open a contract page to cache its source'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Page 1/)).not.toBeInTheDocument();
  });

  it('renders the filtered empty state when ?q= matches nothing', async () => {
    mockUseContractDirectory.mockReturnValue({
      data: row({ contracts: [], total: 0, q: 'zzz' }),
      loading: false,
    });

    renderContractsList('/chain/1/contracts?q=zzz');

    expect(await screen.findByText('No cached contracts match "zzz"')).toBeInTheDocument();
  });

  it('renders the retryable error state on fetch failure, not an empty list', async () => {
    mockUseContractDirectory.mockReturnValue({
      data: undefined,
      loading: false,
      error: new Error('backend exploded'),
      refetch: () => undefined,
    });

    renderContractsList('/chain/1/contracts');

    expect(await screen.findByText('backend exploded')).toBeInTheDocument();
    expect(screen.getByText('Retry')).toBeInTheDocument();
    expect(screen.queryByText(/No cached contracts/)).not.toBeInTheDocument();
  });

  it('pages through ?offset= and re-keys the hook', async () => {
    mockEchoSettle({ total: 120 });

    renderContractsList('/chain/1/contracts');

    await screen.findByText(/Page 1/);
    expect(mockUseContractDirectory).toHaveBeenLastCalledWith(1, undefined, 0);

    fireEvent.click(screen.getByText('Next'));
    await waitFor(() => expect(screen.getByTestId('search-probe').textContent).toBe('offset=50'));
    expect(mockUseContractDirectory).toHaveBeenLastCalledWith(1, undefined, 50);
    expect(screen.getByText(/Page 2/)).toBeInTheDocument();

    fireEvent.click(screen.getByText('Prev'));
    await waitFor(() => expect(screen.getByTestId('search-probe').textContent).toBe('offset=0'));
    expect(mockUseContractDirectory).toHaveBeenLastCalledWith(1, undefined, 0);
  });

  it('debounces the filter box into ?q= and resets the offset', async () => {
    mockEchoSettle({ total: 120 });

    renderContractsList('/chain/1/contracts?q=old&offset=50');

    const input = await screen.findByPlaceholderText('Filter by name or address prefix...');
    expect(input).toHaveValue('old');
    expect(mockUseContractDirectory).toHaveBeenLastCalledWith(1, 'old', 50);

    fireEvent.change(input, { target: { value: 'uni' } });
    await waitFor(
      () => expect(screen.getByTestId('search-probe').textContent).toBe('q=uni&offset=0'),
      { timeout: 2000 },
    );
    expect(mockUseContractDirectory).toHaveBeenLastCalledWith(1, 'uni', 0);
    expect(screen.getByText(/Page 1/)).toBeInTheDocument();
  });

  it('follows an external ?q= change in the filter box (back/forward, header link)', async () => {
    mockEchoSettle({ total: 120 });

    renderContractsList('/chain/1/contracts?q=old', ['/chain/1/contracts?q=new']);

    const input = await screen.findByPlaceholderText('Filter by name or address prefix...');
    expect(input).toHaveValue('old');

    fireEvent.click(screen.getByText('go:/chain/1/contracts?q=new'));

    await waitFor(() => expect(input).toHaveValue('new'));
    expect(mockUseContractDirectory).toHaveBeenLastCalledWith(1, 'new', 0);
  });

  it('refuses a settle whose echo does not match the rendered args', async () => {
    mockUseContractDirectory.mockReturnValue({
      data: row({ total: 2 }),
      loading: false,
    });

    renderContractsList('/chain/1/contracts?offset=50');

    await screen.findByText(/Cached contract sources on this explorer/);
    expect(screen.queryByText('Uniswap V2')).not.toBeInTheDocument();
    expect(screen.queryByText(/No cached contracts/)).not.toBeInTheDocument();
  });
});
