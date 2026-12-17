import { sql } from 'drizzle-orm';
import { db } from '../../database/init';
// Shared unique-violation predicate: the adapter owns the pg-code mapping,
// so the 23505 classification lives with it (duckdb-postgres-adapter.ts).
import { isUniqueViolation } from '../../database/duckdb-postgres-adapter';
import { contractEvents } from '../../database/schema';
import { rpcManager } from '../RpcManager';
import { yieldToEventLoop } from '../jobRuntime';
import { decodeEventLog, type Abi, type Log } from 'viem';
import { sleep } from '../../util/errorHandler';
import { chunk } from '../../util/chunk';
// Shared shrinkable-provider-error classification (formerly a conscious
// copy of AddressScanService's regex — see util/providerErrors).
import { isShrinkableProviderError } from '../../util/providerErrors';
// Persisted per-chain getLogs span ceilings (provider_limits table).
import {
  getProviderSpanCeiling,
  recordProviderSpanCeiling,
  recordProviderSpanSuccess,
} from '../providerCeilings';
// Shared-cursor bounded pool (import-free leaf) for the parallel fan-outs.
import { runBoundedPool } from '../../util/boundedPool';
// Relative path on purpose: vite.config.ts bundles the api-app backend graph
// with esbuild, which does not resolve the '@/' alias for runtime imports.
import { createLogger } from '../../server/logger';

const logger = createLogger('event-indexing-service');

const MAX_RETRY = 3;
const RETRY_DELAY_MS = 2000;

// Provider range-cap adaptation (chunk-ladder lesson). Public RPCs cap the
// block span of eth_getLogs; retrying the identical span then fails
// deterministically and turns Resume into a failure loop. On such errors the
// span halves (with a floor) and the per-chain ceiling is remembered so
// later batches — and later jobs on the same chain — start small.

// Floor for span halving: 2000 -> 1000 -> 500 -> 250 -> 125. At the floor a
// provider cap is no longer the plausible cause, so bounded identical
// retries run instead and an eventual failure surfaces honestly.
const MIN_LOG_SPAN_BLOCKS = 125n;

export const fetchLogsWithRetry = async (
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

export const fetchBlockTimestamps = async (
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
export const decodeLogs = async (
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

export const insertEvents = async (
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
