// Browse-cache retention: the `blocks` / `transactions` tables are a
// READ-THROUGH CACHE (the API's block/tx reads and search resolve through
// them), not a block mirror. Before this module they grew forever — every
// browsed block, resolved hash and scan hit added rows with no eviction and
// no user-facing clear, so a "lightweight local tool" slowly accumulated a
// chain-mirror-sized DuckDB.
//
// Policy: per-chain row caps, pruned oldest-first on write (every 128th
// write, so the common read costs nothing). Ties at the cutoff may leave a
// few extra rows — a cache may keep more, never serve wrong data. Block and
// transaction rows are immutable at their identity (number/hash), so
// deleting the oldest is safe: they refetch on demand.
//
// Reorg note: these rows are NOT finalized-event rows; a reorged block row
// is corrected only when revisited (upsert on (chainId, number)). That is
// why the dev-chain reset flow clears this cache with the immutable ones.
import { and, count, desc, eq, lt } from 'drizzle-orm';
import { db, sqlCountTotal } from '../database/init';
import { blocks, transactions } from '../database/schema';
import { createLogger } from '../server/logger';

const logger = createLogger('browse-cache');

/** The handle a chain-scoped clear runs on: the module db, or a caller's transaction. */
type BrowseCacheExecutor = Pick<typeof db, 'select' | 'delete'>;

/** Per-chain caps. Sized for months of interactive browsing, not a mirror. */
export const MAX_CACHED_BLOCKS_PER_CHAIN = 20_000;
export const MAX_CACHED_TRANSACTIONS_PER_CHAIN = 50_000;

// The prune runs after this many cache writes for a chain. Read-heavy
// browsing writes once per cache-miss block/tx, so this keeps the check off
// the hot path without letting a scan overshoot the caps by more than a
// couple of batches.
const PRUNE_EVERY_WRITES = 128;

const writesSincePrune = new Map<number, number>();

const pruneChain = async (chainId: number): Promise<void> => {
  // Oldest block = the row at OFFSET cap when ordered newest-first; one past
  // the cap. Deleting strictly below it preserves exactly the newest cap.
  const blockCutoffRows = await db
    .select({ number: blocks.number })
    .from(blocks)
    .where(eq(blocks.chainId, chainId))
    .orderBy(desc(blocks.number))
    .limit(1)
    .offset(MAX_CACHED_BLOCKS_PER_CHAIN);
  const blockCutoff = blockCutoffRows[0]?.number;
  if (blockCutoff !== undefined) {
    await db
      .delete(blocks)
      .where(and(eq(blocks.chainId, chainId), lt(blocks.number, blockCutoff)));
  }

  // Transactions are ordered by their block number (the cache's natural
  // age); pending txs carry a NULL block number and are left alone — they
  // either get mined (and then have one) or expire from the caller side.
  const txCutoffRows = await db
    .select({ blockNumber: transactions.blockNumber })
    .from(transactions)
    .where(eq(transactions.chainId, chainId))
    .orderBy(desc(transactions.blockNumber))
    .limit(1)
    .offset(MAX_CACHED_TRANSACTIONS_PER_CHAIN);
  const txCutoff = txCutoffRows[0]?.blockNumber;
  if (txCutoff !== undefined && txCutoff !== null) {
    await db
      .delete(transactions)
      .where(
        and(eq(transactions.chainId, chainId), lt(transactions.blockNumber, txCutoff)),
      );
  }
};

/**
 * Write-path hook (fire-and-forget): prune a chain's browse cache once per
 * PRUNE_EVERY_WRITES cache writes. Prune failures are logged, never thrown —
 * retention is an optimization, the read answer stands either way.
 */
export function maybePruneBrowseCache(chainId: number): void {
  const next = (writesSincePrune.get(chainId) ?? 0) + 1;
  if (next < PRUNE_EVERY_WRITES) {
    writesSincePrune.set(chainId, next);
    return;
  }
  writesSincePrune.set(chainId, 0);
  void pruneChain(chainId).catch(error => {
    logger.warn({ err: error, chainId }, 'Browse-cache prune failed');
  });
}

/** Exact counts, for the tests and the clear response. */
export async function browseCacheCounts(
  chainId: number,
  executor: BrowseCacheExecutor = db,
): Promise<{ blocks: number; transactions: number }> {
  const blockRows = await executor
    .select({ value: count() })
    .from(blocks)
    .where(eq(blocks.chainId, chainId));
  const txRows = await executor
    .select({ value: count() })
    .from(transactions)
    .where(eq(transactions.chainId, chainId));
  return { blocks: sqlCountTotal(blockRows), transactions: sqlCountTotal(txRows) };
}

export type ClearedBrowseCacheCounts = { blocks: number; transactions: number };

/**
 * Delete this chain's browse-cache rows, reporting counts taken immediately
 * before each delete (the local DuckDB is single-writer, so the pair cannot
 * be skewed by a concurrent writer).
 */
export async function clearBrowseCache(
  chainId: number,
  // DuckDB transactions are per-connection: a caller that wants this clear to
  // be atomic with its own deletes passes its transaction handle.
  executor: BrowseCacheExecutor = db,
): Promise<ClearedBrowseCacheCounts> {
  const before = await browseCacheCounts(chainId, executor);
  await executor.delete(blocks).where(eq(blocks.chainId, chainId));
  await executor.delete(transactions).where(eq(transactions.chainId, chainId));
  writesSincePrune.delete(chainId);
  return before;
}
