import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  listEffective: vi.fn(),
  upsert: vi.fn(),
  remove: vi.fn(),
  clearTransactionsCache: vi.fn(),
}));

vi.mock('@/services/AddressIndexSourceService', () => ({
  addressIndexSourceService: {
    listEffective: mocks.listEffective,
    upsert: mocks.upsert,
    remove: mocks.remove,
  },
}));

vi.mock('@/services/AddressService', () => ({
  addressService: { clearTransactionsCache: mocks.clearTransactionsCache },
}));

vi.mock('@/middleware/rate-limit', () => ({
  createRateLimiter: () => async (_c: unknown, next: () => Promise<void>) => next(),
}));

import app from '@/routes/index-sources';

const SECRET_URL = 'https://indexer.example/v3/SECRET-API-KEY';
const REDACTED_URL = 'https://indexer.example/…';
const PROBE_TARGET = 'https://db.example/api';
const VALID_ADDRESS = '0x1234567890abcdef1234567890abcdef12345678';

const socketEnv = (remoteAddress: string) => ({
  incoming: {
    socket: {
      remoteAddress,
      remotePort: 51234,
      remoteFamily: remoteAddress.includes(':') ? 'IPv6' : 'IPv4',
    },
  },
});

const get = (init?: RequestInit, env?: object) => app.request('/index-sources', init, env);

const post = (body: unknown, headers: Record<string, string> = {}) =>
  app.request('/index-sources', {
    method: 'POST',
    body: typeof body === 'string' ? body : JSON.stringify(body),
    headers: { 'content-type': 'application/json', ...headers },
  });

const del = (chainId: string, headers: Record<string, string> = {}) =>
  app.request(`/index-sources/${chainId}`, { method: 'DELETE', headers });

type SourceJson = {
  chainId: number;
  host: string;
  baseUrl: string;
  urlRedacted: boolean;
  origin: string;
  updatedAt?: string;
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('ADMIN_TOKEN', '');
  vi.stubEnv('CORS_ALLOWED_ORIGINS', '');
  vi.stubEnv('FRONTEND_URL', '');
  mocks.listEffective.mockResolvedValue([
    {
      chainId: 1,
      baseUrl: SECRET_URL,
      host: 'indexer.example',
      origin: 'db',
      updatedAt: '2026-12-24T10:00:00.000Z',
    },
  ]);
  mocks.upsert.mockResolvedValue({ ok: true, action: 'created' });
  mocks.remove.mockResolvedValue({ removed: true, envManaged: false });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('GET /index-sources visibility', () => {
  it('redacts baseUrl for an untrusted reader and returns the shipped catalog', async () => {
    const res = await get();

    expect(res.status).toBe(200);
    const body = await res.json();
    const source = body.sources[0] as SourceJson;
    expect(source.baseUrl).toBe(REDACTED_URL);
    expect(source.baseUrl).not.toContain('SECRET');
    expect(source.urlRedacted).toBe(true);
    expect(source.host).toBe('indexer.example');
    expect(source.origin).toBe('db');
    expect(source.updatedAt).toBe('2026-12-24T10:00:00.000Z');
    expect(Array.isArray(body.catalog)).toBe(true);
    expect(body.catalog.length).toBeGreaterThan(0);
  });

  it('serves the full baseUrl to an Origin-less loopback caller', async () => {
    const res = await get(undefined, socketEnv('127.0.0.1'));

    expect(res.status).toBe(200);
    const source = (await res.json()).sources[0] as SourceJson;
    expect(source.baseUrl).toBe(SECRET_URL);
    expect(source.urlRedacted).toBe(false);
  });

  it('redacts for a foreign Origin even from a loopback socket', async () => {
    const res = await get(
      { headers: { origin: 'https://attacker.example' } },
      socketEnv('127.0.0.1'),
    );

    expect(res.status).toBe(200);
    const source = (await res.json()).sources[0] as SourceJson;
    expect(source.baseUrl).toBe(REDACTED_URL);
    expect(source.urlRedacted).toBe(true);
  });

  it('omits updatedAt for an env-managed source', async () => {
    mocks.listEffective.mockResolvedValue([
      { chainId: 10, baseUrl: 'https://env.example/api', host: 'env.example', origin: 'env' },
    ]);

    const res = await get();
    const body = await res.json();

    expect(body.sources[0].origin).toBe('env');
    expect('updatedAt' in body.sources[0]).toBe(false);
  });

  it('answers 500 internal_error when the effective list cannot be read', async () => {
    mocks.listEffective.mockRejectedValue(new Error('db down'));

    const res = await get();

    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe('internal_error');
  });
});

describe('POST /index-sources validation', () => {
  it('rejects missing fields with 400 missing_fields', async () => {
    for (const body of [{}, { chainId: 1 }, { url: PROBE_TARGET }]) {
      const res = await post(body);
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe('missing_fields');
    }
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it('rejects a non-number / non-integer / non-positive chainId with 400 invalid_chain_id', async () => {
    for (const chainId of ['1', 1.5, 0, -1, 2 ** 53]) {
      const res = await post({ chainId, url: PROBE_TARGET });
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe('invalid_chain_id');
    }
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it('rejects a non-string url with 400 invalid_url', async () => {
    const res = await post({ chainId: 1, url: 42 });

    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('invalid_url');
  });

  it('rejects an unparseable url and a non-http(s) scheme with 400 invalid_url', async () => {
    const unparseable = await post({ chainId: 1, url: 'not a url' });
    expect(unparseable.status).toBe(400);
    const unparseableBody = await unparseable.json();
    expect(unparseableBody.error).toBe('invalid_url');
    expect(unparseableBody.message).toBe('url must be a valid absolute URL');

    const ws = await post({ chainId: 1, url: 'ws://localhost:8545' });
    expect(ws.status).toBe(400);
    const wsBody = await ws.json();
    expect(wsBody.error).toBe('invalid_url');
    expect(wsBody.message).toBe('url must use the http or https protocol');

    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it('rejects a url with embedded credentials with 400 invalid_url', async () => {
    const res = await post({ chainId: 1, url: 'https://user:pass@indexer.example/api' });

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe('invalid_url');
    expect(body.message).toBe('url must not embed credentials');
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it('rejects an invalid probe address with 400 invalid_address', async () => {
    for (const address of ['0x123', 42, 'not-an-address']) {
      const res = await post({ chainId: 1, url: PROBE_TARGET, address });
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe('invalid_address');
    }
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it('rejects a non-JSON body with 400 invalid_json instead of 500', async () => {
    const res = await post('{not json');

    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('invalid_json');
  });
});

describe('POST /index-sources behaviour', () => {
  it('accepts a chain id that is not a built-in chain', async () => {
    const res = await post({ chainId: 999_999, url: PROBE_TARGET });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, action: 'created' });
    expect(mocks.upsert).toHaveBeenCalledWith(999_999, PROBE_TARGET, { probeAddress: undefined });
  });

  it('passes a validated probe address to the upsert (normalized to checksum form)', async () => {
    await post({ chainId: 1, url: PROBE_TARGET, address: VALID_ADDRESS });

    const [, , options] = mocks.upsert.mock.calls[0] as [number, string, { probeAddress?: string }];
    expect(options.probeAddress?.toLowerCase()).toBe(VALID_ADDRESS);
  });

  it('reports the action the service returned and clears cached address history', async () => {
    mocks.upsert.mockResolvedValue({ ok: true, action: 'replaced' });

    const res = await post({ chainId: 137, url: PROBE_TARGET });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, action: 'replaced' });
    expect(mocks.clearTransactionsCache).toHaveBeenCalledTimes(1);
  });

  it('answers 422 probe_failed with the probe reason and stores nothing', async () => {
    mocks.upsert.mockResolvedValue({ ok: false, reason: 'HTTP 503' });

    const res = await post({ chainId: 1, url: PROBE_TARGET });

    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.error).toBe('probe_failed');
    expect(body.message).toContain('HTTP 503');
    expect(mocks.clearTransactionsCache).not.toHaveBeenCalled();
  });

  it('answers 500 internal_error when the upsert throws', async () => {
    mocks.upsert.mockRejectedValue(new Error('db down'));

    const res = await post({ chainId: 1, url: PROBE_TARGET });

    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe('internal_error');
  });
});

describe('DELETE /index-sources/:chainId', () => {
  it('removes the source, clears cached history and reports success', async () => {
    const res = await del('137');

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    expect(mocks.remove).toHaveBeenCalledWith(137);
    expect(mocks.clearTransactionsCache).toHaveBeenCalledTimes(1);
  });

  it('answers 409 managed_by_env when the chain source comes from INDEXER_TX_APIS', async () => {
    mocks.remove.mockResolvedValue({ removed: false, envManaged: true });

    const res = await del('137');

    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toBe('managed_by_env');
    expect(body.message).toContain('INDEXER_TX_APIS');
    expect(mocks.clearTransactionsCache).not.toHaveBeenCalled();
  });

  it('answers 404 not_found when no source is configured for the chain', async () => {
    mocks.remove.mockResolvedValue({ removed: false, envManaged: false });

    const res = await del('137');

    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe('not_found');
  });

  it('rejects a malformed or out-of-range chainId with 400 invalid_chain_id', async () => {
    for (const raw of ['abc', '0', '-1', '1.5', '9007199254740993']) {
      const res = await del(raw);
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe('invalid_chain_id');
    }
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it('answers 500 internal_error when the removal throws', async () => {
    mocks.remove.mockRejectedValue(new Error('db down'));

    const res = await del('137');

    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe('internal_error');
  });
});

describe('admin gate when ADMIN_TOKEN is configured', () => {
  it('rejects POST without the matching x-admin-token header', async () => {
    vi.stubEnv('ADMIN_TOKEN', 'secret-token');

    const noHeader = await post({ chainId: 1, url: PROBE_TARGET });
    expect(noHeader.status).toBe(403);

    const wrong = await post({ chainId: 1, url: PROBE_TARGET }, { 'x-admin-token': 'nope' });
    expect(wrong.status).toBe(403);

    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it('accepts POST with the matching x-admin-token header', async () => {
    vi.stubEnv('ADMIN_TOKEN', 'secret-token');

    const res = await post({ chainId: 1, url: PROBE_TARGET }, { 'x-admin-token': 'secret-token' });

    expect(res.status).toBe(200);
    expect(mocks.upsert).toHaveBeenCalledTimes(1);
  });

  it('rejects DELETE without the matching x-admin-token header', async () => {
    vi.stubEnv('ADMIN_TOKEN', 'secret-token');

    const res = await del('137');

    expect(res.status).toBe(403);
    expect(mocks.remove).not.toHaveBeenCalled();
  });
});
