import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import type { MetadataPackInstallResponse, MetadataPacksResponse } from '@/types/metadata';
import { clearAdminToken, setAdminToken } from '@/util/adminAuth';
import { setApiBase } from '@/util/apiBase';
import { ApiError } from '@/util/apiError';
import { allCaches, clearAllCaches } from '@/util/useQuery';
import {
  fetchMetadataPacks,
  installMetadataPack,
  isPackInstalled,
  removeMetadataPack,
} from '@/services/metadataPacks';

const BASE = 'http://unit.test:1';

const PACKS: MetadataPacksResponse = {
  packs: [
    {
      id: 'token-logos',
      name: 'Token logos',
      description: 'logos',
      source: 'Trust Wallet',
      sourceUrl: 'https://github.com/trustwallet/assets',
      license: 'MIT',
      notes: 'notes',
      datasets: [{ label: 'ethereum tokenlist.json', chainId: 1, url: 'https://example.test/a' }],
      installed: true,
      installedAt: '2026-12-24T10:00:00.000Z',
      updatedAt: '2026-12-24T10:00:00.000Z',
      itemCount: 42,
      inCatalog: true,
    },
  ],
};

const INSTALL_RESULT: MetadataPackInstallResponse = {
  pack: { ...PACKS.packs[0], itemCount: 42 },
  accepted: 42,
  skipped: 3,
  datasets: [{ label: 'ethereum tokenlist.json', accepted: 42, skipped: 3 }],
  durationMs: 1200,
};

function mockResponse(body: unknown, ok = true, status = ok ? 200 : 500): Response {
  return {
    ok,
    status,
    statusText: ok ? 'OK' : 'Internal Server Error',
    url: '/api/test',
    type: 'basic' as const,
    headers: new Headers(),
    text: vi.fn().mockResolvedValue(JSON.stringify(body)),
  } as unknown as Response;
}

const sentInit = (mock: ReturnType<typeof vi.fn>): RequestInit =>
  mock.mock.calls[0][1] as RequestInit;

const cacheClearSpies = () => {
  const clear = (name: string) => {
    const entry = allCaches.find(candidate => candidate.name === name);
    if (entry === undefined) throw new Error(`cache ${name} is not registered`);
    return vi.spyOn(entry.cache, 'clear');
  };
  return {
    packs: clear('metadata-packs'),
    labels: clear('address-label'),
    addressInfo: clear('addresses-info'),
  };
};

describe('metadata packs service', () => {
  let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;

  beforeEach(() => {
    clearAllCaches();
    vi.clearAllMocks();
    fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
    setApiBase(BASE);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    clearAdminToken();
    clearAllCaches();
    setApiBase('');
  });

  it('fetchMetadataPacks reads GET /api/metadata-packs', async () => {
    fetchMock.mockResolvedValue(mockResponse(PACKS));

    const result = await fetchMetadataPacks();

    expect(result).toEqual(PACKS);
    expect(fetchMock.mock.calls[0][0]).toBe(`${BASE}/api/metadata-packs`);
    expect(sentInit(fetchMock).method).toBe('get');
  });

  it('fetchMetadataPacks rejects a malformed payload as ApiError', async () => {
    fetchMock.mockResolvedValue(mockResponse({ packs: 'nope' }));

    const error = (await fetchMetadataPacks().catch((e: unknown) => e)) as ApiError;

    expect(error).toBeInstanceOf(ApiError);
    expect(error.message).toBe('Malformed metadata packs response');
  });

  it('isPackInstalled is true only for an installed pack in the response', () => {
    expect(isPackInstalled(PACKS, 'token-logos')).toBe(true);
    expect(isPackInstalled(PACKS, 'public-labels')).toBe(false);
    expect(isPackInstalled(undefined, 'token-logos')).toBe(false);
    expect(
      isPackInstalled({ packs: [{ ...PACKS.packs[0], installed: false }] }, 'token-logos'),
    ).toBe(false);
  });

  it('installMetadataPack POSTs to the pack install route with the admin token and clears dependent caches', async () => {
    fetchMock.mockResolvedValue(mockResponse(INSTALL_RESULT));
    setAdminToken('admin-secret');
    const spies = cacheClearSpies();

    const result = await installMetadataPack('token-logos');

    expect(result).toEqual(INSTALL_RESULT);
    expect(fetchMock.mock.calls[0][0]).toBe(`${BASE}/api/metadata-packs/token-logos/install`);
    const init = sentInit(fetchMock);
    expect(init.method).toBe('post');
    expect(new Headers(init.headers).get('x-admin-token')).toBe('admin-secret');
    expect(spies.packs).toHaveBeenCalledTimes(1);
    expect(spies.labels).toHaveBeenCalledTimes(1);
    expect(spies.addressInfo).toHaveBeenCalledTimes(1);
  });

  it('installMetadataPack encodes the pack id and surfaces backend errors without clearing caches', async () => {
    fetchMock.mockResolvedValue(
      mockResponse({ message: 'Unknown metadata pack', code: 'pack_not_found' }, false, 404),
    );
    const spies = cacheClearSpies();

    const error = await installMetadataPack('no/such').catch((e: unknown) => e);

    expect(fetchMock.mock.calls[0][0]).toBe(`${BASE}/api/metadata-packs/no%2Fsuch/install`);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(404);
    expect((error as ApiError).code).toBe('pack_not_found');
    expect(spies.packs).not.toHaveBeenCalled();
  });

  it('removeMetadataPack DELETEs the pack and clears dependent caches', async () => {
    fetchMock.mockResolvedValue(mockResponse(''));
    setAdminToken('admin-secret');
    const spies = cacheClearSpies();

    await removeMetadataPack('public-labels');

    expect(fetchMock.mock.calls[0][0]).toBe(`${BASE}/api/metadata-packs/public-labels`);
    const init = sentInit(fetchMock);
    expect(init.method).toBe('delete');
    expect(new Headers(init.headers).get('x-admin-token')).toBe('admin-secret');
    expect(spies.packs).toHaveBeenCalledTimes(1);
    expect(spies.labels).toHaveBeenCalledTimes(1);
    expect(spies.addressInfo).toHaveBeenCalledTimes(1);
  });

  it('removeMetadataPack surfaces a 409/404 failure without clearing caches', async () => {
    fetchMock.mockResolvedValue(
      mockResponse({ message: 'Pack is not installed', code: 'pack_not_installed' }, false, 404),
    );
    const spies = cacheClearSpies();

    const error = (await removeMetadataPack('public-labels').catch((e: unknown) => e)) as ApiError;

    expect(error).toBeInstanceOf(ApiError);
    expect(error.code).toBe('pack_not_installed');
    expect(spies.packs).not.toHaveBeenCalled();
  });
});
