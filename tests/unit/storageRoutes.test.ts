// Route-level contract for GET /chains/:chainId/contracts/:address/storage/:slot
// slot-param handling. The 0x-hex branch always 400'd malformed input; the
// decimal branch previously called BigInt() outside any try, so junk like
// 'abc' or '1.5' escaped as a generic 500. Now both shapes answer the same
// 400 family, and valid input keeps the byte-identical success shape
// (decimal slots converted to their 0x-hex form). RpcManager and
// StorageLayoutService are stubbed at the module boundary — no RPC access.
import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  getClient: vi.fn(),
  getStorageLayout: vi.fn(),
  clearCache: vi.fn(),
}));

vi.mock('@/middleware/admin-token', () => ({
  requireAdminTokenIfConfigured: async (_c: unknown, next: () => Promise<void>) => {
    await next();
  },
}));

vi.mock('@/services/RpcManager', () => ({
  rpcManager: { getClient: mocks.getClient },
}));

vi.mock('@/services/StorageLayoutService', () => ({
  storageLayoutService: {
    getStorageLayout: mocks.getStorageLayout,
    clearCache: mocks.clearCache,
  },
}));

import app from '@/routes/storage';

const CHAIN_ID = 1;
const ADDRESS = '0x1234567890123456789012345678901234567890';
const BASE = `/chains/${CHAIN_ID}/contracts/${ADDRESS}/storage`;

const SLOT_ZERO = `0x${'00'.repeat(31)}00`;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getClient.mockResolvedValue({
    getStorageAt: vi.fn().mockResolvedValue(SLOT_ZERO),
  });
});

describe('GET .../storage/:slot decimal-slot validation', () => {
  it('answers 400 for a non-numeric slot instead of a generic 500', async () => {
    const res = await app.request(`${BASE}/abc`);

    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toMatchObject({ error: 'invalid_slot' });
    expect(mocks.getClient).not.toHaveBeenCalled();
  });

  it('answers 400 for a fractional slot', async () => {
    const res = await app.request(`${BASE}/1.5`);

    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toMatchObject({ error: 'invalid_slot' });
  });

  it('answers 400 for a negative slot', async () => {
    const res = await app.request(`${BASE}/-5`);

    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toMatchObject({ error: 'invalid_slot' });
  });

  it('keeps converting a valid decimal slot to its 0x-hex form and answering 200', async () => {
    const res = await app.request(`${BASE}/12`);

    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.slot).toBe('0xc');
    expect(body.value).toBe(SLOT_ZERO);
    expect(mocks.getClient).toHaveBeenCalledTimes(1);
  });

  it('keeps the 0x-hex branch behavior: valid hex passes through untouched', async () => {
    const res = await app.request(`${BASE}/0x000000000000000000000000000000000000000000000000000000000000000c`);

    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.slot).toBe(
      '0x000000000000000000000000000000000000000000000000000000000000000c',
    );
  });

  it('keeps the 0x-hex branch 400 for non-hex characters', async () => {
    const res = await app.request(`${BASE}/0xzz`);

    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toMatchObject({ error: 'invalid_slot' });
  });

  // The hex regex's `*` quantifier used to accept bare '0x' (empty hex)
  // and forward it to the RPC layer.
  it('answers 400 for bare 0x (empty hex is not a slot)', async () => {
    const res = await app.request(`${BASE}/0x`);

    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toMatchObject({ error: 'invalid_slot' });
    expect(mocks.getClient).not.toHaveBeenCalled();
  });

  // Raw BigInt() accepted '+7', ' 7' and '0X10' (prefix-prefixed forms) —
  // the junk class the canonical parseDecimalBigInt exists to reject.
  it.each(['+7', '%207', '0X10', '0b101'])(
    'answers 400 for BigInt-lenient decimal slot %s',
    async slot => {
      const res = await app.request(`${BASE}/${slot}`);

      expect(res.status).toBe(400);
      await expect(res.json()).resolves.toMatchObject({ error: 'invalid_slot' });
      expect(mocks.getClient).not.toHaveBeenCalled();
    },
  );
});

// Invariant 9: a lookup where no source answered is a failed read — the
// route answers 503, never a 404 that reads as "contract not verified".
describe('GET .../storage-layout failed-read mapping', () => {
  it('answers 503 storage_layout_lookup_failed when no source answered', async () => {
    mocks.getStorageLayout.mockResolvedValue({
      found: false,
      lookupFailed: true,
      error: 'Storage layout lookup failed',
    });

    const res = await app.request(`${BASE}-layout`);

    expect(res.status).toBe(503);
    await expect(res.json()).resolves.toMatchObject({ error: 'storage_layout_lookup_failed' });
  });

  it('keeps 404 for a not-found a source actually answered', async () => {
    mocks.getStorageLayout.mockResolvedValue({
      found: false,
      error: 'Storage layout not available for this contract',
    });

    const res = await app.request(`${BASE}-layout`);

    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toMatchObject({ error: 'storage_layout_not_found' });
  });
});
