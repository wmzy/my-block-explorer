import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { renderAt } from './pages/helpers/testBed';
import { mockUseLatestBlocks } from './pages/helpers/lists/latestBlocksMock';
import { mockUseLatestBlocksFeed } from './pages/helpers/homeFeedLiveHeadGapMock';
import { mockUseFinalityHeads } from './pages/helpers/finalityHeadsMock';
import './pages/helpers/copyableHashMock';
import BlocksList from '@/views/Blocks/List';

vi.mock('@/components/TopNavigation', () => ({
  default: ({ currentChainId }: { currentChainId: number }) => (
    <div data-testid="top-navigation">chain:{currentChainId}</div>
  ),
}));

vi.mock('@/config/chains', async () =>
  (await import('./pages/helpers/chainsConfigMock')).createChainsConfigMock(
    [
      { id: 1, name: 'Ethereum' },
      { id: 137, name: 'Polygon', symbol: 'POL' },
      { id: 11155111, name: 'Sepolia' },
    ],
    {
      getChainSymbol: (chainId: number) => (chainId === 137 ? 'POL' : 'ETH'),
      getChainType: () => 'mainnet',
      getSupportedChainIds: () => [1, 137, 11155111],
    },
  ),
);

vi.mock('@/util/format', async importOriginal => {
  const actual = await importOriginal<typeof import('@/util/format')>();
  return {
    ...actual,
    formatNumber: (n: number) => n.toLocaleString(),
    formatRelativeTime: () => '2 min ago',
  };
});

const { deriveDocumentTitle, deriveMetaDescription } = await import('@/util/metaDescribe');

beforeEach(() => {
  vi.clearAllMocks();
  mockUseLatestBlocks.mockReturnValue({ data: { blocks: [], latestBlockNumber: 100n }, loading: false });
  mockUseLatestBlocksFeed.mockReturnValue({ data: { latestBlockNumber: 100n } });
  mockUseFinalityHeads.mockReturnValue({ data: { safe: 90, finalized: 80 } });
});

const JUNK_TO_CHAIN = [
  { raw: '1abc', parsed: 1 },
  { raw: '0x89', parsed: 137 },
  { raw: '137xyz', parsed: 137 },
  { raw: '1e3', parsed: 1 },
  { raw: '+7', parsed: 7 },
];

describe('chain-scoped views reject a junk :chainId instead of loading the prefix-parsed chain', () => {
  for (const { raw, parsed } of JUNK_TO_CHAIN) {
    it(`/chain/${raw}/blocks parks on the unsupported state, not chain ${parsed}`, async () => {
      renderAt(`/chain/${raw}/blocks`, '/chain/:chainId/blocks', BlocksList);

      expect(await screen.findByTestId('top-navigation')).toHaveTextContent('chain:0');
      for (const call of [...mockUseLatestBlocks.mock.calls, ...mockUseLatestBlocksFeed.mock.calls]) {
        expect(call[0]).not.toBe(parsed);
      }
    });
  }

  it('still renders a live page for a valid chain id', async () => {
    renderAt('/chain/137/blocks', '/chain/:chainId/blocks', BlocksList);

    expect(await screen.findByTestId('top-navigation')).toHaveTextContent('chain:137');
    expect(mockUseLatestBlocks).toHaveBeenCalledWith(137, expect.anything());
  });
});

describe('title and share blurb reject a junk chain instead of naming the parsed chain', () => {
  it('falls back to the generic title for a junk /chain/ segment', () => {
    expect(deriveDocumentTitle('/chain/0x89/blocks', '')).not.toContain('Polygon');
    expect(deriveDocumentTitle('/chain/1abc/blocks', '')).not.toContain('Ethereum');
  });

  it('falls back to the generic blurb for a junk /chain/ segment', () => {
    expect(deriveMetaDescription('/chain/0x89/blocks', '')).not.toContain('Polygon');
    expect(deriveMetaDescription('/chain/1abc/blocks', '')).not.toContain('Ethereum');
  });

  it('falls back for a junk ?chain= on /search', () => {
    expect(deriveDocumentTitle('/search', '?chain=0x89')).not.toContain('Polygon');
    expect(deriveMetaDescription('/search', '?chain=1abc')).not.toContain('Ethereum');
  });

  it('still names a valid chain', () => {
    expect(deriveDocumentTitle('/chain/137/blocks', '')).toContain('Polygon');
    expect(deriveDocumentTitle('/search', '?chain=137')).toContain('Polygon');
  });
});
