import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

import { clearAdminToken, setAdminToken } from '@/util/adminAuth';
import { setApiBase } from '@/util/apiBase';
import { ApiError } from '@/util/apiError';
import { allCaches, clearAllCaches } from '@/util/useQuery';
import {
  downloadLabelsCsv,
  fetchLabelsCsv,
  importLabelsCsv,
  labelsCsvFilename,
  saveAddressLabel,
  useAddressLabel,
} from '@/services/labels';

const BASE = 'http://unit.test:1';
const ADDRESS = '0xabcdef0123456789abcdef0123456789abcdef01';

function mockResponse(body: unknown, ok = true, status = ok ? 200 : 500): Response {
  return {
    ok,
    status,
    statusText: ok ? 'OK' : 'Internal Server Error',
    url: '/api/test',
    type: 'basic' as const,
    headers: new Headers(),
    text: vi.fn().mockResolvedValue(typeof body === 'string' ? body : JSON.stringify(body)),
  } as unknown as Response;
}

const sentInit = (mock: ReturnType<typeof vi.fn>): RequestInit =>
  mock.mock.calls[0][1] as RequestInit;

const clearSpy = (cacheName: string): ReturnType<typeof vi.spyOn> => {
  const entry = allCaches.find(candidate => candidate.name === cacheName);
  if (entry === undefined) throw new Error(`cache ${cacheName} is not registered`);
  return vi.spyOn(entry.cache, 'clear');
};

describe('labels service', () => {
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

  describe('useAddressLabel parsing', () => {
    it('parses pack provenance and the updated timestamp', async () => {
      fetchMock.mockResolvedValue(
        mockResponse({
          label: 'Binance 14',
          note: null,
          source: 'pack',
          updatedAt: '2026-12-24T10:00:00.000Z',
        }),
      );

      const { result } = renderHook(() => useAddressLabel(1, ADDRESS));

      await waitFor(() => expect(result.current.loading).toBe(false));
      expect(result.current.data).toEqual({
        chainId: 1,
        address: ADDRESS,
        label: 'Binance 14',
        note: null,
        source: 'pack',
        updatedAt: '2026-12-24T10:00:00.000Z',
      });
      expect(fetchMock.mock.calls[0][0]).toBe(`${BASE}/api/chains/1/labels/${ADDRESS}`);
    });

    it('coerces an unknown or missing source to user and an unparseable updatedAt to null', async () => {
      fetchMock.mockResolvedValue(
        mockResponse({ label: 'Mine', note: null, source: 'mystery', updatedAt: 'soon' }),
      );

      const { result } = renderHook(() => useAddressLabel(1, ADDRESS));

      await waitFor(() => expect(result.current.loading).toBe(false));
      expect(result.current.data?.source).toBe('user');
      expect(result.current.data?.updatedAt).toBeNull();
    });

    it('keeps the builtin source and tolerates a response without updatedAt', async () => {
      fetchMock.mockResolvedValue(
        mockResponse({ label: 'WETH', note: 'wrapped', source: 'builtin' }),
      );

      const { result } = renderHook(() => useAddressLabel(1, ADDRESS));

      await waitFor(() => expect(result.current.loading).toBe(false));
      expect(result.current.data?.source).toBe('builtin');
      expect(result.current.data?.updatedAt).toBeNull();
    });

    it('a 404 settles as no label (undefined)', async () => {
      fetchMock.mockResolvedValue(mockResponse({ message: 'not found' }, false, 404));

      const { result } = renderHook(() => useAddressLabel(1, ADDRESS));

      await waitFor(() => expect(result.current.loading).toBe(false));
      expect(result.current.data).toBeUndefined();
      expect(result.current.error).toBeUndefined();
    });
  });

  it('saveAddressLabel returns the parsed row including updatedAt', async () => {
    fetchMock.mockResolvedValue(
      mockResponse({
        label: 'Treasury',
        note: 'team',
        source: 'user',
        updatedAt: '2026-12-24T11:00:00.000Z',
      }),
    );

    const saved = await saveAddressLabel(1, ADDRESS, 'Treasury', 'team');

    expect(saved).toEqual({
      chainId: 1,
      address: ADDRESS,
      label: 'Treasury',
      note: 'team',
      source: 'user',
      updatedAt: '2026-12-24T11:00:00.000Z',
    });
    expect(sentInit(fetchMock).method).toBe('put');
  });

  describe('CSV export', () => {
    it('fetchLabelsCsv GETs raw text with the admin token and text/csv accept', async () => {
      fetchMock.mockResolvedValue(mockResponse('chainId,address,label\n1,0xabc,Test\n'));
      setAdminToken('admin-secret');

      const text = await fetchLabelsCsv();

      expect(text).toBe('chainId,address,label\n1,0xabc,Test\n');
      expect(fetchMock.mock.calls[0][0]).toBe(`${BASE}/api/labels/export`);
      const headers = new Headers(sentInit(fetchMock).headers);
      expect(sentInit(fetchMock).method).toBe('get');
      expect(headers.get('x-admin-token')).toBe('admin-secret');
      expect(headers.get('accept')).toBe('text/csv');
    });

    it('fetchLabelsCsv rejects with an ApiError on a 403', async () => {
      fetchMock.mockResolvedValue(
        mockResponse({ message: 'Invalid admin token.', code: 'forbidden' }, false, 403),
      );

      const error = (await fetchLabelsCsv().catch((e: unknown) => e)) as ApiError;

      expect(error).toBeInstanceOf(ApiError);
      expect(error.status).toBe(403);
      expect(error.message).toBe('Invalid admin token.');
    });

    it('downloadLabelsCsv saves the fetched text as labels-<date>.csv and revokes the URL', async () => {
      fetchMock.mockResolvedValue(mockResponse('chainId,address\n1,0xabc\n'));
      const createObjectURL = vi
        .spyOn(URL, 'createObjectURL')
        .mockReturnValue('blob:labels-export');
      const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
      const downloads: Array<{ href: string; download: string }> = [];
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
        this: HTMLAnchorElement,
      ) {
        downloads.push({ href: this.href, download: this.download });
      });

      await downloadLabelsCsv();

      expect(createObjectURL).toHaveBeenCalledTimes(1);
      const blob = createObjectURL.mock.calls[0][0] as Blob;
      expect(blob.type).toBe('text/csv');
      expect(await blob.text()).toBe('chainId,address\n1,0xabc\n');
      expect(downloads).toHaveLength(1);
      expect(downloads[0].download).toBe(labelsCsvFilename());
      expect(downloads[0].download).toMatch(/^labels-\d{4}-\d{2}-\d{2}\.csv$/);
      expect(downloads[0].href).toContain('blob:labels-export');
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:labels-export');
    });

    it('labelsCsvFilename formats the local date', () => {
      expect(labelsCsvFilename(new Date(2026, 11, 24, 9, 30))).toBe('labels-2026-12-24.csv');
      expect(labelsCsvFilename(new Date(2026, 0, 5, 9, 30))).toBe('labels-2026-01-05.csv');
    });
  });

  describe('CSV import', () => {
    it('importLabelsCsv POSTs the CSV text as text/csv and clears the label cache', async () => {
      fetchMock.mockResolvedValue(
        mockResponse({
          imported: 2,
          invalid: 1,
          invalidRows: [{ line: 3, reason: 'address is not a 0x-prefixed hex address' }],
        }),
      );
      setAdminToken('admin-secret');
      const labelClear = clearSpy('address-label');

      const result = await importLabelsCsv('chainId,address,label\n1,0xabc,Treasury\n');

      expect(result).toEqual({
        imported: 2,
        invalid: 1,
        invalidRows: [{ line: 3, reason: 'address is not a 0x-prefixed hex address' }],
      });
      expect(fetchMock.mock.calls[0][0]).toBe(`${BASE}/api/labels/import`);
      const init = sentInit(fetchMock);
      expect(init.method).toBe('post');
      expect(init.body).toBe('chainId,address,label\n1,0xabc,Treasury\n');
      const headers = new Headers(init.headers);
      expect(headers.get('content-type')).toBe('text/csv');
      expect(headers.get('x-admin-token')).toBe('admin-secret');
      expect(labelClear).toHaveBeenCalledTimes(1);
    });

    it('importLabelsCsv surfaces invalid_csv errors as ApiError without clearing the cache', async () => {
      fetchMock.mockResolvedValue(
        mockResponse(
          { message: 'CSV header must include chainId and address', code: 'invalid_csv' },
          false,
          400,
        ),
      );
      const labelClear = clearSpy('address-label');

      const error = (await importLabelsCsv('bad').catch((e: unknown) => e)) as ApiError;

      expect(error).toBeInstanceOf(ApiError);
      expect(error.status).toBe(400);
      expect(error.code).toBe('invalid_csv');
      expect(labelClear).not.toHaveBeenCalled();
    });
  });
});
