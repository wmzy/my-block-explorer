import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockGet } = vi.hoisted(() => ({ mockGet: vi.fn() }));

vi.mock('@/util/http', () => ({
  api: { apiChain: true },
  get: mockGet,
  withSignal: (o: unknown, signal?: AbortSignal) => ({ ...(o as object), signal }),
}));

import { fetchContractDirectory, CONTRACT_DIRECTORY_PAGE_SIZE } from '@/services/contractDirectory';

beforeEach(() => {
  vi.clearAllMocks();
  mockGet.mockResolvedValue(undefined);
});

describe('fetchContractDirectory', () => {
  it('maps flat args onto q/offset/limit params with the signal on the client', async () => {
    await fetchContractDirectory(1, 'uni', 50);

    expect(mockGet).toHaveBeenCalledTimes(1);
    const [url, params, client] = mockGet.mock.calls[0];
    expect(url).toBe('/api/chains/1/contracts');
    expect(params).toEqual({
      q: 'uni',
      offset: 50,
      limit: CONTRACT_DIRECTORY_PAGE_SIZE,
    });
    expect(client).toEqual({ apiChain: true });
  });

  it('trims the filter and drops it when empty, defaults offset', async () => {
    await fetchContractDirectory(137, '  uni  ', undefined);
    expect(mockGet.mock.calls[0][1]).toEqual({
      q: 'uni',
      offset: undefined,
      limit: CONTRACT_DIRECTORY_PAGE_SIZE,
    });
    expect(mockGet.mock.calls[0][0]).toBe('/api/chains/137/contracts');

    await fetchContractDirectory(137, '   ');
    expect(mockGet.mock.calls[1][1]).toEqual({
      q: undefined,
      offset: undefined,
      limit: CONTRACT_DIRECTORY_PAGE_SIZE,
    });
  });

  it('resolves undefined without a request for non-positive chain ids', async () => {
    await expect(fetchContractDirectory(0, 'uni', 0)).resolves.toBeUndefined();
    expect(mockGet).not.toHaveBeenCalled();
  });
});
