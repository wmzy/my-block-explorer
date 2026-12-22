import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  reconcileRanges: vi.fn().mockResolvedValue(undefined),
  reconcileScans: vi.fn().mockResolvedValue(undefined),
  reconcileReorgs: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/database/init', async importOriginal => {
  const actual = await importOriginal<typeof import('@/database/init')>();
  return {
    ...actual,
    db: {
      select: vi.fn(() => ({ from: vi.fn().mockResolvedValue([]) })),
    },
  };
});

vi.mock('@/services/EventIndexingService', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/EventIndexingService')>();
  return {
    ...actual,
    reconcileInterruptedRanges: mocks.reconcileRanges,
    reconcileAllReorgedEvents: mocks.reconcileReorgs,
  };
});

vi.mock('@/services/AddressScanService', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/AddressScanService')>();
  return { ...actual, reconcileInterruptedAddressScans: mocks.reconcileScans };
});

const { reconcileStartupState, startStartupReorgSweep } = await import('@/api-app');

beforeEach(() => {
  vi.clearAllMocks();
});

describe('reconcileStartupState', () => {
  it('is not triggered by importing api-app (dev-bridge boots stay DB-free)', () => {
    expect(mocks.reconcileRanges).not.toHaveBeenCalled();
    expect(mocks.reconcileScans).not.toHaveBeenCalled();
    expect(mocks.reconcileReorgs).not.toHaveBeenCalled();
  });

  it('runs both reconcilers on each call', async () => {
    await reconcileStartupState();

    expect(mocks.reconcileRanges).toHaveBeenCalledTimes(1);
    expect(mocks.reconcileScans).toHaveBeenCalledTimes(1);
  });

  it('starts both reconcilers in parallel and awaits them', async () => {
    let resolveRanges!: () => void;
    mocks.reconcileRanges.mockReturnValueOnce(
      new Promise<void>(resolve => {
        resolveRanges = resolve;
      }),
    );

    let settled = false;
    const done = reconcileStartupState().then(() => {
      settled = true;
    });

    expect(mocks.reconcileRanges).toHaveBeenCalled();
    expect(mocks.reconcileScans).toHaveBeenCalled();

    await Promise.resolve();
    await Promise.resolve();
    expect(settled).toBe(false);

    resolveRanges();
    await done;
    expect(settled).toBe(true);
  });

  it('swallows a reconciler failure so boot is never blocked', async () => {
    mocks.reconcileRanges.mockRejectedValueOnce(new Error('db locked'));

    await expect(reconcileStartupState()).resolves.toBeUndefined();
    expect(mocks.reconcileScans).toHaveBeenCalledTimes(1);
  });
});

describe('startStartupReorgSweep', () => {
  it('runs the receipt sweep on each call', async () => {
    await startStartupReorgSweep();

    expect(mocks.reconcileReorgs).toHaveBeenCalledTimes(1);
  });

  it('never rejects — a provider failure is logged, not thrown at the listener', async () => {
    mocks.reconcileReorgs.mockRejectedValueOnce(new Error('rpc unreachable'));

    await expect(startStartupReorgSweep()).resolves.toBeUndefined();
  });
});
