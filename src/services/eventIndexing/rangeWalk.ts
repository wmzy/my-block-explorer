import { and, eq } from 'drizzle-orm';
import { db } from '../../database/init';
import { indexingRanges } from '../../database/schema';
import { rpcManager } from '../RpcManager';
import { createJobSlots, registerJob } from '../jobRuntime';
import type { Abi } from 'viem';
import { resolveToBlock } from '../../util/blockTagUtils';
import { errorMessage } from '../../util/errorHandler';
// Relative path on purpose: vite.config.ts bundles the api-app backend graph
// with esbuild, which does not resolve the '@/' alias for runtime imports.
import { createLogger } from '../../server/logger';
import {
  decodeLogs,
  fetchBlockTimestamps,
  fetchLogsWithRetry,
  insertEvents,
} from './eventIngest';
import { countRangeEvents } from './eventQueries';
import { fetchFinalizedBlockNumber, reconcileReorgedEvents } from './reorgReconcile';
import type { RangeDirection, RangeStatus } from './types';

const logger = createLogger('event-indexing-service');

const BATCH_SIZE = 2000;

const activeJobs = new Map<string, { abort: boolean }>();

const rangeJobKey = (chainId: number, address: string, rangeId: number) =>
  `${chainId}:${address.toLowerCase()}:range:${rangeId}`;

// At most two range walks run at once (shared FIFO slot runtime —
// services/jobRuntime.ts). Each walk can saturate the chain's RPC budget
// (and the API process) for minutes; the old model had no cap, so starting
// ranges for several contracts made every one slower and pushed public
// endpoints into rate limits. A queued job keeps its range row untouched
// until its turn (no false 'indexing' state while waiting).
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

  // Reserve the job key synchronously, before the first await below: two
  // concurrent start calls must not both pass the has() check and run the
  // indexing loop twice for the same range. Early-error returns release the
  // reservation so the range stays startable.
  const job = { abort: false };
  activeJobs.set(key, job);

  // Cooperative shutdown: register the live handle so SIGTERM can flag the
  // walk and await its close-out checkpoint before DuckDB closes. The
  // deferred `done` resolves in releaseReservation below — which every
  // early return and the finally block go through.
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
    releaseReservation();
    return { success: false, error: 'Range not found' };
  }

  const range = existing[0];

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
    const conditions = [
      eq(indexingRanges.chainId, chainId),
      eq(indexingRanges.address, address),
      eq(indexingRanges.rangeId, rangeId),
    ];
    // Loop writes are compare-and-set on status = 'indexing' (mirrors
    // AddressScanService.updateScanJobRow's onlyIfRunning): without the
    // guard, the loop's periodic checkpoint write would resurrect
    // 'indexing' over a row a concurrent status flip already moved out of
    // the live state, and a stale draining loop could mark 'completed' a
    // range that was paused/cancelled underneath it.
    if (options?.onlyIfIndexing) conditions.push(eq(indexingRanges.status, 'indexing'));
    await db
      .update(indexingRanges)
      .set({ ...updates, updatedAt: new Date() })
      .where(and(...conditions));
  };

  try {
    await rangeJobSlots.acquire();
    // Claim write (settled -> 'indexing'): bare on purpose — only this
    // transition legitimately moves the row INTO the live state. It runs
    // AFTER the slot wait so a queued range never reports 'indexing'.
    await updateRange({ status: 'indexing', errorMessage: null });

    const client = await rpcManager.getClient(chainId);
    const direction = range.direction as RangeDirection;

    // Legacy rows may still carry negative block-tag sentinels; resolve them
    // defensively so the loop never calls getLogs with negative bounds.
    const resolvedFromBlock = await resolveToBlock(client, Number(range.fromBlock));
    const resolvedToBlock = await resolveToBlock(client, Number(range.toBlock));

    let currentBlock: bigint;
    let endBlock: bigint;
    let step: (n: bigint) => bigint;
    let isComplete: (current: bigint, end: bigint) => boolean;

    if (direction === 'forward') {
      // Presence, NOT truthiness: `0n` is falsy, so a range checkpointed at
      // block 0 (its first batch — the shape of every range that starts at
      // genesis) read as "never started" and re-walked the whole window.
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

    // The LAST block a batch actually covered (batchTo forward, batchFrom
    // backward). The resume protocol starts at `checkpoint + 1`, so this is
    // what an abort must persist: by close-out time `currentBlock` has
    // already been stepped to the NEXT batch's first block, and persisting
    // that value skipped exactly that block on the next resume.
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

    // Reorg reconciliation: the finalized-head snapshot above was taken at
    // job start, so rows indexed near the tip may have finalized since (or
    // been reorged out). Verify unfinalized rows below the current finalized
    // head before closing out the range; a failure here must not lose the
    // completed indexing work.
    try {
      await reconcileReorgedEvents(chainId, address);
    } catch (err) {
      logger.warn({ err, chainId, address, rangeId }, 'Post-range reorg reconciliation failed');
    }

    // insertEvents counts attempted rows even when the upsert conflicted, so
    // overlap/catchup re-walks inflate totalInserted. Close out with the
    // distinct stored count over the range instead.
    const totalEventsIndexed = await countRangeEvents(
      chainId,
      address,
      resolvedFromBlock,
      resolvedToBlock,
    );

    // The checkpoint must reflect WHERE THE WALK ACTUALLY GOT TO. On an
    // abort (pause) that is the last COVERED block — the resume protocol
    // starts at `checkpoint + 1`, and the loop's `currentBlock` has already
    // been stepped to the NEXT batch's first block by close-out time.
    // Persisting that stepped value skipped exactly that block on the next
    // resume (with BATCH_SIZE 2000, a pause after [2000,3999] stored 4000
    // and the resumed walk started at 4001 — block 4000's events were
    // silently absent while the range later reported itself complete).
    // With no completed batch the row's own checkpoint stands: a null
    // rewinds to the range start on resume, which loses nothing.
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
      // Normal completion: the loop exits one step past the end, so the
      // persisted checkpoint stays the end bound.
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

// resumeIndexingRange re-validates the persisted range status (which requires
// an await) and then delegates to startIndexingRange. The synchronous
// activeJobs reservation at the top of startIndexingRange is the gate that
// keeps two racing resumes from double-starting the same range.
export const resumeIndexingRange = async (
  chainId: number,
  address: `0x${string}`,
  rangeId: number,
  abi: Abi,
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

  const range = existing[0];

  if (range.status !== 'paused' && range.status !== 'error') {
    return { success: false, error: 'Can only resume paused or errored ranges' };
  }

  return startIndexingRange(chainId, address, rangeId, abi);
};

export const getActiveRangeJob = (chainId: number, address: string, rangeId: number): boolean => {
  const key = rangeJobKey(chainId, address, rangeId);
  return activeJobs.has(key);
};
