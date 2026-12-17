import { eq, and, or, sql, gte, lte, desc, ne, count, type SQL } from 'drizzle-orm';
import { db, sqlCountTotal } from '../database/init';
// Shared unique-violation predicate: the adapter owns the pg-code mapping,
// so the 23505 classification lives with it (duckdb-postgres-adapter.ts).
import { isUniqueViolation } from '../database/duckdb-postgres-adapter';
import { contractEvents, contractCreationInfo, indexingRanges } from '../database/schema';
import { rpcManager } from './RpcManager';
import { createJobSlots, registerJob, yieldToEventLoop } from './jobRuntime';
import { decodeEventLog, TransactionReceiptNotFoundError, type Abi, type Log } from 'viem';
import { getContractCreationBlock } from '../util/events';
import { inputToStoredValue, resolveToBlock } from '../util/blockTagUtils';
import { errorMessage, sleep } from '../util/errorHandler';
import { chunk } from '../util/chunk';
import { formatNumber } from '../util/format';
import { withTimeoutOrNull } from '../util/withTimeout';
// Relative path on purpose: vite.config.ts bundles the api-app backend graph
// with esbuild, which does not resolve the '@/' alias for runtime imports.
import { createLogger } from '../server/logger';
import type { BlockTagInput } from '@/types/events';
// Shared shrinkable-provider-error classification (formerly a conscious
// copy of AddressScanService's regex — see util/providerErrors).
import { isShrinkableProviderError } from '../util/providerErrors';
// Persisted per-chain getLogs span ceilings (provider_limits table).
import {
  getProviderSpanCeiling,
  recordProviderSpanCeiling,
  recordProviderSpanSuccess,
} from './providerCeilings';
// Shared-cursor bounded pool (import-free leaf) for the parallel fan-outs.
import { runBoundedPool } from '../util/boundedPool';
// Shared startup-reconciliation resume-hint message (util/interruptedRow).
import { INTERRUPTED_BY_RESTART_MESSAGE } from '../util/interruptedRow';

const logger = createLogger('event-indexing-service');

const BATCH_SIZE = 2000;
const MAX_RETRY = 3;
const RETRY_DELAY_MS = 2000;

type _IndexingState = {
  chainId: number;
  address: `0x${string}`;
  status: 'idle' | 'indexing' | 'error';
  creationBlock: bigint;
  lastIndexedBlock: bigint;
  lastFinalizedBlock: bigint;
  totalEventsIndexed: number;
  errorMessage?: string;
};

type RangeStatus = 'pending' | 'indexing' | 'paused' | 'completed' | 'error';
type RangeDirection = 'forward' | 'backward';

type IndexingRange = {
  chainId: number;
  address: `0x${string}`;
  rangeId: number;
  fromBlock: bigint;
  toBlock: bigint;
  direction: RangeDirection;
  currentBlock: bigint | null;
  status: RangeStatus;
  totalEventsIndexed: number;
  errorMessage: string | null;
  priority: number;
  createdAt: Date | null;
  updatedAt: Date | null;
};

type RangeOverlap = {
  rangeId: number;
  fromBlock: bigint;
  toBlock: bigint;
  overlapStart: bigint;
  overlapEnd: bigint;
};

const activeJobs = new Map<string, { abort: boolean }>();

const rangeJobKey = (chainId: number, address: string, rangeId: number) =>
  `${chainId}:${address.toLowerCase()}:range:${rangeId}`;

// Provider range-cap adaptation (chunk-ladder lesson). Public RPCs cap the
// block span of eth_getLogs; retrying the identical span then fails
// deterministically and turns Resume into a failure loop. On such errors the
// span halves (with a floor) and the per-chain ceiling is remembered so
// later batches — and later jobs on the same chain — start small.

// Floor for span halving: 2000 -> 1000 -> 500 -> 250 -> 125. At the floor a
// provider cap is no longer the plausible cause, so bounded identical
// retries run instead and an eventual failure surfaces honestly.
const MIN_LOG_SPAN_BLOCKS = 125n;

const fetchLogsWithRetry = async (
  chainId: number,
  address: `0x${string}`,
  fromBlock: bigint,
  toBlock: bigint,
): Promise<Log[]> => {
  const client = await rpcManager.getClient(chainId);

  // The caller advances its checkpoint across the WHOLE [fromBlock,
  // toBlock] window once this resolves, so shrinking must never skip
  // blocks: fetch the window as consecutive sub-spans bounded by the
  // remembered ceiling (persisted across restarts — see
  // providerCeilings). Non-shrinkable errors keep the bounded
  // identical-retry policy (MAX_RETRY attempts with linear backoff).
  const remembered = await getProviderSpanCeiling(chainId, 'getLogs');
  let span = toBlock - fromBlock + 1n;
  if (remembered !== undefined && remembered < span) span = remembered;

  const logs: Log[] = [];
  let cursor = fromBlock;
  let attempt = 0;
  while (cursor <= toBlock) {
    let spanTo = cursor + span - 1n;
    if (spanTo > toBlock) spanTo = toBlock;
    try {
      const part = await client.getLogs({ address, fromBlock: cursor, toBlock: spanTo });
      // A full attempt-span success is the only recovery signal: a partial
      // tail (window smaller than the ceiling) teaches nothing.
      recordProviderSpanSuccess(chainId, 'getLogs', span);
      logs.push(...part);
      cursor = spanTo + 1n;
      attempt = 0;
    } catch (err) {
      if (isShrinkableProviderError(err) && span > MIN_LOG_SPAN_BLOCKS) {
        const halved = span / 2n;
        span = halved < MIN_LOG_SPAN_BLOCKS ? MIN_LOG_SPAN_BLOCKS : halved;
        recordProviderSpanCeiling(chainId, 'getLogs', span);
        logger.warn(
          { chainId, fromBlock: cursor, span, err },
          'getLogs rejected the block span (provider range cap); retrying a smaller span',
        );
        attempt = 0;
        continue;
      }
      if (attempt === MAX_RETRY - 1) throw err;
      attempt += 1;
      await sleep(RETRY_DELAY_MS * attempt);
    }
  }
  return logs;
};

// Max parallel getBlock calls when resolving timestamps for one batch.
const BLOCK_TIMESTAMP_CONCURRENCY = 8;

const fetchBlockTimestamps = async (
  chainId: number,
  blockNumbers: bigint[],
): Promise<Map<bigint, number | null>> => {
  const client = await rpcManager.getClient(chainId);
  const map = new Map<bigint, number | null>();
  const unique = [...new Set(blockNumbers)];

  // Bounded worker pool: a batch of BATCH_SIZE logs could otherwise fire
  // one getBlock request per block all at once.
  await runBoundedPool(unique, BLOCK_TIMESTAMP_CONCURRENCY, async bn => {
    try {
      const block = await client.getBlock({ blockNumber: bn });
      map.set(bn, Number(block.timestamp));
    } catch {
      // Honest-data policy: when a block timestamp cannot be fetched we
      // record null instead of fabricating a value. The row is stored with
      // a NULL block_timestamp and gets backfilled on a later re-scan.
      map.set(bn, null);
    }
  });
  return map;
};

const DECODE_YIELD_EVERY = 200;

// Async so a large batch cannot monopolize the API process's event loop:
// every DECODE_YIELD_EVERY logs the loop yields once. The decode result is
// unchanged (same order, same failure defaults).
const decodeLogs = async (
  logs: Log[],
  abi: Abi,
  blockTimestamps: Map<bigint, number | null>,
) => {
  const decoded: Array<{
    blockNumber: bigint;
    // null when the block timestamp could not be fetched; never fabricated
    blockTimestamp: number | null;
    transactionHash: `0x${string}`;
    transactionIndex: number;
    logIndex: number;
    eventName: string;
    eventSignature: string;
    decodedArgs: string;
    topic0: string;
    topic1: string | null;
    topic2: string | null;
    topic3: string | null;
    data: string;
  }> = [];

  let processed = 0;
  for (const log of logs) {
    if (processed > 0 && processed % DECODE_YIELD_EVERY === 0) {
      await yieldToEventLoop();
    }
    processed += 1;
    // Decode-failure defaults: a log whose decode throws still lands as a
    // row, flagged Unknown with empty args (the historical catch shape).
    let eventName = 'Unknown';
    let decodedArgs = '{}';
    try {
      const result = decodeEventLog({ abi, data: log.data, topics: log.topics, strict: false });
      if (!result) continue;

      const args: Record<string, string> = {};
      if (result.args && typeof result.args === 'object') {
        for (const [k, v] of Object.entries(result.args as object)) {
          args[k] = typeof v === 'bigint' ? v.toString() : String(v);
        }
      }
      eventName = result.eventName ?? 'Unknown';
      decodedArgs = JSON.stringify(args);
    } catch {
      // Decode failed: the defaults above stand.
    }
    decoded.push({
      blockNumber: log.blockNumber ?? 0n,
      blockTimestamp: blockTimestamps.get(log.blockNumber ?? 0n) ?? null,
      transactionHash: log.transactionHash ?? '0x',
      transactionIndex: log.transactionIndex ?? 0,
      logIndex: log.logIndex ?? 0,
      eventName,
      eventSignature: (log.topics[0] as string) ?? '',
      decodedArgs,
      topic0: (log.topics[0] as string) ?? '',
      topic1: (log.topics[1] as string) ?? null,
      topic2: (log.topics[2] as string) ?? null,
      topic3: (log.topics[3] as string) ?? null,
      data: log.data ?? '0x',
    });
  }
  return decoded;
};

const INSERT_CHUNK_SIZE = 50;

// Insert rows with a timestamp-only backfill upsert: on PK conflict the stored
// block_timestamp is kept unless it is NULL, so later scans covering the same
// blocks (overlapping or re-created ranges) repair rows whose getBlock call
// previously failed while never overwriting a known-good timestamp. Dedup
// semantics are otherwise unchanged. A plain resume continues past the
// checkpoint, so rows skipped there are only repaired by such a re-scan —
// preferred over storing a fabricated timestamp.
const insertEventChunk = async (rows: Array<typeof contractEvents.$inferInsert>) => {
  await db
    .insert(contractEvents)
    .values(rows)
    .onConflictDoUpdate({
      target: [contractEvents.chainId, contractEvents.transactionHash, contractEvents.logIndex],
      set: {
        blockTimestamp: sql`coalesce(${contractEvents.blockTimestamp}, excluded.block_timestamp)`,
      },
    });
};

// Row-level insert errors split into two classes. A constraint violation on
// the event PK is legitimate dedup (overlapping or re-created ranges
// re-walk stored events) and may be skipped. Any other failure (lock
// contention, IO, conversion) must propagate: the range loop advances its
// checkpoint AFTER insertEvents returns, so a swallowed error here meant
// rows silently dropped with the range later reported complete —
// unrecoverable event loss. The duckdb adapter wraps errors as
// '[<pgcode>] <message>' with a `code` property; '23505' is the pg
// unique-violation code — classified by the adapter-owned
// isUniqueViolation core (no local twin).

const insertEvents = async (
  chainId: number,
  contractAddress: `0x${string}`,
  events: Awaited<ReturnType<typeof decodeLogs>>,
  isFinalized: boolean,
): Promise<void> => {
  if (events.length === 0) return;

  const rows = events.map(e => ({
    chainId,
    contractAddress,
    blockNumber: e.blockNumber,
    blockTimestamp: e.blockTimestamp,
    transactionHash: e.transactionHash,
    transactionIndex: e.transactionIndex,
    logIndex: e.logIndex,
    eventName: e.eventName,
    eventSignature: e.eventSignature,
    decodedArgs: e.decodedArgs,
    topic0: e.topic0,
    topic1: e.topic1,
    topic2: e.topic2,
    topic3: e.topic3,
    data: e.data,
    isFinalized,
    indexedAt: new Date(),
  }));

  // Loop-local name `batch`: keeps the per-chunk role without shadowing
  // the imported chunk() util.
  for (const batch of chunk(rows, INSERT_CHUNK_SIZE)) {
    try {
      await insertEventChunk(batch);
    } catch (err) {
      // A chunk can fail for one bad row (the batch aborts atomically):
      // retry row-by-row so the good rows still land.
      logger.warn(
        { chainId, contractAddress, rowCount: batch.length, err },
        'Event chunk insert failed; retrying rows individually',
      );
      for (const row of batch) {
        try {
          await insertEventChunk([row]);
        } catch (rowErr) {
          if (isUniqueViolation(rowErr)) {
            // Legitimate dedup: the row is already stored under the PK.
            logger.warn(
              {
                chainId,
                contractAddress,
                transactionHash: row.transactionHash,
                logIndex: row.logIndex,
              },
              'Skipped duplicate event row',
            );
            continue;
          }
          logger.error(
            { chainId, contractAddress, blockNumber: row.blockNumber, err: rowErr },
            'Event row insert failed; failing the range so a resume replays this batch',
          );
          throw rowErr;
        }
      }
    }
  }
};

// ============================================
// Reorg reconciliation
// ============================================

// Cap on rows verified per pass: a large unfinalized backlog must not stall
// the indexing job loop (or startup) behind unbounded receipt fetches. Later
// passes drain the remainder oldest-first.
export const REORG_RECONCILE_ROW_CAP = 500;

export type ReorgReconciliationResult = {
  // Rows picked up this pass (bounded by REORG_RECONCILE_ROW_CAP)
  inspected: number;
  // Rows whose log no longer exists on chain (reorged out) and was deleted
  deleted: number;
  // Rows whose log was receipt-verified and promoted to isFinalized = true
  promoted: number;
};

// Current finalized head. Falls back to latest - 64 (two finality epochs)
// when a node does not serve the 'finalized' tag — the same estimate the
// indexing loop uses. Receipt verification, not the head estimate, is
// authoritative for promotion, so an approximate head only changes which
// rows get checked.
const fetchFinalizedBlockNumber = async (chainId: number): Promise<bigint> => {
  const client = await rpcManager.getClient(chainId);
  try {
    const block = await client.getBlock({ blockTag: 'finalized' });
    return block.number;
  } catch {
    const latestBlock = await client.getBlockNumber();
    return latestBlock - 64n;
  }
};

// Unfinalized predicate shared by the reconciliation queries: the adapter
// rewrites drizzle's column DEFAULT to NULL on insert, so rows written
// without an explicit value carry NULL — treat them as not-yet-finalized.
const unfinalizedPredicate = sql`coalesce(${contractEvents.isFinalized}, false) = false`;

/**
 * Reconcile a contract's unfinalized rows that sit at or below the current
 * finalized head. Rows indexed before their blocks finalized can be orphaned
 * by a reorg: for each row, verify the transaction receipt still exists and
 * still carries that log (txHash + logIndex). Vanished rows are deleted and
 * logged with their tx hashes; verified rows are promoted to
 * isFinalized = true. A receipt fetch that fails without a definitive
 * not-found answer (e.g. transport error) leaves its rows untouched for a
 * later pass — transient RPC noise must never delete good rows.
 */
export const reconcileReorgedEvents = async (
  chainId: number,
  contractAddress: `0x${string}`,
): Promise<ReorgReconciliationResult> => {
  const finalizedBlockNumber = await fetchFinalizedBlockNumber(chainId);

  // Oldest first so a backlog drains in order and the cap bounds RPC work.
  const pending = await db
    .select()
    .from(contractEvents)
    .where(
      and(
        eq(contractEvents.chainId, chainId),
        eq(contractEvents.contractAddress, contractAddress),
        unfinalizedPredicate,
        lte(contractEvents.blockNumber, finalizedBlockNumber),
      ),
    )
    .orderBy(contractEvents.blockNumber)
    .limit(REORG_RECONCILE_ROW_CAP);

  if (pending.length === 0) return { inspected: 0, deleted: 0, promoted: 0 };

  const client = await rpcManager.getClient(chainId);

  // One receipt covers every row of a transaction; group before fetching.
  const rowsByTxHash = new Map<`0x${string}`, typeof pending>();
  for (const row of pending) {
    const rows = rowsByTxHash.get(row.transactionHash);
    if (rows) rows.push(row);
    else rowsByTxHash.set(row.transactionHash, [row]);
  }

  const vanished: Array<{ transactionHash: `0x${string}`; logIndex: number }> = [];
  const survived: Array<{ transactionHash: `0x${string}`; logIndex: number }> = [];

  for (const [txHash, rows] of rowsByTxHash) {
    let logIndexes: Set<number>;
    try {
      const receipt = await client.getTransactionReceipt({ hash: txHash });
      logIndexes = new Set(receipt.logs.map(log => log.logIndex));
    } catch (err) {
      if (err instanceof TransactionReceiptNotFoundError) {
        // The node answered: the transaction no longer exists. Every row of
        // it was reorged out.
        vanished.push(
          ...rows.map(r => ({ transactionHash: r.transactionHash, logIndex: r.logIndex })),
        );
      } else {
        // Inconclusive: leave the rows unfinalized for a later pass.
        logger.warn(
          { chainId, contractAddress, txHash, err },
          'Receipt fetch failed during reorg reconciliation; rows left unfinalized',
        );
      }
      continue;
    }
    for (const row of rows) {
      if (logIndexes.has(row.logIndex)) {
        survived.push({ transactionHash: row.transactionHash, logIndex: row.logIndex });
      } else {
        vanished.push({ transactionHash: row.transactionHash, logIndex: row.logIndex });
      }
    }
  }

  const rowKey = (r: { transactionHash: `0x${string}`; logIndex: number }) =>
    and(
      eq(contractEvents.transactionHash, r.transactionHash),
      eq(contractEvents.logIndex, r.logIndex),
    );

  if (vanished.length > 0) {
    await db
      .delete(contractEvents)
      .where(and(eq(contractEvents.chainId, chainId), or(...vanished.map(rowKey))));
    logger.warn(
      {
        chainId,
        contractAddress,
        deleted: vanished.length,
        transactionHashes: vanished.map(r => r.transactionHash),
      },
      'Reorg reconciliation deleted events whose logs vanished from finalized blocks',
    );
  }

  if (survived.length > 0) {
    await db
      .update(contractEvents)
      .set({ isFinalized: true })
      .where(and(eq(contractEvents.chainId, chainId), or(...survived.map(rowKey))));
  }

  return { inspected: pending.length, deleted: vanished.length, promoted: survived.length };
};

/**
 * Sweep every contract that has unfinalized rows through
 * reconcileReorgedEvents. Per-contract failures are logged and skipped so one
 * unreachable chain cannot block the rest.
 */
export const reconcileAllReorgedEvents = async (): Promise<void> => {
  const pairs = await db
    .select({
      chainId: contractEvents.chainId,
      contractAddress: contractEvents.contractAddress,
    })
    .from(contractEvents)
    .where(unfinalizedPredicate)
    .groupBy(contractEvents.chainId, contractEvents.contractAddress);

  for (const { chainId, contractAddress } of pairs) {
    try {
      await reconcileReorgedEvents(chainId, contractAddress);
    } catch (err) {
      logger.warn({ err, chainId, contractAddress }, 'Reorg reconciliation pass failed');
    }
  }
};

// Distinct event count for a block range (chainId, contract, from..to
// inclusive) — the honest basis for a range's totalEventsIndexed.
// insertEvents reports attempted rows even when the upsert conflicted, so an
// accumulated counter would double-count events that overlap/catchup re-walks
// re-inserted; a COUNT over the stored table cannot.
const countRangeEvents = async (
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

// ============================================
// Event query filtering (shared by list, count, and CSV export)
// ============================================

/** Decoded-arg filter values: JSON scalars only. */
export type EventArgFilters = Record<string, string | number | boolean>;

/** Exact-match raw topic filters; hex values compare case-insensitively. */
export type EventTopicFilters = {
  topic0?: string;
  topic1?: string;
  topic2?: string;
  topic3?: string;
};

export type EventQueryFilters = {
  eventName?: string;
  fromBlock?: number;
  toBlock?: number;
  argFilters?: EventArgFilters;
  topics?: EventTopicFilters;
};

// Arg names addressable as a DuckDB JSON path: Solidity identifiers plus the
// positional digit keys viem produces for unnamed indexed params. Anything
// else could alter path semantics, so such names are skipped.
const JSON_PATH_SAFE_ARG_NAME = /^[A-Za-z0-9_$]+$/;

const NUMERIC_STRING = /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

/**
 * decoded_args is a JSON text column whose values the indexer stores as JSON
 * strings (see decodeLogs: bigint -> decimal string, everything else ->
 * String(v)). Per-entry semantics (entries AND-combine):
 * - string/boolean value: exact, case-insensitive comparison of the extracted
 *   JSON string ("true"/"false" covers booleans);
 * - numeric value (or numeric string): the exact string form OR the numeric
 *   cast (try_cast(extracted as double) = value), so {"value": 1000} (JSON
 *   number) and {"value": "1000"} (string) both match filter 1000 and "1000".
 *   The numeric arm is double precision; beyond 2^53 only the string arm
 *   matches exactly.
 * try_cast(decoded_args as json) keeps NULL/invalid-JSON rows non-matching
 * instead of erroring. The JSON path is a bound parameter, never interpolated.
 */
const argFilterCondition = (name: string, value: string | number | boolean): SQL => {
  const extracted = sql`json_extract_string(try_cast(${contractEvents.decodedArgs} as json), ${`$.${name}`})`;

  if (typeof value === 'boolean') {
    return sql`lower(${extracted}) = ${value ? 'true' : 'false'}`;
  }

  const arms: SQL[] = [sql`lower(${extracted}) = ${String(value).toLowerCase()}`];
  const numeric =
    typeof value === 'number' ? value : NUMERIC_STRING.test(value) ? Number(value) : undefined;
  if (numeric !== undefined && Number.isFinite(numeric)) {
    arms.push(sql`try_cast(${extracted} as double) = ${numeric}`);
  }
  return sql`(${sql.join(arms, sql` or `)})`;
};

/**
 * Build the WHERE conditions shared by the events list, count, and CSV export
 * queries so all three agree on what a filter matches.
 */
export const buildEventFilterConditions = (
  chainId: number,
  address: `0x${string}`,
  filters: EventQueryFilters,
): SQL[] => {
  const conditions: SQL[] = [
    eq(contractEvents.chainId, chainId),
    eq(contractEvents.contractAddress, address),
  ];

  if (filters.eventName) {
    conditions.push(eq(contractEvents.eventName, filters.eventName));
  }
  if (filters.fromBlock !== undefined) {
    conditions.push(gte(contractEvents.blockNumber, BigInt(filters.fromBlock)));
  }
  if (filters.toBlock !== undefined) {
    conditions.push(lte(contractEvents.blockNumber, BigInt(filters.toBlock)));
  }

  for (const [name, value] of Object.entries(filters.argFilters ?? {})) {
    if (JSON_PATH_SAFE_ARG_NAME.test(name)) {
      conditions.push(argFilterCondition(name, value));
    }
  }

  const topicColumns = [
    ['topic0', contractEvents.topic0],
    ['topic1', contractEvents.topic1],
    ['topic2', contractEvents.topic2],
    ['topic3', contractEvents.topic3],
  ] as const;
  for (const [key, column] of topicColumns) {
    const topic = filters.topics?.[key];
    if (topic) {
      conditions.push(eq(column, topic.toLowerCase()));
    }
  }

  return conditions;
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

// ============================================
// Range-based indexing functions
// ============================================

const getNextRangeId = async (chainId: number, address: `0x${string}`): Promise<number> => {
  const rows = await db
    .select({ maxId: sql<number>`coalesce(max(range_id), 0)` })
    .from(indexingRanges)
    .where(and(eq(indexingRanges.chainId, chainId), eq(indexingRanges.address, address)));
  return (rows[0]?.maxId ?? 0) + 1;
};

const checkRangeOverlaps = async (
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

// Creation-block lookup: known (a bigint), concluded-unknown (null), or
// FAILED (the cache read or the chain probe threw). Unknown and failed are
// different answers: a failed lookup must never be reported as "unknown"
// (which tells the user to type a start block for a contract that may be
// perfectly resolvable) nor silently replaced by a genesis default
// (invariant 9 — a failed read is not data).
type CreationBlockLookup =
  | { ok: true; creationBlock: bigint | null }
  | { ok: false; cause: unknown };

// Code + message for a failed creation-block lookup: a retryable backend
// failure, not user error. Shared by every range writer that needs the
// bound (add, update, quick-create all/first).
export const CREATION_LOOKUP_FAILED = 'creation_lookup_failed';
const CREATION_LOOKUP_FAILED_MESSAGE =
  'Contract creation block lookup failed — retry shortly, or add a range with an explicit start block';

const creationLookupFailed = (): {
  success: false;
  error: string;
  errorCode: typeof CREATION_LOOKUP_FAILED;
} => ({
  success: false,
  error: CREATION_LOOKUP_FAILED_MESSAGE,
  errorCode: CREATION_LOOKUP_FAILED,
});

const getContractCreationBlockCached = async (
  chainId: number,
  address: `0x${string}`,
): Promise<CreationBlockLookup> => {
  try {
    const rows = await db
      .select()
      .from(contractCreationInfo)
      .where(
        and(eq(contractCreationInfo.chainId, chainId), eq(contractCreationInfo.address, address)),
      )
      .limit(1);

    // != null rather than truthiness: a genesis-created contract (0n) is known.
    if (rows.length > 0 && rows[0].creationBlockNumber != null) {
      return { ok: true, creationBlock: rows[0].creationBlockNumber };
    }

    const client = await rpcManager.getClient(chainId);
    // The probe answers null when it concluded there is no boundary to
    // report (no bytecode, unsupported window); that stays "unknown".
    return { ok: true, creationBlock: await getContractCreationBlock(client, address) };
  } catch (cause) {
    logger.error({ err: cause, chainId, address }, 'Contract creation block lookup failed');
    return { ok: false, cause };
  }
};

export const addIndexingRange = async (
  chainId: number,
  address: `0x${string}`,
  range: {
    fromBlock: BlockTagInput;
    toBlock: BlockTagInput;
    direction?: RangeDirection;
    priority?: number;
  },
): Promise<{
  success: boolean;
  rangeId?: number;
  overlaps?: RangeOverlap[];
  error?: string;
  /** Set by a retryable backend failure (e.g. a failed creation-block lookup); routes map it to 503. */
  errorCode?: string;
  // Resolved concrete bounds of the stored row (success only), so quick
  // creators can report what was actually created.
  fromBlock?: number;
  toBlock?: number;
  // Set when a numeric toBlock overshot the chain head and was clamped.
  truncatedToBlock?: number;
}> => {
  const { fromBlock, toBlock, direction = 'forward', priority = 0 } = range;

  const client = await rpcManager.getClient(chainId);

  // Resolve block tags to concrete numbers once, at the boundary: rows stored
  // from now on only ever contain concrete >= 0 block numbers, so overlap
  // checks and progress math never see sentinel values.
  const resolvedFromBlock = await resolveToBlock(client, inputToStoredValue(fromBlock));
  const resolvedToBlock = await resolveToBlock(client, inputToStoredValue(toBlock));

  if (resolvedFromBlock >= resolvedToBlock) {
    return { success: false, error: 'fromBlock must be less than toBlock' };
  }

  // A numeric toBlock may overshoot the chain head (typo, a stale head in
  // the caller's UI): clamp the stored bound to the head instead of
  // walking (and polling for) blocks that cannot exist, and say so in the
  // response. Tag inputs are exempt — resolveToBlock resolves them against
  // live chain state, which is at or below the head by construction.
  let storedToBlock = resolvedToBlock;
  let truncatedToBlock: number | undefined;
  if (typeof toBlock === 'number') {
    const head = await client.getBlockNumber();
    if (resolvedToBlock > head) {
      if (resolvedFromBlock >= head) {
        return {
          success: false,
          error: `fromBlock must be below the chain head (${head})`,
        };
      }
      storedToBlock = head;
      truncatedToBlock = Number(head);
    }
  }

  const creationLookup = await getContractCreationBlockCached(chainId, address);

  // A failed lookup is reported as itself (retryable), never as an unknown
  // bound: creating the row without the clamp would answer success for a
  // validation that never ran.
  if (!creationLookup.ok) return creationLookupFailed();

  // Unknown creation block: skip the clamp rather than invent a boundary.
  if (
    creationLookup.creationBlock !== null &&
    resolvedFromBlock < creationLookup.creationBlock
  ) {
    return {
      success: false,
      error: `fromBlock cannot be before contract creation block (${creationLookup.creationBlock})`,
    };
  }

  const overlaps = await checkRangeOverlaps(chainId, address, resolvedFromBlock, storedToBlock);

  // getNextRangeId is read-then-insert (max(range_id) + 1): two concurrent
  // adds for the same (chain, address) mint the same id and the loser dies
  // on the range PK ([23505]) — previously surfaced as a raw 500. On a
  // duplicate-class failure recompute once (the winner's row is visible by
  // then) and retry the insert once; a second duplicate-class failure is a
  // real constraint problem and propagates honestly.
  const insertRangeRow = (id: number) =>
    db.insert(indexingRanges).values({
      chainId,
      address,
      rangeId: id,
      fromBlock: resolvedFromBlock,
      toBlock: storedToBlock,
      direction,
      currentBlock: null,
      status: 'pending',
      totalEventsIndexed: 0,
      errorMessage: null,
      priority,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

  let rangeId: number;
  try {
    rangeId = await getNextRangeId(chainId, address);
    await insertRangeRow(rangeId);
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    rangeId = await getNextRangeId(chainId, address);
    await insertRangeRow(rangeId);
  }

  return {
    success: true,
    rangeId,
    overlaps: overlaps.length > 0 ? overlaps : undefined,
    fromBlock: Number(resolvedFromBlock),
    toBlock: Number(storedToBlock),
    truncatedToBlock,
  };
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

export const updateIndexingRange = async (
  chainId: number,
  address: `0x${string}`,
  rangeId: number,
  updates: {
    fromBlock?: BlockTagInput;
    toBlock?: BlockTagInput;
    direction?: RangeDirection;
    priority?: number;
  },
): Promise<{
  success: boolean;
  overlaps?: RangeOverlap[];
  error?: string;
  /** Set by a retryable backend failure (e.g. a failed creation-block lookup); routes map it to 503. */
  errorCode?: string;
}> => {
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

  if (range.status === 'indexing') {
    return { success: false, error: 'Cannot update range while indexing' };
  }

  const client = await rpcManager.getClient(chainId);

  // An updated bound may be a block tag; an untouched bound may be a legacy
  // sentinel left by an older row. Resolve both so the stored row always
  // comes out with concrete numbers.
  const resolveBound = (update: BlockTagInput | undefined, current: bigint): Promise<bigint> =>
    resolveToBlock(client, update !== undefined ? inputToStoredValue(update) : Number(current));

  const newFromBlock = await resolveBound(updates.fromBlock, range.fromBlock);
  const newToBlock = await resolveBound(updates.toBlock, range.toBlock);

  if (newFromBlock >= newToBlock) {
    return { success: false, error: 'fromBlock must be less than toBlock' };
  }

  const creationLookup = await getContractCreationBlockCached(chainId, address);

  // Failed lookup: report it as retryable instead of skipping the clamp.
  if (!creationLookup.ok) return creationLookupFailed();

  // Unknown creation block: skip the clamp rather than invent a boundary.
  if (
    creationLookup.creationBlock !== null &&
    newFromBlock < creationLookup.creationBlock
  ) {
    return {
      success: false,
      error: `fromBlock cannot be before contract creation block (${creationLookup.creationBlock})`,
    };
  }

  const overlaps = await checkRangeOverlaps(chainId, address, newFromBlock, newToBlock, rangeId);

  await db
    .update(indexingRanges)
    .set({
      ...updates,
      fromBlock: newFromBlock,
      toBlock: newToBlock,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(indexingRanges.chainId, chainId),
        eq(indexingRanges.address, address),
        eq(indexingRanges.rangeId, rangeId),
      ),
    );

  return {
    success: true,
    overlaps: overlaps.length > 0 ? overlaps : undefined,
  };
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

export type QuickCreateResult = {
  success: boolean;
  rangeId?: number;
  fromBlock?: number;
  toBlock?: number;
  error?: string;
  /** Set by a retryable backend failure (e.g. a failed creation-block lookup); routes map it to 503. */
  errorCode?: string;
  // Full-history gate (createRangeAll): the create was refused because the
  // span exceeds FULL_HISTORY_GATE_BLOCKS without an explicit confirmation.
  reason?: 'full-history-unconfirmed';
  spanBlocks?: number;
  head?: number;
  // Set by addIndexingRange when the stored toBlock was clamped to the head.
  truncatedToBlock?: number;
};

// Spans beyond this many blocks (creation → head) are treated as "full
// history": indexing them is a hours-to-days commitment that quick mode
// must not start silently.
export const FULL_HISTORY_GATE_BLOCKS = 1_000_000;

export const createRangeAll = async (
  chainId: number,
  address: `0x${string}`,
  options?: {
    direction?: RangeDirection;
    priority?: number;
    confirmFullHistory?: boolean;
  },
): Promise<QuickCreateResult> => {
  const creation = await getContractCreationBlockCached(chainId, address);

  // A failed lookup must not silently become "start at genesis": that
  // answer claims full history was verified when the probe never ran.
  if (!creation.ok) return creationLookupFailed();

  // Known creation: start exactly there. Unknown: index from genesis
  // rather than refusing or guessing a boundary.
  const fromBlock = creation.creationBlock !== null ? Number(creation.creationBlock) : 0;

  const client = await rpcManager.getClient(chainId);
  const head = await client.getBlockNumber();
  const spanBlocks = Number(head) - fromBlock;

  if (spanBlocks > FULL_HISTORY_GATE_BLOCKS && options?.confirmFullHistory !== true) {
    return {
      success: false,
      error: `Indexing the full history spans about ${formatNumber(spanBlocks)} blocks — confirm with confirmFullHistory: true`,
      reason: 'full-history-unconfirmed',
      spanBlocks,
      fromBlock,
      head: Number(head),
    };
  }

  return addIndexingRange(chainId, address, {
    fromBlock,
    toBlock: 'latest',
    direction: options?.direction,
    priority: options?.priority,
  });
};

export const createRangeRecent = async (
  chainId: number,
  address: `0x${string}`,
  blockCount: number,
  options?: { direction?: RangeDirection; priority?: number },
): Promise<QuickCreateResult> => {
  const client = await rpcManager.getClient(chainId);
  const latestBlock = await client.getBlockNumber();

  const fromBlock = latestBlock >= BigInt(blockCount) ? latestBlock - BigInt(blockCount) : 0n;

  return addIndexingRange(chainId, address, {
    fromBlock: Number(fromBlock),
    toBlock: Number(latestBlock),
    direction: options?.direction ?? 'forward',
    priority: options?.priority,
  });
};

export const createRangeFirst = async (
  chainId: number,
  address: `0x${string}`,
  blockCount: number,
  options?: { direction?: RangeDirection; priority?: number },
): Promise<QuickCreateResult> => {
  const creation = await getContractCreationBlockCached(chainId, address);

  // A failed lookup is reported as itself (retryable); only a probe that
  // CONCLUDED "unknown" may tell the user to type a start block.
  if (!creation.ok) return creationLookupFailed();
  if (creation.creationBlock === null) {
    return {
      success: false,
      error: 'Contract creation block unknown — enter a start block manually',
    };
  }

  return addIndexingRange(chainId, address, {
    fromBlock: Number(creation.creationBlock),
    toBlock: Number(creation.creationBlock) + blockCount,
    direction: options?.direction ?? 'forward',
    priority: options?.priority,
  });
};

export const createRangeContinue = async (
  chainId: number,
  address: `0x${string}`,
  blockCount: number,
  options?: { direction?: RangeDirection; priority?: number },
): Promise<QuickCreateResult> => {
  const ranges = await getIndexingRanges(chainId, address);

  if (ranges.length === 0) {
    return { success: false, error: 'No previous range found. Cannot continue.' };
  }

  // Continue from the FURTHEST block any existing range reached, not from
  // the first listed range: the list is priority/createdAt-desc, so
  // ranges[0] is just the newest row and may end far below an older,
  // longer range — continuing there would silently skip the gap between
  // them. Inclusive start, same semantics catchup uses.
  const furthest = ranges.reduce((max, r) => (r.toBlock > max.toBlock ? r : max), ranges[0]);
  const continueFromBlock = Number(furthest.toBlock);
  const continueToBlock = continueFromBlock + blockCount;

  return addIndexingRange(chainId, address, {
    fromBlock: continueFromBlock,
    toBlock: continueToBlock,
    direction: options?.direction ?? furthest.direction,
    priority: options?.priority,
  });
};

// Catch up: from the furthest block any existing range reached (inclusive
// start, like Continue) up to the current chain tip, resolved to a number.
export const createRangeCatchup = async (
  chainId: number,
  address: `0x${string}`,
  options?: { direction?: RangeDirection; priority?: number },
): Promise<QuickCreateResult> => {
  const ranges = await getIndexingRanges(chainId, address);

  if (ranges.length === 0) {
    return { success: false, error: 'No previous range found. Cannot catch up.' };
  }

  const maxToBlock = ranges.reduce(
    (max, r) => (r.toBlock > max ? r.toBlock : max),
    ranges[0].toBlock,
  );

  const client = await rpcManager.getClient(chainId);
  const latestBlock = await client.getBlockNumber();

  return addIndexingRange(chainId, address, {
    fromBlock: Number(maxToBlock),
    toBlock: Number(latestBlock),
    direction: options?.direction ?? 'forward',
    priority: options?.priority,
  });
};
