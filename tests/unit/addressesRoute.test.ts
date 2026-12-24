import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Hono } from 'hono';

vi.mock('@/services/AddressService', () => ({
  addressService: {
    getAddressInfo: vi.fn(),
    getPersistentAddressData: vi.fn(),
    getAddressTransactions: vi.fn(),
    clearTransactionsCache: vi.fn(),
  },
}));

vi.mock('@/middleware/rate-limit', () => ({
  createRateLimiter: () => async (_c: unknown, next: () => Promise<void>) => next(),
}));

import addressesRoutes from '@/routes/addresses';
import { addressService } from '@/services/AddressService';
import type { AddressTransactionsResult } from '@/services/AddressService';

const ROUTE_ADDRESS = '0x1111111111111111111111111111111111111111';

const app = new Hono();
app.route('/', addressesRoutes);

const mockTxResult = (): AddressTransactionsResult => ({
  transactions: [],
  total: 0,
  method: 'binary-search',
  coverage: 'partial',
  searchWindowBlocks: 10_000_000,
});

const requestTx = (query: string) =>
  app.request(`/chains/1/addresses/${ROUTE_ADDRESS}/transactions${query}`);

describe('GET /chains/:chainId/addresses/:address/transactions — window param', () => {
  beforeEach(() => {
    vi.mocked(addressService.getAddressTransactions).mockReset();
    vi.mocked(addressService.getAddressTransactions).mockResolvedValue(mockTxResult());
  });

  it('passes a numeric window through to the service and echoes it', async () => {
    const res = await requestTx('?window=10000000');

    expect(res.status).toBe(200);
    expect(addressService.getAddressTransactions).toHaveBeenCalledWith(
      1,
      ROUTE_ADDRESS,
      20,
      0,
      10_000_000,
      { includeBalancePoints: false },
    );
    const body = await res.json();
    expect(body.searchWindowBlocks).toBe(10_000_000);
    expect(body.coverage).toBe('partial');
  });

  it('ignores a non-numeric window (service gets undefined)', async () => {
    await requestTx('?window=abc');

    expect(addressService.getAddressTransactions).toHaveBeenCalledWith(
      1,
      ROUTE_ADDRESS,
      20,
      0,
      undefined,
      { includeBalancePoints: false },
    );
  });

  it('ignores partially numeric and empty window values', async () => {
    await requestTx('?window=12abc');
    expect(addressService.getAddressTransactions).toHaveBeenLastCalledWith(
      1,
      ROUTE_ADDRESS,
      20,
      0,
      undefined,
      { includeBalancePoints: false },
    );

    await requestTx('?window=');
    expect(addressService.getAddressTransactions).toHaveBeenLastCalledWith(
      1,
      ROUTE_ADDRESS,
      20,
      0,
      undefined,
      { includeBalancePoints: false },
    );
  });

  it('degrades out-of-range windows to the default instead of forwarding them', async () => {
    await requestTx('?window=0');
    expect(addressService.getAddressTransactions).toHaveBeenLastCalledWith(
      1,
      ROUTE_ADDRESS,
      20,
      0,
      undefined,
      { includeBalancePoints: false },
    );

    await requestTx('?window=50000001');
    expect(addressService.getAddressTransactions).toHaveBeenLastCalledWith(
      1,
      ROUTE_ADDRESS,
      20,
      0,
      undefined,
      { includeBalancePoints: false },
    );
  });

  it('forwards the 50,000,000 upper bound unchanged', async () => {
    await requestTx('?window=50000000');

    expect(addressService.getAddressTransactions).toHaveBeenCalledWith(
      1,
      ROUTE_ADDRESS,
      20,
      0,
      50_000_000,
      { includeBalancePoints: false },
    );
  });

  it('forwards window together with offset/limit pagination', async () => {
    await requestTx('?offset=10&limit=10&window=5000000');

    expect(addressService.getAddressTransactions).toHaveBeenCalledWith(
      1,
      ROUTE_ADDRESS,
      10,
      10,
      5_000_000,
      { includeBalancePoints: false },
    );
  });

  it('omits window from the response payload when the service has none', async () => {
    vi.mocked(addressService.getAddressTransactions).mockResolvedValue({
      transactions: [],
      total: 0,
      method: 'binary-search',
      coverage: 'partial',
      reason: 'no-outgoing-transactions',
    });

    const res = await requestTx('');
    const body = await res.json();

    expect(body.searchWindowBlocks).toBeUndefined();
    expect(body.reason).toBe('no-outgoing-transactions');
    expect(body.total).toBe(0);
  });
});

describe('GET /chains/:chainId/addresses/:address/transactions — index source markers', () => {
  beforeEach(() => {
    vi.mocked(addressService.getAddressTransactions).mockReset();
  });

  it('forwards source and indexerFallback from the service result', async () => {
    vi.mocked(addressService.getAddressTransactions).mockResolvedValue({
      ...mockTxResult(),
      method: 'indexed',
      source: { kind: 'indexer', host: 'indexer.example' },
      indexerFallback: { host: 'indexer.example' },
    });

    const res = await requestTx('');

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.source).toEqual({ kind: 'indexer', host: 'indexer.example' });
    expect(body.indexerFallback).toEqual({ host: 'indexer.example' });
  });

  it('omits both markers when the service result carries neither', async () => {
    vi.mocked(addressService.getAddressTransactions).mockResolvedValue(mockTxResult());

    const body = await (await requestTx('')).json();

    expect('source' in body).toBe(false);
    expect('indexerFallback' in body).toBe(false);
  });
});
