/**
 * providerCeilings (services/providerCeilings.ts): persisted per-chain
 * eth_getLogs span ceilings with an in-memory fast path. Pins the load /
 * record / persist contract and the DB-failure degrade:
 * - load is lazy and cached ONCE per process (failure included — a DB
 *   hiccup at boot must not turn every getter into a retry loop),
 * - record updates memory immediately (the walk's next sub-span uses the
 *   smaller ceiling without waiting for a write round-trip) and persists
 *   fire-and-forget,
 * - no DB failure ever rejects into the caller — indexing must not break
 *   because a limits table is unavailable.
 *
 * The db seam is the module's only DB dependency, faked here with the
 * same chainable-builder shape the real drizzle db exposes.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const fake = vi.hoisted(() => ({
  // Rows a select of provider_limits_by_kind_by_kind resolves with.
  rows: [] as Array<{ chainId: number; kind: string; maxSpan: bigint; updatedAt: Date }>,
  selectCount: 0,
  selectError: null as Error | null,
  // Upserts recorded by the insert builder (values + onConflict set).
  persists: [] as Array<{ values: Record<string, unknown>; set: Record<string, unknown> }>,
  insertError: null as Error | null,
}));

const logMocks = vi.hoisted(() => ({
  warn: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  debug: vi.fn(),
}));

vi.mock('@/server/logger', () => ({
  createLogger: () => logMocks,
}));

vi.mock('@/database/drizzle', () => {
  // No table-identity checks: the service touches only provider_limits_by_kind,
  // and importing the schema module inside the factory would freeze the
  // FIRST module-registry instance while vi.resetModules hands the
  // service a fresh one (identity mismatch, flaky by test order).
  const selectBuilder = () => ({
    from: () => ({
      then: (res: unknown, rej: unknown) => {
        fake.selectCount += 1;
        const settled = fake.selectError
          ? Promise.reject(fake.selectError)
          : Promise.resolve([...fake.rows]);
        return settled.then(res as never, rej as never);
      },
    }),
  });

  const insertBuilder = () => {
    let lastValues: Record<string, unknown> | undefined;
    const b: Record<string, unknown> = {
      values: (v: Record<string, unknown>) => {
        lastValues = v;
        return b;
      },
      onConflictDoUpdate: (args: { target: unknown; set: Record<string, unknown> }) => {
        fake.persists.push({ values: lastValues!, set: args.set });
        return b;
      },
      then: (res: unknown, rej: unknown) => {
        const settled = fake.insertError
          ? Promise.reject(fake.insertError)
          : Promise.resolve([]);
        return settled.then(res as never, rej as never);
      },
    };
    return b;
  };

  return {
    db: {
      select: () => selectBuilder(),
      insert: () => insertBuilder(),
    },
  };
});

// Module-level state (the memory map + cached load promise) must be fresh
// per test: reset the registry and import the service dynamically.
const freshService = async () => {
  vi.resetModules();
  return import('@/services/providerCeilings');
};

beforeEach(() => {
  fake.rows = [];
  fake.selectCount = 0;
  fake.selectError = null;
  fake.persists = [];
  fake.insertError = null;
  logMocks.warn.mockClear();
});

describe('getProviderSpanCeiling', () => {
  it('seeds every kind from provider_limits_by_kind, then caches the load', async () => {
    fake.rows = [
      { chainId: 1, kind: 'getLogs', maxSpan: 500n, updatedAt: new Date() },
      { chainId: 1, kind: 'balanceScan', maxSpan: 1_000n, updatedAt: new Date() },
      { chainId: 10, kind: 'getLogs', maxSpan: 2_000n, updatedAt: new Date() },
    ];
    const { getProviderSpanCeiling } = await freshService();

    expect(await getProviderSpanCeiling(1, 'getLogs')).toBe(500n);
    expect(await getProviderSpanCeiling(1, 'balanceScan')).toBe(1_000n);
    expect(await getProviderSpanCeiling(10, 'getLogs')).toBe(2_000n);
    expect(await getProviderSpanCeiling(99, 'getLogs')).toBeUndefined();
    // One lazy load served every getter — no per-get SELECT.
    expect(fake.selectCount).toBe(1);
    await getProviderSpanCeiling(1, 'getLogs');
    expect(fake.selectCount).toBe(1);
  });

  it('degrades to in-memory-only when the load fails, warning once', async () => {
    fake.selectError = new Error('DuckDB file locked');
    const { getProviderSpanCeiling, recordProviderSpanCeiling } = await freshService();

    await expect(getProviderSpanCeiling(1, 'getLogs')).resolves.toBeUndefined();
    expect(logMocks.warn).toHaveBeenCalledTimes(1);

    // Memory still works after the failed load, and the cached failure is
    // not retried on later getters.
    recordProviderSpanCeiling(1, 'getLogs', 250n);
    await expect(getProviderSpanCeiling(1, 'getLogs')).resolves.toBe(250n);
    expect(fake.selectCount).toBe(1);
  });
});

describe('recordProviderSpanCeiling', () => {
  it('updates memory immediately and persists fire-and-forget via upsert', async () => {
    const { getProviderSpanCeiling, recordProviderSpanCeiling } = await freshService();

    recordProviderSpanCeiling(1, 'balanceScan', 250n);

    // Memory is synchronous: even before any await, the getter (which
    // short-circuits on the memory hit) sees the new ceiling.
    await expect(getProviderSpanCeiling(1, 'balanceScan')).resolves.toBe(250n);
    // The record did not trigger a load — memory answered first.
    expect(fake.selectCount).toBe(0);

    await vi.waitFor(() => expect(fake.persists).toHaveLength(1));
    expect(fake.persists[0]?.values).toMatchObject({
      chainId: 1,
      kind: 'balanceScan',
      maxSpan: 250n,
    });
    expect(fake.persists[0]?.set).toMatchObject({ maxSpan: 250n });
  });

  it('doubles the ceiling after a clean success streak and persists it', async () => {
    fake.rows = [{ chainId: 1, kind: 'getLogs', maxSpan: 100n, updatedAt: new Date() }];
    const {
      getProviderSpanCeiling,
      recordProviderSpanSuccess,
      PROVIDER_CEILING_GROWTH_STREAK,
    } = await freshService();
    await getProviderSpanCeiling(1, 'getLogs');

    for (let i = 0; i < PROVIDER_CEILING_GROWTH_STREAK - 1; i += 1) {
      recordProviderSpanSuccess(1, 'getLogs', 100n);
    }
    await expect(getProviderSpanCeiling(1, 'getLogs')).resolves.toBe(100n);

    recordProviderSpanSuccess(1, 'getLogs', 100n);
    await expect(getProviderSpanCeiling(1, 'getLogs')).resolves.toBe(200n);
    await vi.waitFor(() => expect(fake.persists.at(-1)?.set).toMatchObject({ maxSpan: 200n }));
  });

  it('ignores successes below the ceiling (partial window) and unknown ceilings', async () => {
    const {
      getProviderSpanCeiling,
      recordProviderSpanCeiling,
      recordProviderSpanSuccess,
      PROVIDER_CEILING_GROWTH_STREAK,
    } = await freshService();

    // Unknown ceiling: nothing learned, nothing to grow.
    for (let i = 0; i < PROVIDER_CEILING_GROWTH_STREAK; i += 1) {
      recordProviderSpanSuccess(1, 'getLogs', 100n);
    }
    await expect(getProviderSpanCeiling(1, 'getLogs')).resolves.toBeUndefined();

    // Learned ceiling 100: successes at 50 never count toward growth.
    recordProviderSpanCeiling(1, 'getLogs', 100n);
    for (let i = 0; i < PROVIDER_CEILING_GROWTH_STREAK * 2; i += 1) {
      recordProviderSpanSuccess(1, 'getLogs', 50n);
    }
    await expect(getProviderSpanCeiling(1, 'getLogs')).resolves.toBe(100n);
  });

  it('a rejection resets the streak before recovery can climb again', async () => {
    fake.rows = [{ chainId: 1, kind: 'getLogs', maxSpan: 100n, updatedAt: new Date() }];
    const {
      getProviderSpanCeiling,
      recordProviderSpanCeiling,
      recordProviderSpanSuccess,
      PROVIDER_CEILING_GROWTH_STREAK,
    } = await freshService();
    await getProviderSpanCeiling(1, 'getLogs');

    // Almost a full streak, then one rejection at the same ceiling.
    for (let i = 0; i < PROVIDER_CEILING_GROWTH_STREAK - 1; i += 1) {
      recordProviderSpanSuccess(1, 'getLogs', 100n);
    }
    recordProviderSpanCeiling(1, 'getLogs', 50n);

    // A fresh near-streak at the NEW ceiling must not add to the old one.
    for (let i = 0; i < PROVIDER_CEILING_GROWTH_STREAK - 1; i += 1) {
      recordProviderSpanSuccess(1, 'getLogs', 50n);
    }
    await expect(getProviderSpanCeiling(1, 'getLogs')).resolves.toBe(50n);

    recordProviderSpanSuccess(1, 'getLogs', 50n);
    await expect(getProviderSpanCeiling(1, 'getLogs')).resolves.toBe(100n);
  });

  it('a persist failure warns and never rejects into the caller', async () => {
    fake.insertError = new Error('disk full');
    const { recordProviderSpanCeiling, getProviderSpanCeiling } = await freshService();

    recordProviderSpanCeiling(1, 'getLogs', 125n);

    await vi.waitFor(() => expect(logMocks.warn).toHaveBeenCalledTimes(1));
    // The ceiling stays usable in memory — persistence is an optimization.
    await expect(getProviderSpanCeiling(1, 'getLogs')).resolves.toBe(125n);
  });
});
