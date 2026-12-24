import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Hono } from 'hono';
import metadataPacksRoutes from '@/routes/metadata-packs';
import {
  MetadataPackDownloadError,
  MetadataPackNotInstalledError,
  MetadataPackNotFoundError,
  MetadataPackParseError,
  metadataPackService,
} from '@/services/MetadataPackService';
import type { MetadataPackInstallResponse, MetadataPackStatus } from '@/types/metadata';
import { resetRateLimiterState } from '@/middleware/rate-limit';

const app = new Hono();
app.route('/api', metadataPacksRoutes);

const request = (path: string, init?: RequestInit) => app.request(path, init);

const TOKEN_ADDRESS = `0x${'ab'.repeat(20)}`;
const TOKEN_ADDRESS_UPPER = `0x${'AB'.repeat(20)}`;
const LOGO_BYTES = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const makePack = (overrides: Partial<MetadataPackStatus> = {}): MetadataPackStatus => ({
  id: 'token-logos',
  name: 'Token logos',
  description: 'Address → logo image URL index',
  source: 'Trust Wallet assets',
  sourceUrl: 'https://github.com/trustwallet/assets',
  license: 'MIT',
  licenseUrl: 'https://github.com/trustwallet/assets/blob/master/LICENSE',
  notes: '',
  datasets: [
    {
      label: 'ethereum tokenlist.json',
      chainId: 1,
      url: 'https://example.test/eth-tokenlist.json',
    },
  ],
  installed: true,
  installedAt: '2026-12-24T00:00:00.000Z',
  updatedAt: '2026-12-24T00:00:00.000Z',
  itemCount: 3,
  inCatalog: true,
  ...overrides,
});

beforeEach(() => {
  vi.restoreAllMocks();
  resetRateLimiterState();
  delete process.env.ADMIN_TOKEN;
});

afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.ADMIN_TOKEN;
});

describe('GET /api/metadata-packs', () => {
  it('serves the catalog status list no-store', async () => {
    const listing = [makePack(), makePack({ id: 'public-labels', name: 'Public labels' })];
    const spy = vi.spyOn(metadataPackService, 'listPacks').mockResolvedValue(listing);

    const res = await request('/api/metadata-packs');
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    await expect(res.json()).resolves.toEqual({ packs: listing });
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('answers 500 internal_error when listing fails', async () => {
    vi.spyOn(metadataPackService, 'listPacks').mockRejectedValue(new Error('db down'));

    const res = await request('/api/metadata-packs');
    expect(res.status).toBe(500);
    const body = (await res.json()) as { error: string; statusCode: number; timestamp: string };
    expect(body.error).toBe('internal_error');
    expect(body.statusCode).toBe(500);
    expect(typeof body.timestamp).toBe('string');
  });

  it('throttles the eleventh rapid list with 429', async () => {
    vi.spyOn(metadataPackService, 'listPacks').mockResolvedValue([]);
    for (let i = 0; i < 10; i++) {
      expect((await request('/api/metadata-packs')).status).toBe(200);
    }
    const eleventh = await request('/api/metadata-packs');
    expect(eleventh.status).toBe(429);
    await expect(eleventh.json()).resolves.toMatchObject({ error: 'rate_limited' });
  });
});

describe('POST /api/metadata-packs/:packId/install', () => {
  const installResult = (): MetadataPackInstallResponse => ({
    pack: makePack(),
    accepted: 5,
    skipped: 2,
    datasets: [{ label: 'ethereum tokenlist.json', accepted: 5, skipped: 2 }],
    durationMs: 42,
  });

  it('installs the pack and returns the response no-store', async () => {
    const result = installResult();
    const spy = vi.spyOn(metadataPackService, 'installPack').mockResolvedValue(result);

    const res = await request('/api/metadata-packs/token-logos/install', { method: 'POST' });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    await expect(res.json()).resolves.toEqual(result);
    expect(spy).toHaveBeenCalledWith('token-logos');
  });

  it('maps an unknown pack id to 404 pack_not_found', async () => {
    vi.spyOn(metadataPackService, 'installPack').mockRejectedValue(
      new MetadataPackNotFoundError('not-a-pack'),
    );

    const res = await request('/api/metadata-packs/not-a-pack/install', { method: 'POST' });
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toMatchObject({
      error: 'pack_not_found',
      statusCode: 404,
    });
  });

  it('maps a download failure to 502 pack_download_failed', async () => {
    vi.spyOn(metadataPackService, 'installPack').mockRejectedValue(
      new MetadataPackDownloadError('accounts.csv', 'HTTP 500 Internal Server Error'),
    );

    const res = await request('/api/metadata-packs/public-labels/install', { method: 'POST' });
    expect(res.status).toBe(502);
    await expect(res.json()).resolves.toMatchObject({
      error: 'pack_download_failed',
      statusCode: 502,
      message: 'Pack download failed: accounts.csv: HTTP 500 Internal Server Error',
    });
  });

  it('maps a parse failure to 502 pack_parse_failed', async () => {
    vi.spyOn(metadataPackService, 'installPack').mockRejectedValue(
      new MetadataPackParseError(
        'Pack parse failed: accounts.csv: missing required column(s): nameTag',
      ),
    );

    const res = await request('/api/metadata-packs/public-labels/install', { method: 'POST' });
    expect(res.status).toBe(502);
    await expect(res.json()).resolves.toMatchObject({
      error: 'pack_parse_failed',
      statusCode: 502,
    });
  });

  it('maps any other failure to 500 internal_error', async () => {
    vi.spyOn(metadataPackService, 'installPack').mockRejectedValue(new Error('transaction failed'));

    const res = await request('/api/metadata-packs/token-logos/install', { method: 'POST' });
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toMatchObject({ error: 'internal_error', statusCode: 500 });
  });

  it('enforces the admin gate when ADMIN_TOKEN is configured', async () => {
    process.env.ADMIN_TOKEN = 'secret';
    const spy = vi.spyOn(metadataPackService, 'installPack').mockResolvedValue(installResult());

    const denied = await request('/api/metadata-packs/token-logos/install', { method: 'POST' });
    expect(denied.status).toBe(403);
    expect(spy).not.toHaveBeenCalled();

    const allowed = await request('/api/metadata-packs/token-logos/install', {
      method: 'POST',
      headers: { 'x-admin-token': 'secret' },
    });
    expect(allowed.status).toBe(200);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('throttles a second rapid install with 429 (burst 1)', async () => {
    const spy = vi.spyOn(metadataPackService, 'installPack').mockResolvedValue(installResult());

    expect(
      (await request('/api/metadata-packs/token-logos/install', { method: 'POST' })).status,
    ).toBe(200);
    const second = await request('/api/metadata-packs/token-logos/install', { method: 'POST' });
    expect(second.status).toBe(429);
    await expect(second.json()).resolves.toMatchObject({ error: 'rate_limited' });
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe('DELETE /api/metadata-packs/:packId', () => {
  it('removes the pack and answers 204 with an empty body', async () => {
    const spy = vi.spyOn(metadataPackService, 'removePack').mockResolvedValue(undefined);

    const res = await request('/api/metadata-packs/public-labels', { method: 'DELETE' });
    expect(res.status).toBe(204);
    expect(await res.text()).toBe('');
    expect(spy).toHaveBeenCalledWith('public-labels');
  });

  it('maps an unknown pack id to 404 pack_not_found', async () => {
    vi.spyOn(metadataPackService, 'removePack').mockRejectedValue(
      new MetadataPackNotFoundError('not-a-pack'),
    );

    const res = await request('/api/metadata-packs/not-a-pack', { method: 'DELETE' });
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toMatchObject({ error: 'pack_not_found' });
  });

  it('maps a pack that is not installed to 404 pack_not_installed', async () => {
    vi.spyOn(metadataPackService, 'removePack').mockRejectedValue(
      new MetadataPackNotInstalledError('phishing-addresses'),
    );

    const res = await request('/api/metadata-packs/phishing-addresses', { method: 'DELETE' });
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toMatchObject({ error: 'pack_not_installed' });
  });

  it('maps any other failure to 500 internal_error', async () => {
    vi.spyOn(metadataPackService, 'removePack').mockRejectedValue(new Error('db down'));

    const res = await request('/api/metadata-packs/token-logos', { method: 'DELETE' });
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toMatchObject({ error: 'internal_error' });
  });

  it('enforces the admin gate when ADMIN_TOKEN is configured', async () => {
    process.env.ADMIN_TOKEN = 'secret';
    const spy = vi.spyOn(metadataPackService, 'removePack').mockResolvedValue(undefined);

    const denied = await request('/api/metadata-packs/token-logos', { method: 'DELETE' });
    expect(denied.status).toBe(403);
    expect(spy).not.toHaveBeenCalled();

    const allowed = await request('/api/metadata-packs/token-logos', {
      method: 'DELETE',
      headers: { 'x-admin-token': 'secret' },
    });
    expect(allowed.status).toBe(204);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('throttles the third rapid delete with 429 (burst 2)', async () => {
    vi.spyOn(metadataPackService, 'removePack').mockResolvedValue(undefined);

    expect((await request('/api/metadata-packs/token-logos', { method: 'DELETE' })).status).toBe(
      204,
    );
    expect((await request('/api/metadata-packs/token-logos', { method: 'DELETE' })).status).toBe(
      204,
    );
    const third = await request('/api/metadata-packs/token-logos', { method: 'DELETE' });
    expect(third.status).toBe(429);
    await expect(third.json()).resolves.toMatchObject({ error: 'rate_limited' });
  });
});

describe('GET /api/chains/:chainId/tokens/:address/logo', () => {
  it('serves the logo bytes with the safety and caching headers', async () => {
    const spy = vi.spyOn(metadataPackService, 'resolveTokenLogo').mockResolvedValue({
      bytes: LOGO_BYTES,
      contentType: 'image/png',
    });

    const res = await request(`/api/chains/1/tokens/${TOKEN_ADDRESS_UPPER}/logo`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('cache-control')).toBe('public, max-age=3600');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('content-security-policy')).toBe(
      `default-src 'none'; frame-ancestors 'none'`,
    );
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(LOGO_BYTES);
    expect(spy).toHaveBeenCalledWith(1, TOKEN_ADDRESS);
  });

  it('answers 404 logo_not_found when no logo resolves', async () => {
    const spy = vi.spyOn(metadataPackService, 'resolveTokenLogo').mockResolvedValue(null);

    const res = await request(`/api/chains/1/tokens/${TOKEN_ADDRESS}/logo`);
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toMatchObject({ error: 'logo_not_found' });
    expect(spy).toHaveBeenCalledWith(1, TOKEN_ADDRESS);
  });

  it('rejects a malformed address or unsupported chain with 400 before resolving', async () => {
    const spy = vi.spyOn(metadataPackService, 'resolveTokenLogo');

    const badAddress = await request('/api/chains/1/tokens/0xzz/logo');
    expect(badAddress.status).toBe(400);
    await expect(badAddress.json()).resolves.toMatchObject({ error: 'invalid_request' });

    const badChain = await request(`/api/chains/999999/tokens/${TOKEN_ADDRESS}/logo`);
    expect(badChain.status).toBe(400);
    await expect(badChain.json()).resolves.toMatchObject({ error: 'invalid_request' });
    expect(spy).not.toHaveBeenCalled();
  });

  it('maps a lookup failure to 500 internal_error', async () => {
    vi.spyOn(metadataPackService, 'resolveTokenLogo').mockRejectedValue(new Error('db down'));

    const res = await request(`/api/chains/1/tokens/${TOKEN_ADDRESS}/logo`);
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toMatchObject({ error: 'internal_error' });
  });

  it('throttles the thirty-first rapid logo request with 429 (burst 30)', async () => {
    vi.spyOn(metadataPackService, 'resolveTokenLogo').mockResolvedValue(null);
    for (let i = 0; i < 30; i++) {
      expect((await request(`/api/chains/1/tokens/${TOKEN_ADDRESS}/logo`)).status).toBe(404);
    }
    const thirtyFirst = await request(`/api/chains/1/tokens/${TOKEN_ADDRESS}/logo`);
    expect(thirtyFirst.status).toBe(429);
    await expect(thirtyFirst.json()).resolves.toMatchObject({ error: 'rate_limited' });
  });
});
