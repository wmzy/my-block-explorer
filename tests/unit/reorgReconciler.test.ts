// Reorg reconciler lifecycle: a periodic, single-flight pass that never
// stacks slow receipt sweeps and stops cleanly (waiting for an in-flight
// pass) before DuckDB closes.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const mocks = vi.hoisted(() => ({ reconcile: vi.fn() }));

vi.mock('@/services/EventIndexingService', () => ({
  reconcileAllReorgedEvents: mocks.reconcile,
}));
vi.mock('@/server/logger', () => ({
  createLogger: () => ({ warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() }),
}));

import {
  REORG_RECONCILE_INTERVAL_MS,
  startReorgReconciler,
  stopReorgReconciler,
} from '@/services/reorgReconciler';

beforeEach(() => {
  vi.useFakeTimers();
  mocks.reconcile.mockReset().mockResolvedValue(undefined);
});

afterEach(async () => {
  await stopReorgReconciler();
  vi.useRealTimers();
});

describe('reorg reconciler', () => {
  it('runs a pass per interval and stops on stop (idempotent start)', async () => {
    startReorgReconciler(1000);
    startReorgReconciler(1000);

    await vi.advanceTimersByTimeAsync(1000);
    expect(mocks.reconcile).toHaveBeenCalledTimes(1);

    await stopReorgReconciler();
    await vi.advanceTimersByTimeAsync(5000);
    expect(mocks.reconcile).toHaveBeenCalledTimes(1);
  });

  it('defaults to the documented interval', async () => {
    startReorgReconciler();
    await vi.advanceTimersByTimeAsync(REORG_RECONCILE_INTERVAL_MS - 1);
    expect(mocks.reconcile).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(mocks.reconcile).toHaveBeenCalledTimes(1);
  });

  it('single-flight: a pending pass is not stacked by later ticks', async () => {
    let resolvePass!: () => void;
    mocks.reconcile.mockReturnValue(
      new Promise<void>(resolve => {
        resolvePass = resolve;
      }),
    );
    startReorgReconciler(1000);

    await vi.advanceTimersByTimeAsync(3000);
    expect(mocks.reconcile).toHaveBeenCalledTimes(1);

    resolvePass();
    // stop awaits the in-flight pass before resolving.
    await stopReorgReconciler();
    expect(mocks.reconcile).toHaveBeenCalledTimes(1);
  });

  it('a rejected pass is logged, not rethrown into the timer', async () => {
    mocks.reconcile.mockRejectedValue(new Error('db hiccup'));
    startReorgReconciler(1000);

    await vi.advanceTimersByTimeAsync(1000);

    // The next tick still runs: the rejection did not kill the interval.
    mocks.reconcile.mockResolvedValue(undefined);
    await vi.advanceTimersByTimeAsync(1000);
    expect(mocks.reconcile).toHaveBeenCalledTimes(2);
  });
});
