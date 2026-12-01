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

// Pagination validation is the behavior under test; the per-client rate
// limiter wired onto the addresses route has dedicated coverage in
// rateLimit.test.ts and would collapse these bursts into its shared
// fallback bucket.
vi.mock('@/middleware/rate-limit', () => ({
  createRateLimiter: () => async (_c: unknown, next: () => Promise<void>) => next(),
}));

import addressesRoutes from '@/routes/addresses';
import { addressService } from '@/services/AddressService';

const addressesApp = new Hono();
addressesApp.route('/', addressesRoutes);

// All-digit address: viem's checksum leaves it byte-identical.
const ADDRESS = '0x1111111111111111111111111111111111111111';

beforeEach(() => {
  vi.mocked(addressService.getAddressTransactions).mockReset();
  vi.mocked(addressService.getAddressTransactions).mockResolvedValue({
    transactions: [],
    total: 0,
    method: 'binary-search',
    coverage: 'partial',
    searchWindowBlocks: 10_000_000,
  });
});

describe('GET /chains/:chainId/addresses/:address/transactions — offset/limit params', () => {
  const requestTx = (query: string) =>
    addressesApp.request(`/chains/1/addresses/${ADDRESS}/transactions${query}`);

  it('keeps the defaults (limit 20, offset 0) when params are absent', async () => {
    const res = await requestTx('');
    expect(res.status).toBe(200);
    expect(addressService.getAddressTransactions).toHaveBeenCalledWith(
      1,
      ADDRESS,
      20,
      0,
      undefined,
      // Additive balance-history option (off without ?balanceHistory=1).
      { includeBalancePoints: false },
    );
  });

  it('rejects non-numeric limit with 400 invalid_limit', async () => {
    const res = await requestTx('?limit=abc');
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: 'invalid_limit' });
    expect(addressService.getAddressTransactions).not.toHaveBeenCalled();
  });

  it('rejects non-numeric offset with 400 invalid_offset', async () => {
    const res = await requestTx('?offset=abc');
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: 'invalid_offset' });
    expect(addressService.getAddressTransactions).not.toHaveBeenCalled();
  });

  it('rejects a non-positive limit with 400 invalid_limit', async () => {
    const res = await requestTx('?limit=0');
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: 'invalid_limit' });
  });

  it('clamps oversized limits to the existing cap of 50', async () => {
    const res = await requestTx('?limit=9999&offset=2');
    expect(res.status).toBe(200);
    expect(addressService.getAddressTransactions).toHaveBeenCalledWith(
      1,
      ADDRESS,
      50,
      2,
      undefined,
      { includeBalancePoints: false },
    );
  });

  it('rejects a negative offset (address endpoints never clamp)', async () => {
    const res = await requestTx('?offset=-5&limit=10');
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: 'invalid_offset' });
  });
});
