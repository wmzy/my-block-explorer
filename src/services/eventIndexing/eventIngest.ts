import { sql } from 'drizzle-orm';
import { db } from '../../database/init';
import { isUniqueViolation } from '../../database/duckdb-postgres-adapter';
import { contractEvents } from '../../database/schema';
import { rpcManager } from '../RpcManager';
import { yieldToEventLoop } from '../jobRuntime';
import { decodeEventLog, type Abi, type Log } from 'viem';
import { chunk } from '../../util/chunk';
import { fetchLogsAdaptive } from '../adaptiveLogs';
import { runBoundedPool } from '../../util/boundedPool';
import { createLogger } from '../../server/logger';

const logger = createLogger('event-indexing-service');

const MAX_RETRY = 3;
const RETRY_DELAY_MS = 2000;

const MIN_LOG_SPAN_BLOCKS = 125n;

export const fetchLogsWithRetry = async (
  chainId: number,
  address: `0x${string}`,
  fromBlock: bigint,
  toBlock: bigint,
): Promise<Log[]> => {
  const client = await rpcManager.getClient(chainId);
  return fetchLogsAdaptive(client, chainId, address, fromBlock, toBlock, {
    minSpan: MIN_LOG_SPAN_BLOCKS,
    maxRetries: MAX_RETRY,
    retryDelayMs: RETRY_DELAY_MS,
    onSpanShrunk: ({ fromBlock: cursor, span, err }) =>
      logger.warn(
        { chainId, fromBlock: cursor, span, err },
        'getLogs rejected the block span (provider range cap); retrying a smaller span',
      ),
  });
};

const BLOCK_TIMESTAMP_CONCURRENCY = 8;

export const fetchBlockTimestamps = async (
  chainId: number,
  blockNumbers: bigint[],
): Promise<Map<bigint, number | null>> => {
  const client = await rpcManager.getClient(chainId);
  const map = new Map<bigint, number | null>();
  const unique = [...new Set(blockNumbers)];

  await runBoundedPool(unique, BLOCK_TIMESTAMP_CONCURRENCY, async bn => {
    try {
      const block = await client.getBlock({ blockNumber: bn });
      map.set(bn, Number(block.timestamp));
    } catch {
      map.set(bn, null);
    }
  });
  return map;
};

const DECODE_YIELD_EVERY = 200;

export const decodeLogs = async (
  logs: Log[],
  abi: Abi,
  blockTimestamps: Map<bigint, number | null>,
) => {
  const decoded: Array<{
    blockNumber: bigint;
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

  for (const batch of chunk(rows, INSERT_CHUNK_SIZE)) {
    try {
      await insertEventChunk(batch);
    } catch (err) {
      logger.warn(
        { chainId, contractAddress, rowCount: batch.length, err },
        'Event chunk insert failed; retrying rows individually',
      );
      for (const row of batch) {
        try {
          await insertEventChunk([row]);
        } catch (rowErr) {
          if (isUniqueViolation(rowErr)) {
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
