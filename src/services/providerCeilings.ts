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
 */
import { db } from '../database/init';
import { providerLimitsByKind } from '../database/schema';
// Relative path on purpose: backend service modules use relative imports.
import { createLogger } from '../server/logger';

const logger = createLogger('provider-ceilings');

export type ProviderLimitKind = 'getLogs' | 'balanceScan';

// In-memory mirror: the authoritative fast path once seeded.
const memory = new Map<string, bigint>();

// Cached load-once promise (failure included — see module doc).
let loaded: Promise<void> | null = null;

/** Test isolation: clear the in-memory mirror so a fresh load re-seeds. */
export const resetProviderCeilingsForTests = (): void => {
  memory.clear();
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
  memory.set(keyOf(chainId, kind), span);
  void persist(chainId, kind, span);
};
