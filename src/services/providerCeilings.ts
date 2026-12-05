/**
 * Persisted provider span ceilings — ONE store for every walk kind.
 *
 * Kinds:
 * - 'getLogs': the largest eth_getLogs block span a provider accepted.
 *   EventIndexingService uses it to bound each batch; TokenTransferService
 *   and ApprovalScanService seed their adaptive ladder from it and record
 *   every shrink. One learned ceiling therefore helps all three walks on
 *   the same chain (migration 0021 backfilled the legacy per-chain rows
 *   into this kind).
 * - 'balanceScan': the checkpoint stride the address deep scan last
 *   shrank to (AddressScanService).
 *
 * Semantics unchanged from the original module:
 * - load-once: the first getter seeds an in-memory map from the table
 *   (one SELECT). The load promise is cached — including a failed one —
 *   so a DB hiccup at boot cannot turn every getter into a retry loop.
 * - record: memory updates IMMEDIATELY (the walk's next sub-span must use
 *   the smaller value without a write round-trip) and the DB write is
 *   fire-and-forget; a failure warns and is dropped. The ceiling is an
 *   optimization — no walk may break because the limits table is
 *   unavailable.
 * - recover: a ceiling that only ever shrinks stays pinned to the worst
 *   provider it ever met (one transient 429 used to cap a chain forever).
 *   After a streak of consecutive successes AT the current ceiling it
 *   doubles; a rejection halves it back and resets the streak, so a
 *   fluctuating provider settles into a streak-length cycle instead of a
 *   per-batch fail→halve→grow oscillation.
 */
import { db } from '../database/init';
import { providerLimitsByKind } from '../database/schema';
// Relative path on purpose: backend service modules use relative imports.
import { createLogger } from '../server/logger';

const logger = createLogger('provider-ceilings');

export type ProviderLimitKind = 'getLogs' | 'balanceScan';

// In-memory mirror: the authoritative fast path once seeded.
const memory = new Map<string, bigint>();

// Consecutive full-ceiling successes, per (chain, kind). Process-local on
// purpose: growth is a slow optimization, and a restart re-earning the
// streak is acceptable (the persisted ceiling itself survives).
const successes = new Map<string, number>();

/** Consecutive successes at the ceiling before recovery is allowed to double it. */
export const PROVIDER_CEILING_GROWTH_STREAK = 8;
export const PROVIDER_CEILING_GROWTH_FACTOR = 2n;

// Cached load-once promise (failure included — see module doc).
let loaded: Promise<void> | null = null;

/** Test isolation: clear the in-memory mirror so a fresh load re-seeds. */
export const resetProviderCeilingsForTests = (): void => {
  memory.clear();
  successes.clear();
  loaded = null;
};

const keyOf = (chainId: number, kind: ProviderLimitKind): string => `${chainId}:${kind}`;

const loadOnce = (): Promise<void> => {
  loaded ??= (async () => {
    try {
      const rows = await db.select().from(providerLimitsByKind);
      for (const row of rows) {
        const key = keyOf(row.chainId, row.kind as ProviderLimitKind);
        // First seed wins: a walk that already shrank mid-process holds a
        // tighter (more recent) verdict than a stale persisted row.
        if (row.maxSpan != null && !memory.has(key)) {
          memory.set(key, row.maxSpan);
        }
      }
    } catch (err) {
      logger.warn({ err }, 'Failed to load provider_limits_by_kind; continuing in-memory-only');
    }
  })();
  return loaded;
};

const persist = async (chainId: number, kind: ProviderLimitKind, span: bigint): Promise<void> => {
  try {
    await db
      .insert(providerLimitsByKind)
      .values({ chainId, kind, maxSpan: span, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: [providerLimitsByKind.chainId, providerLimitsByKind.kind],
        set: { maxSpan: span, updatedAt: new Date() },
      });
  } catch (err) {
    logger.warn({ err, chainId, kind, span }, 'Failed to persist provider span ceiling');
  }
};

/** Learned max span for (chain, kind), undefined when unknown. */
export const getProviderSpanCeiling = async (
  chainId: number,
  kind: ProviderLimitKind,
): Promise<bigint | undefined> => {
  const cached = memory.get(keyOf(chainId, kind));
  if (cached !== undefined) return cached;
  await loadOnce();
  return memory.get(keyOf(chainId, kind));
};

/** Remember a provider-accepted span: memory now, DB fire-and-forget. */
export const recordProviderSpanCeiling = (
  chainId: number,
  kind: ProviderLimitKind,
  span: bigint,
): void => {
  const key = keyOf(chainId, kind);
  // A rejection proves the old target was too big: the recovery streak must
  // restart from zero before the ceiling may try to climb again.
  successes.delete(key);
  memory.set(key, span);
  void persist(chainId, kind, span);
};

/**
 * Note a provider-accepted span for (chain, kind). Growth only applies when
 * the walk actually exercised the learned ceiling (`acceptedSpan >=
 * current`); a small window or a partial tail teaches nothing. After
 * PROVIDER_CEILING_GROWTH_STREAK such successes the ceiling doubles.
 */
export const recordProviderSpanSuccess = (
  chainId: number,
  kind: ProviderLimitKind,
  acceptedSpan: bigint,
): void => {
  const key = keyOf(chainId, kind);
  const current = memory.get(key);
  if (current === undefined || acceptedSpan < current) return;
  const streak = (successes.get(key) ?? 0) + 1;
  if (streak < PROVIDER_CEILING_GROWTH_STREAK) {
    successes.set(key, streak);
    return;
  }
  const next = current * PROVIDER_CEILING_GROWTH_FACTOR;
  successes.set(key, 0);
  memory.set(key, next);
  void persist(chainId, kind, next);
  logger.info(
    { chainId, kind, from: current, to: next, streak },
    'Provider span ceiling recovered after a clean success streak',
  );
};
