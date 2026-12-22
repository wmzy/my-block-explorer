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

describe('Search view', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockReadRememberedChainId.mockReturnValue(undefined);
  });

  it('navigates a hash search straight to the entity when ?chain= context exists', async () => {
    mockFetchSearch.mockResolvedValue({
      found: true,
      type: 'transaction',
      query: TX_HASH,
      searchedChainId: 137,
      data: { hash: TX_HASH, chainId: 137 },
    });

    renderSearch(`/search?q=${TX_HASH}&chain=137`);

    await waitFor(() => {
      expect(mockFetchSearch).toHaveBeenCalledWith(TX_HASH, 137);
    });
    expect(await screen.findByTestId('tx-chain-137')).toBeInTheDocument();
    expect(screen.queryByText('Popular networks')).not.toBeInTheDocument();
    expect(mockFetchChainSearch).not.toHaveBeenCalled();
  });

  it('shows the network picker (and claims nothing) when no chain context exists', async () => {
    mockFetchSearch.mockResolvedValue(needsChainResponse);

    renderSearch(`/search?q=${TX_HASH}`);

    await waitFor(() => {
      expect(mockFetchSearch).toHaveBeenCalledWith(TX_HASH, undefined);
    });

    expect(await screen.findByText('Popular networks')).toBeInTheDocument();
    expect(screen.queryByText(/Searched on/)).not.toBeInTheDocument();
    expect(mockRecordHistory).not.toHaveBeenCalled();
  });

  it('asks for a network even when a chain is merely remembered, not declared', async () => {
    mockReadRememberedChainId.mockReturnValue(137);
    mockFetchSearch.mockResolvedValue(needsChainResponse);

    renderSearch('/search');
    const input = await screen.findByPlaceholderText('Enter address, tx hash, or block number...');
    fireEvent.change(input, { target: { value: TX_HASH } });
    fireEvent.click(screen.getByText('Search'));

    await waitFor(() => {
      expect(mockFetchSearch).toHaveBeenCalledWith(TX_HASH, undefined);
    });
    expect(await screen.findByText('Popular networks')).toBeInTheDocument();
    expect(mockRecordHistory).not.toHaveBeenCalled();
  });

  it('fills the box with the query an example search runs', async () => {
    mockFetchChainSearch.mockResolvedValue({
      found: false,
      type: 'address',
      query: VITALIK,
    });

    renderSearch('/search');
    const input = await screen.findByPlaceholderText('Enter address, tx hash, or block number...');

    fireEvent.click(screen.getByText('Address'));

    expect(input).toHaveValue(VITALIK);
    await waitFor(() => expect(mockFetchChainSearch).toHaveBeenCalledWith(1, VITALIK));
  });

  it('offers ENS destinations and records history only for the one opened', async () => {
    mockResolveEnsAddress.mockResolvedValue({ status: 'resolved', address: VITALIK });

    renderSearch('/search?q=vitalik.eth&chain=137');

    expect(await screen.findByText(/Resolved vitalik\.eth → .* on Ethereum/)).toBeInTheDocument();
    expect(screen.getByText('Open on Ethereum')).toBeInTheDocument();
    expect(screen.getByText('on Polygon')).toBeInTheDocument();
    expect(mockRecordHistory).not.toHaveBeenCalled();
    expect(screen.queryByTestId(/address-chain-/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('on Polygon'));
    expect(mockRecordHistory).toHaveBeenCalledWith('vitalik.eth', 137);
    expect(await screen.findByTestId('address-chain-137')).toBeInTheDocument();
  });

  it('opens the primary ENS destination on Ethereum (the resolution chain)', async () => {
    mockResolveEnsAddress.mockResolvedValue({ status: 'resolved', address: VITALIK });

    renderSearch('/search?q=vitalik.eth&chain=137');

    fireEvent.click(await screen.findByText('Open on Ethereum'));

    expect(mockRecordHistory).toHaveBeenCalledWith('vitalik.eth', 1);
    expect(await screen.findByTestId('address-chain-1')).toBeInTheDocument();
  });

  it('offers no alternate ENS destination when the search ran on mainnet', async () => {
    mockResolveEnsAddress.mockResolvedValue({ status: 'resolved', address: VITALIK });

    renderSearch('/search?q=vitalik.eth&chain=1');

    expect(await screen.findByText('Open on Ethereum')).toBeInTheDocument();
    expect(screen.queryByText('on Ethereum')).not.toBeInTheDocument();
  });

  it('never records an unregistered ENS name', async () => {
    mockResolveEnsAddress.mockResolvedValue({ status: 'not-found' });

    renderSearch('/search?q=nosuchname.eth&chain=137');

    expect(
      await screen.findByText('ENS name "nosuchname.eth" not found (checked on Ethereum)'),
    ).toBeInTheDocument();
    expect(mockRecordHistory).not.toHaveBeenCalled();
    expect(screen.queryByTestId(/address-chain-/)).not.toBeInTheDocument();
  });

  it('offers Try another network after a hash miss on a ?chain= context', async () => {
    mockFetchSearch.mockResolvedValueOnce({
      found: false,
      type: 'transaction',
      query: TX_HASH,
      searchedChainId: 137,
    });

    renderSearch(`/search?q=${TX_HASH}&chain=137`);

    expect(await screen.findByText(/No results found/)).toBeInTheDocument();
    const tryAnother = await screen.findByText('Try another network');
    expect(tryAnother).toBeInTheDocument();

    mockFetchSearch.mockResolvedValueOnce(needsChainResponse);
    fireEvent.click(tryAnother);

    await waitFor(() => {
      expect(mockFetchSearch).toHaveBeenLastCalledWith(TX_HASH, undefined);
    });
    expect(await screen.findByText('Popular networks')).toBeInTheDocument();
    expect(screen.queryByText('Searched on Polygon')).not.toBeInTheDocument();
  });

  it('names the failed lookups when the response is degraded', async () => {
    mockFetchSearch.mockResolvedValueOnce({
      found: false,
      type: 'transaction',
      query: TX_HASH,
      searchedChainId: 137,
      degraded: true,
      degradedReasons: ['transaction-lookup-failed', 'block-lookup-failed'],
    });

    renderSearch(`/search?q=${TX_HASH}&chain=137`);

    expect(
      await screen.findByText(/a data source errored \(transaction lookup, block lookup\)/),
    ).toBeInTheDocument();
    expect(screen.getByText('Retry')).toBeInTheDocument();
    expect(screen.queryByText(/No results found/)).not.toBeInTheDocument();
    expect(screen.getByText('Try another network')).toBeInTheDocument();
  });

  it('claims the picked chain and records history only after the picker search returns', async () => {
    mockFetchSearch.mockResolvedValue(needsChainResponse);
    mockFetchChainSearch.mockRejectedValueOnce(new Error('backend unreachable'));

    renderSearch(`/search?q=${TX_HASH}`);
    fireEvent.click(await screen.findByText('Polygon'));

    expect(await screen.findByText(/backend unreachable/)).toBeInTheDocument();
    expect(screen.queryByText(/Searched on/)).not.toBeInTheDocument();
    expect(mockRecordHistory).not.toHaveBeenCalled();
  });

  it('offers a Retry when the picked-chain search comes back degraded', async () => {
    mockFetchSearch.mockResolvedValue(needsChainResponse);
    mockFetchChainSearch
      .mockResolvedValueOnce({
        found: false,
        type: 'transaction',
        query: TX_HASH,
        degraded: true,
        degradedReasons: ['transaction-lookup-failed'],
      })
      .mockResolvedValueOnce({
        found: true,
        type: 'transaction',
        chainId: 137,
        data: { hash: TX_HASH, chainId: 137 },
      });

    renderSearch(`/search?q=${TX_HASH}`);
    fireEvent.click(await screen.findByText('Polygon'));

    expect(
      await screen.findByText(/a data source errored \(transaction lookup\)/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/No results found/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByTestId('tx-chain-137')).toBeInTheDocument();
    expect(mockFetchChainSearch).toHaveBeenCalledTimes(2);
  });

  it('records the picked chain once its search lands and navigates to the entity', async () => {
    mockFetchSearch.mockResolvedValue(needsChainResponse);
    mockFetchChainSearch.mockResolvedValueOnce({
      found: true,
      type: 'transaction',
      chainId: 137,
      data: { hash: TX_HASH, chainId: 137 },
    });

    renderSearch(`/search?q=${TX_HASH}`);
    fireEvent.click(await screen.findByText('Polygon'));

    expect(await screen.findByTestId('tx-chain-137')).toBeInTheDocument();
    expect(mockRecordHistory).toHaveBeenCalledWith(TX_HASH, 137);
  });

  it('filters the picker by native symbol and explains unmatched networks', async () => {
    mockFetchSearch.mockResolvedValue(needsChainResponse);

    renderSearch(`/search?q=${TX_HASH}`);
    await screen.findByText('Popular networks');

    const filter = screen.getByPlaceholderText('Filter networks by name, ID, or symbol...');
    fireEvent.change(filter, { target: { value: 'matic' } });

    expect(screen.getByText('Polygon')).toBeInTheDocument();
    expect(screen.queryByText('Ethereum')).not.toBeInTheDocument();

    fireEvent.change(filter, { target: { value: 'zzz' } });
    expect(await screen.findByText(/open them directly at \/chain\//)).toBeInTheDocument();
  });

  it('re-runs the search when ?q= changes while the view is mounted', async () => {
    mockFetchSearch.mockImplementation(async (q: string, chainId?: number) => ({
      found: false,
      type: 'text',
      query: q,
      searchedChainId: chainId,
    }));

    renderSearch('/search?q=uniswap', ['/search?q=chainlink&chain=1']);

    expect(await screen.findByText('No results found for "uniswap"')).toBeInTheDocument();
    expect(mockFetchSearch).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByText('go:/search?q=chainlink&chain=1'));

    expect(await screen.findByText('No results found for "chainlink"')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Enter address, tx hash, or block number...')).toHaveValue(
      'chainlink',
    );
    await waitFor(() => {
      expect(mockFetchSearch).toHaveBeenLastCalledWith('chainlink', 1);
    });
    expect(await screen.findByText('Searched on Ethereum')).toBeInTheDocument();
    expect(mockFetchSearch).toHaveBeenCalledTimes(2);
  });

  it('re-runs the same query unscoped when ?chain= is dropped (Choose a network)', async () => {
    mockFetchSearch.mockImplementation(async (q: string, chainId?: number) =>
      chainId === 137
        ? { found: false, type: 'transaction', query: q, searchedChainId: 137 }
        : needsChainResponse,
    );

    renderSearch(`/search?q=${TX_HASH}&chain=137`, [`/search?q=${TX_HASH}`]);

    expect(await screen.findByText(/No results found/)).toBeInTheDocument();

    fireEvent.click(screen.getByText(`go:/search?q=${TX_HASH}`));

    await waitFor(() => {
      expect(mockFetchSearch).toHaveBeenLastCalledWith(TX_HASH, undefined);
    });
    expect(await screen.findByText('Popular networks')).toBeInTheDocument();
  });
});
