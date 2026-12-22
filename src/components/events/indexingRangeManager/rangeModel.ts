import type { EventRangeRow } from '@/services/eventsRanges';

import type { RangeDirection, RangeStatus } from '@/types/indexingRange';
import type { IndexingRange } from './types';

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

export const CHECKPOINTED_RANGE_STATUSES: ReadonlySet<RangeStatus> = new Set([
  'indexing',
  'paused',
  'error',
]);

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
