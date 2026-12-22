import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useInjectable, useRun } from 'react-toolroom/async';

import { POLL_DISABLED_INTERVAL, useConditionalPolling } from '@/services/polledQuery';

const fetcher = vi.fn(async () => 'ok');

function useHarness(active: boolean) {
  const injectable = useInjectable(fetcher);
  useRun(injectable, []);
  useConditionalPolling(injectable, active, 1_000, []);
}

describe('POLL_DISABLED_INTERVAL', () => {
  it('is the largest delay environments accept without clamping to 1 ms', () => {
    expect(POLL_DISABLED_INTERVAL).toBe(2_147_483_000);
  });
});

describe('useConditionalPolling', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('ticks on the interval while active and stops when the condition turns off', async () => {
    const { result, rerender, unmount } = renderHook(({ active }) => useHarness(active), {
      initialProps: { active: true },
    });
    expect(result.current).toBeUndefined();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(fetcher).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });
    expect(fetcher).toHaveBeenCalledTimes(3);

    rerender({ active: false });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(fetcher).toHaveBeenCalledTimes(3);

    unmount();
  });

  it('re-arms the cadence the moment the condition flips back on', async () => {
    const { rerender, unmount } = renderHook(({ active }) => useHarness(active), {
      initialProps: { active: false },
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(fetcher).toHaveBeenCalledTimes(1);

    rerender({ active: true });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(fetcher).toHaveBeenCalledTimes(2);

    unmount();
  });
});
