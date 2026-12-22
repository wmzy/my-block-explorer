import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

import { clearAllCaches } from '@/util/useQuery';
import { useTransactionByHash } from '@/services/chainRpc';

const mockGetTransactionByHash = vi.fn<(...args: unknown[]) => Promise<unknown>>();

vi.mock('@/util/blockRpcData', async importOriginal => {
  const actual = await importOriginal<typeof import('@/util/blockRpcData')>();
  return {
    ...actual,
    getTransactionByHash: (...args: unknown[]) => mockGetTransactionByHash(...args),
  };
});

const TX_HASH = '0xabc0000000000000000000000000000000000000000000000000000000000def';

const pendingTx = { hash: TX_HASH, status: -1 };
const confirmedTx = { hash: TX_HASH, status: 1, gasUsed: '21000' };

describe('useTransactionByHash pending polling', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    clearAllCaches();
    mockGetTransactionByHash.mockReset().mockResolvedValue(pendingTx);
  });

  afterEach(() => {
    clearAllCaches();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('polls while pending and stops once the receipt lands', async () => {
    const { result } = renderHook(() => useTransactionByHash(1, TX_HASH));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(mockGetTransactionByHash).toHaveBeenCalledTimes(1);
    expect(result.current.data).toMatchObject({ status: -1 });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(6_000);
    });
    expect(mockGetTransactionByHash).toHaveBeenCalledTimes(2);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(6_000);
    });
    expect(mockGetTransactionByHash).toHaveBeenCalledTimes(3);

    mockGetTransactionByHash.mockResolvedValue(confirmedTx);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(6_000);
    });
    expect(result.current.data).toMatchObject({ status: 1, gasUsed: '21000' });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(mockGetTransactionByHash).toHaveBeenCalledTimes(4);
  });

  it('never polls a transaction that already has a receipt', async () => {
    mockGetTransactionByHash.mockResolvedValue(confirmedTx);
    renderHook(() => useTransactionByHash(1, TX_HASH));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(mockGetTransactionByHash).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(mockGetTransactionByHash).toHaveBeenCalledTimes(1);
  });

  it('skips ticks while the tab is hidden and resumes when visible', async () => {
    renderHook(() => useTransactionByHash(1, TX_HASH));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(mockGetTransactionByHash).toHaveBeenCalledTimes(1);

    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(mockGetTransactionByHash).toHaveBeenCalledTimes(1);

    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(6_000);
    });
    expect(mockGetTransactionByHash).toHaveBeenCalledTimes(2);
  });
});
