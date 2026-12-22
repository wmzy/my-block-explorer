import { and, desc, eq, ne, sql } from 'drizzle-orm';
import { db } from '../../database/init';
import { indexingRanges } from '../../database/schema';
import { INTERRUPTED_BY_RESTART_MESSAGE } from '../../util/interruptedRow';
import type { IndexingRange, RangeDirection, RangeOverlap, RangeStatus } from '@/types/indexingRange';

export const rangeKeyCondition = (
  chainId: number,
  address: `0x${string}`,
  rangeId: number,
) =>
  and(
    eq(indexingRanges.chainId, chainId),
    eq(indexingRanges.address, address),
    eq(indexingRanges.rangeId, rangeId),
  );

export const findIndexingRange = async (
  chainId: number,
  address: `0x${string}`,
  rangeId: number,
): Promise<typeof indexingRanges.$inferSelect | undefined> =>
  (await db.select().from(indexingRanges).where(rangeKeyCondition(chainId, address, rangeId)).limit(1))[0];

const toIndexingRange = (r: typeof indexingRanges.$inferSelect): IndexingRange => ({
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
});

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

  return rows.map(toIndexingRange);
};

// Loads a range for a status change, refusing unknown rows and rows mid-walk.
const loadMutableRange = async (
  chainId: number,
  address: `0x${string}`,
  rangeId: number,
  indexingError: string,
): Promise<{ error: string } | { range: typeof indexingRanges.$inferSelect }> => {
  const existing = await findIndexingRange(chainId, address, rangeId);
  if (!existing) return { error: 'Range not found' };
  if (existing.status === 'indexing') return { error: indexingError };
  return { range: existing };
};

export const deleteIndexingRange = async (
  chainId: number,
  address: `0x${string}`,
  rangeId: number,
): Promise<{ success: boolean; error?: string }> => {
  const loaded = await loadMutableRange(
    chainId,
    address,
    rangeId,
    'Cannot delete range while indexing',
  );
  if ('error' in loaded) return { success: false, error: loaded.error };

  await db.delete(indexingRanges).where(rangeKeyCondition(chainId, address, rangeId));

  return { success: true };
};

export const updateRangeStatus = async (
  chainId: number,
  address: `0x${string}`,
  rangeId: number,
  status: RangeStatus,
): Promise<{ success: boolean; error?: string }> => {
  const loaded = await loadMutableRange(
    chainId,
    address,
    rangeId,
    'Range is currently indexing — wait for the job to finish or pause it first',
  );
  if ('error' in loaded) return { success: false, error: loaded.error };

  await db
    .update(indexingRanges)
    .set({ status, updatedAt: new Date() })
    .where(rangeKeyCondition(chainId, address, rangeId));

  return { success: true };
};

// Unconditional: this process holds DuckDB's single-writer lock, so any row still
// 'indexing' at boot was left by a process that no longer exists.
export const reconcileInterruptedRanges = async (): Promise<void> => {
  await db
    .update(indexingRanges)
    .set({
      status: 'error',
      errorMessage: INTERRUPTED_BY_RESTART_MESSAGE,
      updatedAt: new Date(),
    })
    .where(eq(indexingRanges.status, 'indexing'));
};
