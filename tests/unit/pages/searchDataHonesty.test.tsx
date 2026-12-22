import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import './helpers/topNavigationMock';
import {
  mockFetchSearch,
  mockFetchChainSearch,
  mockRecordHistory,
  mockReadRememberedChainId,
} from './helpers/home/searchMocks';
import { mockResolveEnsAddress } from './helpers/home/ensForwardMock';
import { TX_HASH, VITALIK, needsChainResponse } from './helpers/home/searchFixtures';
import { renderSearch } from './helpers/home/renderSearch';
import { ApiError } from '@/util/apiError';

const RECENT_TX = `0x${'1'.repeat(64)}`;

const suggestionsOnOwnChain = {
  found: false,
  type: 'unknown',
  query: 'hello world',
  suggestions: [
    'Latest block number: 42',
    `Latest block hash: 0x${'a'.repeat(64)}`,
    'Recent transactions:',
    RECENT_TX,
    'Enter a valid block number, transaction hash, or address',
  ],
  suggestionsChainId: 137,
};

describe('Search view failure/suggestion honesty', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockReadRememberedChainId.mockReturnValue(undefined);
  });

  it('links suggestion lines to the chain the response names, not a guessed one', async () => {
    mockFetchSearch.mockResolvedValue(suggestionsOnOwnChain);
    const { container } = renderSearch('/search?q=hello%20world');

    await waitFor(() => {
      expect(mockFetchSearch).toHaveBeenCalledWith('hello world', undefined);
    });

    const hrefs = await waitFor(() => {
      const list = [...container.querySelectorAll('a')].map(a => a.getAttribute('href') ?? '');
      expect(list.length).toBeGreaterThan(0);
      return list;
    });
    expect(hrefs).toContain('/chain/137/block/42');
    expect(hrefs).toContain(`/chain/137/tx/${RECENT_TX}`);
    expect(hrefs.every(href => !href.startsWith('/chain/1/'))).toBe(true);
    expect(screen.queryByText(/^Searched on /)).not.toBeInTheDocument();
    expect(mockRecordHistory).not.toHaveBeenCalled();
  });

  it('renders suggestions as inert text when no chain context exists at all', async () => {
    mockFetchSearch.mockResolvedValue({ ...suggestionsOnOwnChain, suggestionsChainId: undefined });
    const { container } = renderSearch('/search?q=hello%20world');

    await waitFor(() => {
      expect(screen.getByText('Latest block number: 42')).toBeInTheDocument();
    });
    expect(container.querySelectorAll('a')).toHaveLength(0);
  });

  it('attributes an unreachable backend and offers a retry that re-runs the search', async () => {
    mockFetchSearch.mockRejectedValue(new ApiError('Failed to fetch', 0));
    renderSearch('/search?q=hello%20world');

    expect(
      await screen.findByText('Search unavailable — cannot reach the explorer backend'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Failed to fetch')).not.toBeInTheDocument();

    await fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    await waitFor(() => {
      expect(mockFetchSearch).toHaveBeenCalledTimes(2);
    });
    expect(mockFetchSearch).toHaveBeenNthCalledWith(2, 'hello world', undefined);
  });

  it('keeps other request failures on their own message without a retry button', async () => {
    mockFetchSearch.mockRejectedValue(new ApiError('chain halted', 503));
    renderSearch('/search?q=hello%20world');

    expect(await screen.findByText('chain halted')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });

  it('renders the ENS no-rpc outcome honestly and without a Retry', async () => {
    mockResolveEnsAddress.mockResolvedValue({ status: 'no-rpc' });
    renderSearch('/search?q=vitalik.eth');

    expect(
      await screen.findByText(
        'ENS resolution unavailable for "vitalik.eth" — this explorer has no Ethereum RPC endpoint configured',
      ),
    ).toBeInTheDocument();
    expect(screen.queryAllByRole('button', { name: 'Retry' })).toHaveLength(0);
  });

  it('keeps the ENS RPC-failure outcome retryable', async () => {
    mockResolveEnsAddress.mockResolvedValue({ status: 'failed' });
    renderSearch('/search?q=vitalik.eth');

    expect(
      await screen.findByText(
        'ENS resolution failed for "vitalik.eth" — Ethereum RPC did not answer',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('activates a chain-picker option with Enter and searches that chain', async () => {
    mockFetchSearch.mockResolvedValue(needsChainResponse);
    mockFetchChainSearch.mockResolvedValue({
      found: true,
      type: 'transaction',
      data: { hash: TX_HASH, chainId: 1 },
      chainId: 1,
    });
    renderSearch(`/search?q=${TX_HASH}`);

    const ethereumOption = await screen.findByRole('button', { name: /Ethereum/ });
    await fireEvent.keyDown(ethereumOption, { key: 'Enter' });

    await waitFor(() => {
      expect(mockFetchChainSearch).toHaveBeenCalledWith(1, TX_HASH);
    });
    expect(await screen.findByTestId('tx-chain-1')).toBeInTheDocument();
  });

  it('activates an example badge with Space and searches its pinned chain', async () => {
    mockFetchChainSearch.mockResolvedValue({
      found: true,
      type: 'address',
      data: { address: VITALIK, chainId: 1 },
      chainId: 1,
    });
    renderSearch('/search');

    const addressBadge = await screen.findByRole('button', { name: 'Address' });
    await fireEvent.keyDown(addressBadge, { key: ' ' });

    await waitFor(() => {
      expect(mockFetchChainSearch).toHaveBeenCalledWith(1, VITALIK);
    });
    expect(await screen.findByTestId('address-chain-1')).toBeInTheDocument();
  });
});
