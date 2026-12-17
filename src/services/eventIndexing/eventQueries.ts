import { and, count, desc, eq, gte, lte, sql } from 'drizzle-orm';
import { db, sqlCountTotal } from '../../database/init';
import { contractEvents, indexingRanges } from '../../database/schema';
import { rpcManager } from '../RpcManager';
import { withTimeoutOrNull } from '../../util/withTimeout';
import {
  buildEventFilterConditions,
  type EventArgFilters,
  type EventTopicFilters,
} from './eventFilters';
import type { RangeStatus } from './types';

// Distinct event count for a block range (chainId, contract, from..to
// inclusive) — the honest basis for a range's totalEventsIndexed.
// insertEvents reports attempted rows even when the upsert conflicted, so an
// accumulated counter would double-count events that overlap/catchup re-walks
// re-inserted; a COUNT over the stored table cannot.
export const countRangeEvents = async (
  chainId: number,
  address: `0x${string}`,
  fromBlock: bigint,
  toBlock: bigint,
): Promise<number> => {
  const rows = await db
    .select({ value: count() })
    .from(contractEvents)
    .where(
      and(
        eq(contractEvents.chainId, chainId),
        eq(contractEvents.contractAddress, address),
        gte(contractEvents.blockNumber, fromBlock <= toBlock ? fromBlock : toBlock),
        lte(contractEvents.blockNumber, fromBlock <= toBlock ? toBlock : fromBlock),
      ),
    );
  return sqlCountTotal(rows);
};

type RangeSummary = {
  rangeId: number;
  fromBlock: number;
  toBlock: number;
  currentBlock: number | null;
  status: RangeStatus;
  progress: number;
};

/**
 * Blocks of one range actually indexed, from the walked checkpoint.
 *
 * The walk persists the LAST block a batch covered (batchTo going forward,
 * batchFrom going backward), so the count is INCLUSIVE of `currentBlock`
 * and direction-aware — the same shape as the frontend's coveredBlocksOf
 * and EventStatistics' coverage union. The old
 * `currentBlock - fromBlock` undercounted one block per range (a
 * checkpoint at block 0 counted nothing at all), which fed both the
 * per-range percentage and the aggregate indexed-block total.
 *
 * Clipped into the range bounds: an aborted forward walk persists a
 * checkpoint already stepped past the end bound.
 */
const walkedBlockCount = (range: {
  fromBlock: unknown;
  toBlock: unknown;
  currentBlock: bigint | null;
  direction: string;
}): number => {
  if (range.currentBlock === null) return 0;
  const from = Number(range.fromBlock);
  const to = Number(range.toBlock);
  const current = Math.min(Math.max(Number(range.currentBlock), from), to);
  const covered = range.direction === 'backward' ? to - current + 1 : current - from + 1;
  return Math.max(0, covered);
};

export const getIndexingStatus = async (
  chainId: number,
  address: `0x${string}`,
): Promise<{
  chainId: number;
  contractAddress: string;
  status: string;
  creationBlock: number;
  lastIndexedBlock: number;
  latestBlock: number;
  lastFinalizedBlock: number;
  totalEventsIndexed: number;
  eventTypes: string[];
  errorMessage?: string;
  totalRanges: number;
  completedRanges: number;
  pendingRanges: number;
  indexingRanges: number;
  pausedRanges: number;
  errorRanges: number;
  totalProgress: number;
  ranges: RangeSummary[];
}> => {
  let latestBlock = 0;
  try {
    // One shared 10s budget covers client creation AND the head read
    // (the hand-rolled twin races below shared a single deadline); a
    // timeout is a missing value, so latestBlock simply stays 0.
    const blockNumber = await withTimeoutOrNull(
      (async () => {
        const client = await rpcManager.getClient(chainId);
        return client.getBlockNumber();
      })(),
      10_000,
    );
    if (blockNumber !== null) latestBlock = Number(blockNumber);
  } catch {
    // ignore
  }

  // Query actual event count and types from contract_events table
  const [eventTypeRows, countResult] = await Promise.all([
    db
      .select({ eventName: contractEvents.eventName })
      .from(contractEvents)
      .where(and(eq(contractEvents.chainId, chainId), eq(contractEvents.contractAddress, address)))
      .groupBy(contractEvents.eventName),
    db
      .select({ value: count() })
      .from(contractEvents)
      .where(and(eq(contractEvents.chainId, chainId), eq(contractEvents.contractAddress, address))),
  ]);

  const eventTypes = eventTypeRows.map(r => r.eventName).filter((n): n is string => !!n);
  const actualTotalEvents = sqlCountTotal(countResult);

  // Query indexingRanges for range-based aggregation
  const rangeRows = await db
    .select()
    .from(indexingRanges)
    .where(and(eq(indexingRanges.chainId, chainId), eq(indexingRanges.address, address)))
    .orderBy(desc(indexingRanges.priority), desc(indexingRanges.createdAt));

  // Aggregate range statistics
  let totalRanges = 0;
  let completedRanges = 0;
  let pendingRanges = 0;
  let indexingRangesCount = 0;
  let pausedRanges = 0;
  let errorRanges = 0;
  let totalBlocks = 0;
  let indexedBlocks = 0;

  const ranges: RangeSummary[] = rangeRows.map(r => {
    const fromBlock = Number(r.fromBlock);
    const toBlock = Number(r.toBlock);
    const currentBlock = r.currentBlock !== null ? Number(r.currentBlock) : null;
    // Block numbers are INCLUSIVE on both ends: a range from 0 to 0 covers
    // one block, not zero. The old `to - from` denominator is why a
    // completed range could never reach 100% and why the weighted average
    // below drifted against its own numerator (walkedBlockCount counts the
    // checkpoint itself).
    const spanBlocks = toBlock - fromBlock + 1;

    totalRanges++;
    totalBlocks += Math.max(0, spanBlocks);

    switch (r.status) {
      case 'completed':
        completedRanges++;
        indexedBlocks += Math.max(0, spanBlocks);
        break;
      case 'indexing':
        indexingRangesCount++;
        indexedBlocks += walkedBlockCount(r);
        break;
      case 'pending':
        pendingRanges++;
        break;
      case 'paused':
        pausedRanges++;
        indexedBlocks += walkedBlockCount(r);
        break;
      case 'error':
        errorRanges++;
        indexedBlocks += walkedBlockCount(r);
        break;
    }

    const progress = (() => {
      if (spanBlocks <= 0) return 0;
      if (r.status === 'completed') return 100;
      if (currentBlock === null) return 0;
      return Math.min(100, Math.max(0, (walkedBlockCount(r) / spanBlocks) * 100));
    })();

    return {
      rangeId: r.rangeId,
      fromBlock,
      toBlock,
      currentBlock,
      status: r.status as RangeStatus,
      progress,
    };
  });

  // Calculate weighted average progress
  const totalProgress = totalBlocks > 0 ? Math.round((indexedBlocks / totalBlocks) * 100) : 0;

  // Status is derived from the RANGE table — the only job state this
  // service persists (the former indexing_progress row was never written
  // by the range-based model; the table is dropped by migration 0019).
  const derivedStatus =
    totalRanges === 0
      ? 'idle'
      : errorRanges > 0
        ? 'error'
        : indexingRangesCount > 0
          ? 'indexing'
          : pendingRanges > 0
            ? 'pending'
            : pausedRanges > 0
              ? 'paused'
              : 'completed';
  // Furthest checkpoint any range has walked. 0 = nothing indexed yet.
  const lastIndexedBlock = ranges.reduce(
    (max, range) => Math.max(max, range.currentBlock ?? 0),
    0,
  );
  const derivedErrorMessage = rangeRows.find(row => row.status === 'error')?.errorMessage ?? undefined;

  return {
    chainId,
    contractAddress: address,
    status: derivedStatus,
    // The range model never records the contract's creation block (the
    // contract's own creation-info endpoint is the source for that); 0 is
    // the honest "unknown" this field has always carried here.
    creationBlock: 0,
    lastIndexedBlock,
    latestBlock,
    // Not tracked per range: finality is reconciled per event row
    // (isFinalized), not by a range-level finalized head.
    lastFinalizedBlock: 0,
    totalEventsIndexed: actualTotalEvents,
    eventTypes,
    errorMessage: derivedErrorMessage,
    totalRanges,
    completedRanges,
    pendingRanges,
    indexingRanges: indexingRangesCount,
    pausedRanges,
    errorRanges,
    totalProgress,
    ranges,
  };
};

export const getContractEvents = async (
  chainId: number,
  address: `0x${string}`,
  options: {
    offset?: number;
    limit?: number;
    eventName?: string;
    fromBlock?: number;
    toBlock?: number;
    argFilters?: EventArgFilters;
    topics?: EventTopicFilters;
  } = {},
) => {
  // Unified API pagination: offset+limit. `page`/`pageSize` in the
  // RESPONSE are derived view fields for the page-oriented events table —
  // never accepted as request params.
  const { offset = 0, limit = 50, ...filters } = options;
  const page = Math.floor(offset / limit) + 1;

  const conditions = buildEventFilterConditions(chainId, address, filters);

  const [events, countResult] = await Promise.all([
    db
      .select()
      .from(contractEvents)
      .where(and(...conditions))
      .orderBy(desc(contractEvents.blockNumber), desc(contractEvents.logIndex))
      .limit(limit)
      .offset(offset),
    db
      .select({ value: count() })
      .from(contractEvents)
      .where(and(...conditions)),
  ]);

  const total = sqlCountTotal(countResult);

  return {
    events,
    total,
    offset,
    limit,
    // Derived view fields (events table compatibility).
    page,
    pageSize: limit,
    totalPages: Math.ceil(total / limit),
  };
};

export const getEventStatistics = async (chainId: number, address: `0x${string}`) => {
  const [countResult, typeResult] = await Promise.all([
    db
      .select({ value: count() })
      .from(contractEvents)
      .where(and(eq(contractEvents.chainId, chainId), eq(contractEvents.contractAddress, address))),
    db
      .select({
        eventName: contractEvents.eventName,
        count: sql<number>`count(*)`,
      })
      .from(contractEvents)
      .where(and(eq(contractEvents.chainId, chainId), eq(contractEvents.contractAddress, address)))
      .groupBy(contractEvents.eventName),
  ]);

  // The grouped per-row counts are raw count(*), surfaced by the adapter as
  // strings — normalize so the statistics payload keeps its documented
  // int() contract (the total unwraps through sqlCountTotal already).
  const eventsByType: Record<string, number> = {};
  for (const row of typeResult) {
    if (row.eventName) {
      eventsByType[row.eventName] = Number(row.count);
    }
  }

  return {
    totalEvents: sqlCountTotal(countResult),
    eventsByType,
    uniqueEventTypes: typeResult.length,
  };
};
