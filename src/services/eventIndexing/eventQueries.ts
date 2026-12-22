import { and, count, desc, eq, gte, lte, sql } from 'drizzle-orm';
import { db, sqlCountTotal } from '../../database/init';
import { contractEvents } from '../../database/schema';
import { rpcManager } from '../RpcManager';
import { withTimeoutOrNull } from '../../util/withTimeout';
import {
  buildEventFilterConditions,
  type EventArgFilters,
  type EventTopicFilters,
} from './eventFilters';
import { getIndexingRanges } from './rangeStore';
import type { RangeStatus } from '@/types/indexingRange';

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

  const rangeRows = await getIndexingRanges(chainId, address);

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
      status: r.status,
      progress,
    };
  });

  const totalProgress = totalBlocks > 0 ? Math.round((indexedBlocks / totalBlocks) * 100) : 0;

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
  const lastIndexedBlock = ranges.reduce(
    (max, range) => Math.max(max, range.currentBlock ?? 0),
    0,
  );
  const derivedErrorMessage = rangeRows.find(row => row.status === 'error')?.errorMessage ?? undefined;

  return {
    chainId,
    contractAddress: address,
    status: derivedStatus,
    creationBlock: 0,
    lastIndexedBlock,
    latestBlock,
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
