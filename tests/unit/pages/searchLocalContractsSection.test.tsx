import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, View, createRoutes } from '@native-router/react';
import '@testing-library/jest-dom';
import './helpers/topNavigationMock';
import { mockFetchSearch, mockReadRememberedChainId } from './helpers/home/searchMocks';
import Search from '@/views/Search';

const ADDR_A = '0xabc0000000000000000000000000000000000001';
const ADDR_B = '0xdef0000000000000000000000000000000000002';

const freeTextMissWithHits = (q: string, localContracts: unknown[]) => ({
  found: false,
  type: 'unknown',
  query: q,
  searchedChainId: 1,
  suggestions: ['Enter a valid block number, transaction hash, or address'],
  localContracts,
});

const HITS = [
  { chainId: 1, address: ADDR_A, name: 'Uniswap V2', isVerified: true },
  { chainId: 137, address: ADDR_B, name: null, isVerified: false },
];

const renderSearch = (initial: string) =>
  render(
    <MemoryRouter
      routes={createRoutes([
        { path: '/search', component: () => Search },
        {
          path: '/chain/:chainId/contract/:address',
          component: () => () => <div>contract-page</div>,
        },
      ])}
      initialEntries={[initial]}
    >
      <View />
    </MemoryRouter>,
  );

describe('Search view local contracts section', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockReadRememberedChainId.mockReturnValue(undefined);
  });

  it('renders cached hits above the not-found card, each linking to its chain', async () => {
    mockFetchSearch.mockResolvedValue(freeTextMissWithHits('uni', HITS));

    const { container } = renderSearch('/search?q=uni&chain=1');

    await screen.findByText('Local contracts');

    expect(screen.getByText(/Matching your locally cached sources/)).toBeInTheDocument();

    const links = screen.getAllByRole('link');
    expect(links.map(l => l.getAttribute('href'))).toEqual([
      `/chain/1/contract/${ADDR_A}`,
      `/chain/137/contract/${ADDR_B}`,
    ]);
    expect(screen.getByText('Uniswap V2')).toBeInTheDocument();
    expect(screen.getByText('Unnamed contract')).toBeInTheDocument();
    expect(screen.getByText('Verified')).toBeInTheDocument();
    expect(screen.getByText('Unverified')).toBeInTheDocument();
    expect(screen.getByText('Ethereum')).toBeInTheDocument();
    expect(screen.getByText('Polygon')).toBeInTheDocument();

    expect(screen.getByText(/No results found for "uni"/)).toBeInTheDocument();
    expect(
      container.innerHTML.indexOf('Local contracts') <
        container.innerHTML.indexOf('No results found'),
    ).toBe(true);
  });

  it('renders no section when the read succeeded with zero hits (empty array)', async () => {
    mockFetchSearch.mockResolvedValue(freeTextMissWithHits('zzz', []));

    renderSearch('/search?q=zzz&chain=1');

    expect(await screen.findByText(/No results found for "zzz"/)).toBeInTheDocument();
    expect(screen.queryByText('Local contracts')).not.toBeInTheDocument();
  });

  it('renders no section when the field is absent (failed cache read)', async () => {
    const { localContracts: _dropped, ...withoutField } = freeTextMissWithHits('uni', HITS);
    mockFetchSearch.mockResolvedValue(withoutField);

    renderSearch('/search?q=uni&chain=1');

    expect(await screen.findByText(/No results found for "uni"/)).toBeInTheDocument();
    expect(screen.queryByText('Local contracts')).not.toBeInTheDocument();
  });
});
