import type { EventRangeRow } from '@/services/eventsRanges';

import type { IndexingRange, RangeDirection, RangeStatus } from './types';

// Wire row → the bigint range model every helper below (overlap precheck,
// ETA samplers, coverage folds) is typed against. BigInt() accepts the
// wire's decimal strings, plain numbers, and the bigint values raw test
// fixtures hand back alike.
export const toModelIndexingRange = (row: EventRangeRow): IndexingRange => ({
  chainId: row.chainId,
  address: row.address as IndexingRange['address'],
  rangeId: row.rangeId,
  fromBlock: BigInt(row.fromBlock),
  toBlock: BigInt(row.toBlock),
  direction: row.direction,
  currentBlock: row.currentBlock === null ? null : BigInt(row.currentBlock),
  status: row.status,
  totalEventsIndexed: row.totalEventsIndexed,
  errorMessage: row.errorMessage,
  priority: row.priority,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
});

// Statuses that keep a walked-block checkpoint (currentBlock persists; both
// start and resume continue from it). Their walked blocks are indexed and
// queryable, so both the per-range progress line and the coverage metric in
// EventStatistics count them — same set, same semantics.
export const CHECKPOINTED_RANGE_STATUSES: ReadonlySet<RangeStatus> = new Set([
  'indexing',
  'paused',
  'error',
]);

// Furthest block any range has actually indexed, for the staleness banner.
// A range counts only when it holds real walked data, mirroring the
// coverage intervals EventStatistics unions: a completed range covers its
// full span; a checkpointed range (indexing/paused/error) covers the side
// its direction has walked, up to currentBlock clipped into the bounds (a
// backward walk covers [current, to], so its furthest block is toBlock).
// Pending ranges have walked nothing (currentBlock null) and contribute
// nothing — folding them in as 0 is the old lie that rendered
// 'Indexed through block 0' for an all-pending list. Null = nothing
// indexed yet. The parameter is the structural minimum the fold reads, so
// tests can pass trimmed fixtures.
export const furthestIndexedBlock = (
  ranges: readonly {
    fromBlock: bigint;
    toBlock: bigint;
    direction: RangeDirection;
    currentBlock: bigint | null;
    status: RangeStatus;
  }[],
): number | null => {
  let furthest: number | null = null;
  for (const range of ranges) {
    const from = Number(range.fromBlock);
    const to = Number(range.toBlock);
    let coveredThrough: number | null = null;
    if (range.status === 'completed') {
      coveredThrough = to;
    } else if (CHECKPOINTED_RANGE_STATUSES.has(range.status) && range.currentBlock !== null) {
      const current = Math.min(Math.max(Number(range.currentBlock), from), to);
      coveredThrough = range.direction === 'backward' ? to : current;
    }
    if (coveredThrough !== null && (furthest === null || coveredThrough > furthest)) {
      furthest = coveredThrough;
    }
  }
  return furthest;
};
