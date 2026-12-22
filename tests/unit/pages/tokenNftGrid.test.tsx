import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import NftGrid from '@/views/Token/NftGrid';
import type { NftItem } from '@/views/Token/nftItems';
import {
  fetchNftMetadataBatch,
  nftMetadataKey,
  useNftMetadata,
  type NftMetadataOutcome,
} from '@/services/nftMetadata';

vi.mock('@/services/nftMetadata', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/nftMetadata')>();
  return {
    ...actual,
    useNftMetadata: vi.fn(),
    fetchNftMetadataBatch: vi.fn(),
  };
});

const mockUseNftMetadata = vi.mocked(useNftMetadata);
const mockFetchBatch = vi.mocked(fetchNftMetadataBatch);

const CHAIN_ID = 1;
const CONTRACT = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

const item721 = (tokenId: string): NftItem => ({
  standard: 'erc721',
  tokenId,
  amount: 1n,
  burned: false,
});

const item1155 = (tokenId: string, amount: bigint, burned = false): NftItem => ({
  standard: 'erc1155',
  tokenId,
  amount,
  burned,
});

const settleMetadata = (
  items: readonly NftItem[],
  outcomeFor: (tokenId: string) => NftMetadataOutcome,
) => {
  const map = new Map<string, NftMetadataOutcome>();
  for (const item of items)
    map.set(nftMetadataKey(CONTRACT, item.tokenId, item.standard), outcomeFor(item.tokenId));
  mockUseNftMetadata.mockReturnValue(map);
};

const renderSettled = (
  items: readonly NftItem[],
  outcomeFor: NftMetadataOutcome | ((tokenId: string) => NftMetadataOutcome),
) => {
  settleMetadata(items, typeof outcomeFor === 'function' ? outcomeFor : () => outcomeFor);
  return render(<NftGrid chainId={CHAIN_ID} contract={CONTRACT} items={items} />);
};

const renderWithClipboard = (
  writeText: (text: string) => Promise<void>,
  tokenId: string,
  outcome: NftMetadataOutcome,
) => {
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  renderSettled([item721(tokenId)], outcome);
};

beforeEach(() => {
  mockUseNftMetadata.mockReset();
  mockFetchBatch.mockReset();
  Object.defineProperty(navigator, 'clipboard', {
    value: undefined,
    configurable: true,
  });
});

describe('NftGrid metadata honesty states', () => {
  it('renders an ok item image and name with its id', () => {
    renderSettled([item721('7')], {
      status: 'ok',
      name: 'Cool Ape #7',
      image: 'https://example.com/7.png',
      description: null,
    });

    const image = screen.getByTestId('nft-tile-image');
    expect(image).toHaveAttribute('src', 'https://example.com/7.png');
    expect(screen.getByTestId('nft-tile-name')).toHaveTextContent('Cool Ape #7');
    expect(screen.getByTestId('nft-tile-id')).toHaveTextContent('#7');
    expect(screen.getByTestId('nft-item-tile')).toHaveAttribute('data-token-id', '7');
  });

  it('renders an id-only tile with a no-metadata chip for the none outcome', () => {
    renderSettled([item721('7')], { status: 'none' });

    expect(screen.getByTestId('nft-tile-chip-none')).toHaveTextContent('no metadata');
    expect(screen.queryByTestId('nft-tile-image')).not.toBeInTheDocument();
    expect(screen.queryByTestId('nft-tile-chip-unavailable')).not.toBeInTheDocument();
    expect(screen.queryByTestId('nft-tile-retry')).not.toBeInTheDocument();
  });

  it('degrades an ok item without image/name to an id-only tile (no chips)', () => {
    renderSettled([item721('7')], {
      status: 'ok',
      name: null,
      image: null,
      description: 'text-only metadata is real metadata',
    });

    expect(screen.getByTestId('nft-tile-id')).toHaveTextContent('#7');
    expect(screen.queryByTestId('nft-tile-image')).not.toBeInTheDocument();
    expect(screen.queryByTestId('nft-tile-name')).not.toBeInTheDocument();
    expect(screen.queryByTestId('nft-tile-chip-none')).not.toBeInTheDocument();
  });

  it('renders an unavailable chip plus a per-tile retry that re-resolves one item', async () => {
    mockFetchBatch.mockResolvedValue(
      new Map([
        [
          nftMetadataKey(CONTRACT, '8', 'erc721'),
          { status: 'ok', name: 'After retry', image: null, description: null },
        ],
      ]),
    );
    renderSettled([item721('7'), item721('8')], tokenId =>
      tokenId === '7'
        ? { status: 'ok', name: 'Resolved', image: null, description: null }
        : { status: 'unavailable' },
    );

    expect(screen.getByTestId('nft-tile-chip-unavailable')).toHaveTextContent(
      'metadata unavailable',
    );
    fireEvent.click(screen.getByTestId('nft-tile-retry'));

    await waitFor(() => {
      const tile8 = screen
        .getAllByTestId('nft-item-tile')
        .find(tile => tile.dataset.tokenId === '8');
      expect(tile8?.querySelector('[data-testid="nft-tile-name"]')).toHaveTextContent(
        'After retry',
      );
    });
    expect(mockFetchBatch).toHaveBeenCalledTimes(1);
    expect(mockFetchBatch).toHaveBeenCalledWith(CHAIN_ID, [
      { contract: CONTRACT, tokenId: '8', standard: 'erc721' },
    ]);
    expect(screen.queryByTestId('nft-tile-chip-unavailable')).not.toBeInTheDocument();
  });

  it('keeps the unavailable chip when the retry stays unavailable', async () => {
    mockFetchBatch.mockResolvedValue(new Map());
    renderSettled([item721('8')], { status: 'unavailable' });

    fireEvent.click(screen.getByTestId('nft-tile-retry'));
    await waitFor(() => {
      expect(mockFetchBatch).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByTestId('nft-tile-chip-unavailable')).toBeInTheDocument();
    expect(screen.getByTestId('nft-tile-retry')).toBeEnabled();
  });

  it('shimmers the metadata slot while the batch is in flight (ids still visible)', () => {
    mockUseNftMetadata.mockReturnValue(undefined);
    render(<NftGrid chainId={CHAIN_ID} contract={CONTRACT} items={[item721('7')]} />);

    expect(screen.getByTestId('nft-tile-id')).toHaveTextContent('#7');
    expect(screen.queryByTestId('nft-tile-chip-none')).not.toBeInTheDocument();
    expect(screen.queryByTestId('nft-tile-chip-unavailable')).not.toBeInTheDocument();
    expect(screen.queryByTestId('nft-tile-image')).not.toBeInTheDocument();
  });
});

describe('NftGrid tiles', () => {
  it('copies the token id on tile click, confirming in place (no navigation)', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    renderWithClipboard(writeText, '7', { status: 'none' });

    fireEvent.click(screen.getByTestId('nft-item-tile'));
    await screen.findByText('Copied ✓');
    expect(writeText).toHaveBeenCalledWith('7');
  });

  it('says Copy failed when the clipboard write is denied (never a false confirmation)', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('denied'));
    renderWithClipboard(writeText, '7', { status: 'none' });

    fireEvent.click(screen.getByTestId('nft-item-tile'));
    expect(await screen.findByText('Copy failed')).toBeInTheDocument();
    expect(screen.queryByText('Copied ✓')).not.toBeInTheDocument();
  });

  it('does not copy when the retry button inside the tile is clicked', () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    mockFetchBatch.mockResolvedValue(new Map());
    renderWithClipboard(writeText, '8', { status: 'unavailable' });

    fireEvent.click(screen.getByTestId('nft-tile-retry'));
    expect(writeText).not.toHaveBeenCalled();
  });

  it('renders the 1155 net amount line and the burned marker', () => {
    renderSettled([item1155('5', 40n), item1155('9', 0n, true), item1155('11', 0n)], {
      status: 'none',
    });

    expect(screen.getByTestId('nft-tile-amount')).toHaveTextContent('× 40');
    expect(screen.getByTestId('nft-tile-burned')).toHaveTextContent('burned');
    expect(screen.queryByText('× 0')).not.toBeInTheDocument();
  });
});

describe('NftGrid section chrome', () => {
  it('always carries the discovered-items cap caveat', () => {
    renderSettled([item721('7')], { status: 'none' });
    expect(screen.getByTestId('nft-items-caveat')).toHaveTextContent(
      'Showing up to 24 items discovered from scanned transfers — not the full collection supply.',
    );
  });
});
