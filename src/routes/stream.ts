import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { HTTPException } from 'hono/http-exception';
import type { Block, PublicClient } from 'viem';
import { createLogger } from '../server/logger';
import { getValidatedChainId } from '../server/validation';
import { rpcManager } from '../services/RpcManager';
import { watchService } from '../services/WatchService';
import type { WatchFeedEvent } from '@/types/watch';
import { createRateLimiter } from '../middleware/rate-limit';
import type { LiveBlockPayload } from '@/types/blockchain';

const logger = createLogger('stream-routes');

const app = new Hono();

const BLOCK_STREAM_POLL_INTERVAL_MS = 1_000;

const BLOCK_STREAM_HEARTBEAT_MS = 15_000;

const BLOCK_STREAM_MAX_CATCHUP = 10;

const BLOCK_STREAM_MAX_CONSECUTIVE_ERRORS = 10;

const BLOCK_STREAM_WATCH_QUEUE_CAP = 1_000;

app.use(
  '/chains/:chainId/blocks/stream',
  createRateLimiter({ name: 'blocks-stream', requestsPerMinute: 12, burst: 6 }),
);

const toPayload = (block: Block): LiveBlockPayload | null => {
  if (block.number === null || block.hash === null) return null;
  return {
    number: block.number.toString(),
    hash: block.hash,
    parentHash: block.parentHash,
    timestamp: block.timestamp.toString(),
    miner: block.miner,
    transactionCount: block.transactions.length,
    gasUsed: block.gasUsed.toString(),
    gasLimit: block.gasLimit.toString(),
    baseFeePerGas:
      block.baseFeePerGas !== undefined && block.baseFeePerGas !== null
        ? block.baseFeePerGas.toString()
        : undefined,
    sizeBytes: block.size != null ? Number(block.size) : undefined,
  };
};

const errorEvent = (payload: { error: string; message: string }) => JSON.stringify(payload);

app.get('/chains/:chainId/blocks/stream', c => {
  let chainId: number;
  try {
    chainId = getValidatedChainId(c.req.param('chainId'));
  } catch (e) {
    const message = e instanceof HTTPException ? e.message : 'Invalid chain ID';
    logger.warn({ message }, 'Block stream requested for an invalid chain');
    return streamSSE(c, async stream => {
      await stream.writeSSE({
        event: 'error',
        data: errorEvent({ error: 'invalid_chain', message }),
      });
    });
  }

  const signal = c.req.raw.signal;

  return streamSSE(c, async stream => {
    void stream.write(': connected\n\n');

    let client: PublicClient;
    try {
      client = await rpcManager.getClient(chainId);
    } catch (err) {
      logger.error({ err, chainId }, 'Block stream could not get an RPC client');
      await stream.writeSSE({
        event: 'error',
        data: errorEvent({
          error: 'rpc_unavailable',
          message: `No RPC client available for chain ${chainId}`,
        }),
      });
      return;
    }

    let lastEmitted: bigint | null = null;
    let consecutiveErrors = 0;
    let lastWriteMs = Date.now();

    const pendingWatch: WatchFeedEvent[] = [];
    let droppedWatchEvents = 0;
    const unsubscribeWatch = watchService.subscribeChainEvents(chainId, event => {
      pendingWatch.push(event);
      if (pendingWatch.length > BLOCK_STREAM_WATCH_QUEUE_CAP) {
        pendingWatch.splice(0, pendingWatch.length - BLOCK_STREAM_WATCH_QUEUE_CAP);
        droppedWatchEvents += 1;
      }
    });

    try {
      while (!signal.aborted && !stream.aborted && !stream.closed) {
        while (pendingWatch.length > 0) {
          const event = pendingWatch.shift()!;
          await stream.writeSSE({ event: 'watch', data: JSON.stringify(event) });
          lastWriteMs = Date.now();
        }
        if (droppedWatchEvents > 0) {
          logger.warn(
            { chainId, dropped: droppedWatchEvents, queueCap: BLOCK_STREAM_WATCH_QUEUE_CAP },
            'Block stream watch queue overflowed; dropped the oldest events',
          );
          droppedWatchEvents = 0;
        }

        let head: bigint;
        try {
          head = await client.getBlockNumber();
          consecutiveErrors = 0;
        } catch (err) {
          consecutiveErrors++;
          if (consecutiveErrors >= BLOCK_STREAM_MAX_CONSECUTIVE_ERRORS) {
            logger.error(
              { err, chainId, consecutiveErrors },
              'Block stream giving up after repeated head-poll failures',
            );
            await stream.writeSSE({
              event: 'error',
              data: errorEvent({
                error: 'rpc_failed',
                message: `Chain ${chainId} head polls failed ${consecutiveErrors} times in a row`,
              }),
            });
            return;
          }
          await stream.sleep(BLOCK_STREAM_POLL_INTERVAL_MS);
          continue;
        }

        if (lastEmitted === null) {
          lastEmitted = head;
        } else if (head < lastEmitted) {
          logger.warn(
            { chainId, lastEmitted: lastEmitted.toString(), head: head.toString() },
            'Block stream head moved backwards (reorg); resyncing baseline',
          );
          lastEmitted = head;
        } else if (head > lastEmitted) {
          const gap: bigint = head - lastEmitted;
          const from: bigint =
            gap > BigInt(BLOCK_STREAM_MAX_CATCHUP)
              ? head - BigInt(BLOCK_STREAM_MAX_CATCHUP - 1)
              : lastEmitted + 1n;
          for (let n: bigint = from; n <= head; n++) {
            if (signal.aborted || stream.aborted) return;
            try {
              const block = await client.getBlock({ blockNumber: n });
              const payload = toPayload(block);
              if (payload) {
                await stream.writeSSE({ event: 'block', data: JSON.stringify(payload) });
                lastWriteMs = Date.now();
              }
              lastEmitted = n;
            } catch (err) {
              logger.warn(
                { err, chainId, blockNumber: n.toString() },
                'Block stream could not fetch a new block; will retry next cycle',
              );
              break;
            }
          }
        }

        if (Date.now() - lastWriteMs >= BLOCK_STREAM_HEARTBEAT_MS) {
          await stream.write(`: heartbeat ${Date.now()}\n\n`);
          lastWriteMs = Date.now();
        }

        await stream.sleep(BLOCK_STREAM_POLL_INTERVAL_MS);
      }
    } finally {
      unsubscribeWatch();
    }
  });
});

export default app;
