import { and, eq } from 'drizzle-orm';
import { db } from '../../database/init';
import { indexingRanges } from '../../database/schema';
import { rpcManager } from '../RpcManager';
import { createJobSlots, registerJob } from '../jobRuntime';
import type { Abi } from 'viem';
import { resolveToBlock } from '../../util/blockTagUtils';
import { errorMessage } from '../../util/errorHandler';
import { createLogger } from '../../server/logger';
import {
  decodeLogs,
  fetchBlockTimestamps,
  fetchLogsWithRetry,
  insertEvents,
} from './eventIngest';
import { countRangeEvents } from './eventQueries';
import { findIndexingRange, rangeKeyCondition } from './rangeStore';
import { fetchFinalizedBlockNumber, reconcileReorgedEvents } from './reorgReconcile';
import type { RangeDirection, RangeStatus } from '@/types/indexingRange';

const logger = createLogger('event-indexing-service');

const BATCH_SIZE = 2000;

const activeJobs = new Map<string, { abort: boolean }>();

const rangeJobKey = (chainId: number, address: string, rangeId: number) =>
  `${chainId}:${address.toLowerCase()}:range:${rangeId}`;

const MAX_CONCURRENT_RANGE_JOBS = 2;
const rangeJobSlots = createJobSlots(MAX_CONCURRENT_RANGE_JOBS);

export const startIndexingRange = async (
  chainId: number,
  address: `0x${string}`,
  rangeId: number,
  abi: Abi,
): Promise<{ success: boolean; error?: string }> => {
  const key = rangeJobKey(chainId, address, rangeId);

  if (activeJobs.has(key)) {
    return { success: false, error: 'Range is already being indexed' };
  }

  const job = { abort: false };
  activeJobs.set(key, job);

  let markJobDone: () => void = () => {};
  const jobDone = new Promise<void>(resolve => {
    markJobDone = resolve;
  });
  const unregisterJob = registerJob({
    kind: 'event-range',
    id: key,
    abort: () => {
      job.abort = true;
    },
    done: jobDone,
  });
  const releaseReservation = (): void => {
    activeJobs.delete(key);
    unregisterJob();
    markJobDone();
  };

  const range = await findIndexingRange(chainId, address, rangeId);

  if (!range) {
    releaseReservation();
    return { success: false, error: 'Range not found' };
  }

  if (range.status === 'completed') {
    releaseReservation();
    return { success: false, error: 'Range is already completed' };
  }

  const updateRange = async (
    updates: Partial<{
      currentBlock: bigint;
      status: RangeStatus;
      totalEventsIndexed: number;
      errorMessage: string | null;
    }>,
    options?: { onlyIfIndexing?: boolean },
  ) => {
    const key = rangeKeyCondition(chainId, address, rangeId);
    await db
      .update(indexingRanges)
      .set({ ...updates, updatedAt: new Date() })
      .where(
        options?.onlyIfIndexing
          ? and(key, eq(indexingRanges.status, 'indexing'))
          : key,
      );
  };

  try {
    await rangeJobSlots.acquire();
    await updateRange({ status: 'indexing', errorMessage: null });

    const client = await rpcManager.getClient(chainId);
    const direction = range.direction as RangeDirection;

    const resolvedFromBlock = await resolveToBlock(client, Number(range.fromBlock));
    const resolvedToBlock = await resolveToBlock(client, Number(range.toBlock));

    let currentBlock: bigint;
    let endBlock: bigint;
    let step: (n: bigint) => bigint;
    let isComplete: (current: bigint, end: bigint) => boolean;

    if (direction === 'forward') {
      currentBlock =
        range.currentBlock !== null ? range.currentBlock + 1n : BigInt(resolvedFromBlock);
      endBlock = BigInt(resolvedToBlock);
      step = n => n + BigInt(BATCH_SIZE);
      isComplete = (current, end) => current > end;
    } else {
      currentBlock =
        range.currentBlock !== null ? range.currentBlock - 1n : BigInt(resolvedToBlock);
      endBlock = BigInt(resolvedFromBlock);
      step = n => n - BigInt(BATCH_SIZE);
      isComplete = (current, end) => current < end;
    }

    let totalInserted = range.totalEventsIndexed ?? 0;

    let lastCoveredBlock: bigint | null = null;

    const finalizedBlockNumber = await fetchFinalizedBlockNumber(chainId);

    while (!isComplete(currentBlock, endBlock) && !job.abort) {
      let batchFrom: bigint;
      let batchTo: bigint;

      if (direction === 'forward') {
        batchFrom = currentBlock;
        batchTo = currentBlock + BigInt(BATCH_SIZE) - 1n;
        if (batchTo > endBlock) batchTo = endBlock;
      } else {
        batchTo = currentBlock;
        batchFrom = currentBlock - BigInt(BATCH_SIZE) + 1n;
        if (batchFrom < endBlock) batchFrom = endBlock;
      }

      const logs = await fetchLogsWithRetry(chainId, address, batchFrom, batchTo);

      if (logs.length > 0) {
        const blockNumbers = logs.map(l => l.blockNumber).filter((n): n is bigint => n != null);
        const timestamps = await fetchBlockTimestamps(chainId, blockNumbers);
        const decoded = await decodeLogs(logs, abi, timestamps);
        const isFinalized = batchTo <= finalizedBlockNumber;
        await insertEvents(chainId, address, decoded, isFinalized);
        totalInserted += decoded.length;
      }

      const coveredBlock = direction === 'forward' ? batchTo : batchFrom;
      lastCoveredBlock = coveredBlock;
      await updateRange(
        {
          currentBlock: coveredBlock,
          totalEventsIndexed: totalInserted,
          status: 'indexing',
        },
        { onlyIfIndexing: true },
      );

      currentBlock = step(currentBlock);
    }

    try {
      await reconcileReorgedEvents(chainId, address);
    } catch (err) {
      logger.warn({ err, chainId, address, rangeId }, 'Post-range reorg reconciliation failed');
    }

    const totalEventsIndexed = await countRangeEvents(
      chainId,
      address,
      resolvedFromBlock,
      resolvedToBlock,
    );

    const closeOut: {
      currentBlock?: bigint;
      status: RangeStatus;
      totalEventsIndexed: number;
    } = {
      status: job.abort ? 'paused' : 'completed',
      totalEventsIndexed,
    };
    if (job.abort) {
      const checkpoint = lastCoveredBlock ?? range.currentBlock;
      if (checkpoint !== null) closeOut.currentBlock = checkpoint;
    } else {
      closeOut.currentBlock = endBlock;
    }
    await updateRange(closeOut, { onlyIfIndexing: true });

    return { success: true };
  } catch (err) {
    const msg = errorMessage(err);
    logger.error({ err, key, msg }, 'Error indexing range');
    await updateRange({ status: 'error', errorMessage: msg }, { onlyIfIndexing: true });
    return { success: false, error: msg };
  } finally {
    rangeJobSlots.release();
    releaseReservation();
  }
};

export const pauseIndexingRange = (chainId: number, address: string, rangeId: number): void => {
  const key = rangeJobKey(chainId, address, rangeId);
  const job = activeJobs.get(key);
  if (job) job.abort = true;
};

export const resumeIndexingRange = async (
  chainId: number,
  address: `0x${string}`,
  rangeId: number,
  abi: Abi,
): Promise<{ success: boolean; error?: string }> => {
  const range = await findIndexingRange(chainId, address, rangeId);

  if (!range) {
    return { success: false, error: 'Range not found' };
  }

  if (range.status !== 'paused' && range.status !== 'error') {
    return { success: false, error: 'Can only resume paused or errored ranges' };
  }

  return startIndexingRange(chainId, address, rangeId, abi);
};

export const getActiveRangeJob = (chainId: number, address: string, rangeId: number): boolean => {
  const key = rangeJobKey(chainId, address, rangeId);
  return activeJobs.has(key);
};
