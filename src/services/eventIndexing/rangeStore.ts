import { and, desc, eq, ne, sql } from 'drizzle-orm';
import { db } from '../../database/init';
import { indexingRanges } from '../../database/schema';
// Shared startup-reconciliation resume-hint message (util/interruptedRow).
import { INTERRUPTED_BY_RESTART_MESSAGE } from '../../util/interruptedRow';
import type { IndexingRange, RangeDirection, RangeOverlap, RangeStatus } from './types';

// ============================================
// Range-based indexing functions
// ============================================

export const getNextRangeId = async (chainId: number, address: `0x${string}`): Promise<number> => {
  const rows = await db
    .select({ maxId: sql<number>`coalesce(max(range_id), 0)` })
    .from(indexingRanges)
    .where(and(eq(indexingRanges.chainId, chainId), eq(indexingRanges.address, address)));
  return (rows[0]?.maxId ?? 0) + 1;
};

export const checkRangeOverlaps = async (
  chainId: number,
  address: `0x${string}`,
  fromBlock: bigint,
  toBlock: bigint,
  excludeRangeId?: number,
): Promise<RangeOverlap[]> => {
  const conditions = [
    eq(indexingRanges.chainId, chainId),
    eq(indexingRanges.address, address),
    sql`${indexingRanges.fromBlock} <= ${toBlock}`,
    sql`${indexingRanges.toBlock} >= ${fromBlock}`,
  ];

  if (excludeRangeId !== undefined) {
    conditions.push(ne(indexingRanges.rangeId, excludeRangeId));
  }

  const overlapping = await db
    .select()
    .from(indexingRanges)
    .where(and(...conditions));

  return overlapping.map(r => ({
    rangeId: r.rangeId,
    fromBlock: r.fromBlock,
    toBlock: r.toBlock,
    overlapStart: fromBlock > r.fromBlock ? fromBlock : r.fromBlock,
    overlapEnd: toBlock < r.toBlock ? toBlock : r.toBlock,
  }));
};

export const getIndexingRanges = async (
  chainId: number,
  address: `0x${string}`,
): Promise<IndexingRange[]> => {
  const rows = await db
    .select()
    .from(indexingRanges)
    .where(and(eq(indexingRanges.chainId, chainId), eq(indexingRanges.address, address)))
    .orderBy(desc(indexingRanges.priority), desc(indexingRanges.createdAt));

  return rows.map(r => ({
    chainId: r.chainId,
    address: r.address,
    rangeId: r.rangeId,
    fromBlock: r.fromBlock,
    toBlock: r.toBlock,
    direction: r.direction as RangeDirection,
    currentBlock: r.currentBlock,
    status: r.status as RangeStatus,
    totalEventsIndexed: r.totalEventsIndexed ?? 0,
    errorMessage: r.errorMessage,
    priority: r.priority ?? 0,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  }));
};

export const deleteIndexingRange = async (
  chainId: number,
  address: `0x${string}`,
  rangeId: number,
): Promise<{ success: boolean; error?: string }> => {
  const existing = await db
    .select()
    .from(indexingRanges)
    .where(
      and(
        eq(indexingRanges.chainId, chainId),
        eq(indexingRanges.address, address),
        eq(indexingRanges.rangeId, rangeId),
      ),
    )
    .limit(1);

  if (existing.length === 0) {
    return { success: false, error: 'Range not found' };
  }

  if (existing[0].status === 'indexing') {
    return { success: false, error: 'Cannot delete range while indexing' };
  }

  await db
    .delete(indexingRanges)
    .where(
      and(
        eq(indexingRanges.chainId, chainId),
        eq(indexingRanges.address, address),
        eq(indexingRanges.rangeId, rangeId),
      ),
    );

  return { success: true };
};

export const updateRangeStatus = async (
  chainId: number,
  address: `0x${string}`,
  rangeId: number,
  status: RangeStatus,
): Promise<{ success: boolean; error?: string }> => {
  const existing = await db
    .select()
    .from(indexingRanges)
    .where(
      and(
        eq(indexingRanges.chainId, chainId),
        eq(indexingRanges.address, address),
        eq(indexingRanges.rangeId, rangeId),
      ),
    )
    .limit(1);

  if (existing.length === 0) {
    return { success: false, error: 'Range not found' };
  }

  // External status flips must not race a live loop: a row still in
  // 'indexing' may be walked by this process (whose compare-and-set writes
  // own the row's final status) or by a peer process sharing the database
  // (the documented dual-process dev topology). Refusing keeps the CAS
  // writes authoritative; stale 'indexing' rows are reconciliation's job.
  if (existing[0].status === 'indexing') {
    return {
      success: false,
      error: 'Range is currently indexing — wait for the job to finish or pause it first',
    };
  }

  await db
    .update(indexingRanges)
    .set({ status, updatedAt: new Date() })
    .where(
      and(
        eq(indexingRanges.chainId, chainId),
        eq(indexingRanges.address, address),
        eq(indexingRanges.rangeId, rangeId),
      ),
    );

  return { success: true };
};

// Ranges left in status 'indexing' by a previous process (crash or restart)
// can never recover on their own: the in-memory job died with the process,
// resumeIndexingRange only accepts paused/error, and the range UI exposes no
// action for a range that claims to be indexing. Flip them to 'error' with a
// resume hint so the user can continue. Idempotent by construction (a second
// run after the boot sweep finds nothing active).
//
// EVERY 'indexing' row flips, regardless of updated_at: this process holds
// DuckDB's single-writer lock, so no peer can be walking a row it finds at
// boot. (The old freshness window existed for the removed Vite-bridge
// topology and only stranded rows across fast restarts.)
// AddressScanService.reconcileInterruptedAddressScans applies the same rule
// and message (util/interruptedRow).

// The reorg reconciliation sweep is deliberately NOT part of this hook: it
// costs up to one serial eth_getTransactionReceipt per pending row, so it
// runs after listen (api-app startStartupReorgSweep →
// reconcileAllReorgedEvents), never on the boot path before the listener.
export const reconcileInterruptedRanges = async (): Promise<void> => {
  await db
    .update(indexingRanges)
    .set({
      status: 'error',
      errorMessage: INTERRUPTED_BY_RESTART_MESSAGE,
      updatedAt: new Date(),
    })
    // Unconditional: DuckDB's single-writer lock means any row still
    // 'indexing' at boot was left by a process that no longer exists.
    .where(eq(indexingRanges.status, 'indexing'));
};
