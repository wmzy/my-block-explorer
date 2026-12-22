import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockGet } = vi.hoisted(() => ({ mockGet: vi.fn() }));

vi.mock('@/util/http', () => ({
  get: mockGet,
  longRunningApi: {},
  withSignal: (_api: unknown, signal: AbortSignal | undefined) => signal,
}));

const ADDRESS = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

beforeEach(() => {
  vi.clearAllMocks();
  mockGet.mockResolvedValue({ transfers: [], coverage: 'partial' });
});

describe('token-transfers refresh is scoped to its own request', () => {
  it('sends refresh=1 on the request the user asked to refresh', async () => {
    const { fetchTokenTransfers, requestTokenTransfersRefresh } = await import(
      '@/services/tokenTransfers',
    );

    requestTokenTransfersRefresh(1, ADDRESS);
    await fetchTokenTransfers(1, ADDRESS, '0', 25);

    expect(mockGet).toHaveBeenCalledTimes(1);
    expect(mockGet.mock.calls[0][1]).toMatchObject({ refresh: '1' });
  });

  it('does not let an unrelated fetch consume another request\'s refresh', async () => {
    const { fetchTokenTransfers, requestTokenTransfersRefresh } = await import(
      '@/services/tokenTransfers',
    );

    requestTokenTransfersRefresh(1, ADDRESS);
    await fetchTokenTransfers(1, '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', '0', 25);
    expect(mockGet.mock.calls[0][1]).not.toMatchObject({ refresh: '1' });

    await fetchTokenTransfers(1, ADDRESS, '0', 25);
    expect(mockGet.mock.calls[1][1]).toMatchObject({ refresh: '1' });
  });

  it('scopes the latch to the widened window "Search deeper" is about to request', async () => {
    const { fetchTokenTransfers, requestTokenTransfersRefresh } = await import(
      '@/services/tokenTransfers',
    );

    requestTokenTransfersRefresh(1, ADDRESS, 4000);
    await fetchTokenTransfers(1, ADDRESS, '0', 25, 1000);
    expect(mockGet.mock.calls[0][1]).not.toMatchObject({ refresh: '1' });

    await fetchTokenTransfers(1, ADDRESS, '0', 25, 4000);
    expect(mockGet.mock.calls[1][1]).toMatchObject({ refresh: '1' });
  });

  it('scopes the latch to the scan mode, so a mode switch cannot spend it', async () => {
    const { fetchTokenTransfers, requestTokenTransfersRefresh } = await import(
      '@/services/tokenTransfers',
    );

    requestTokenTransfersRefresh(1, ADDRESS, undefined, 'token');
    await fetchTokenTransfers(1, ADDRESS, '0', 25, undefined, 'participant');
    expect(mockGet.mock.calls[0][1]).not.toMatchObject({ refresh: '1' });

    await fetchTokenTransfers(1, ADDRESS, '0', 25, undefined, 'token');
    expect(mockGet.mock.calls[1][1]).toMatchObject({ refresh: '1' });
  });

  it('consumes the latch once — a later ordinary fetch of the same request is not a refresh', async () => {
    const { fetchTokenTransfers, requestTokenTransfersRefresh } = await import(
      '@/services/tokenTransfers',
    );

    requestTokenTransfersRefresh(1, ADDRESS);
    await fetchTokenTransfers(1, ADDRESS, '0', 25);
    await fetchTokenTransfers(1, ADDRESS, '0', 25);

    expect(mockGet.mock.calls[0][1]).toMatchObject({ refresh: '1' });
    expect(mockGet.mock.calls[1][1]).not.toMatchObject({ refresh: '1' });
  });

  it('sends no refresh on ordinary fetches', async () => {
    const { fetchTokenTransfers } = await import('@/services/tokenTransfers');

    await fetchTokenTransfers(1, ADDRESS, '0', 25);
    await fetchTokenTransfers(1, ADDRESS, '25', 25);

    for (const call of mockGet.mock.calls) {
      expect(call[1]).not.toMatchObject({ refresh: '1' });
    }
  });
});
