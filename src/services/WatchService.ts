import { and, eq } from 'drizzle-orm';
import type { Log } from 'viem';
import { db, watchSubscriptions, type WatchSubscriptionRecord } from '../database/init';
import { rpcManager } from './RpcManager';
import { signatureService } from './SignatureService';
import { getEffectiveRpcUrl } from '../config/chains';
import { getExternalTxLinks } from '../config/externalTools';
import {
  buildDiscordMessage,
  buildWebhookPayload,
  eventNameFromSignature,
  fetchWebhookSender,
  isDiscordWebhookUrl,
  sendWebhookWithRetry,
  shortWebhookReason,
  wellKnownEventName,
  type WebhookSender,
} from '../util/webhooks';
import { createLogger } from '../server/logger';
import { errorMessage } from '../util/errorHandler';
import { runBoundedPool } from '../util/boundedPool';
import { fetchLogsAdaptive } from './adaptiveLogs';
import { MIN_CHUNK_BLOCKS } from '../util/scanLadder';
import type { WatchFeedEvent, WatchSubscriptionView } from '@/types/watch';

const logger = createLogger('watch-service');

const WATCH_TICK_INTERVAL_MS = 4_000;

export const WATCH_GAP_BLOCK_CAP = 200;

const WATCH_MIN_LOG_SPAN_BLOCKS = BigInt(MIN_CHUNK_BLOCKS);

export const WATCH_RING_CAPACITY = 100;

const WATCH_MAX_SUBSCRIPTIONS_PER_CHAIN = 25;

const WATCH_GETLOGS_CONCURRENCY = 5;

export const WATCH_EVENTS_DEFAULT_LIMIT = 25;
export const WATCH_EVENTS_MAX_LIMIT = 100;

const WATCH_WEBHOOK_DEDUPE_CAPACITY = 1_000;

type WatchScanPlan =
  | { action: 'none' }
  | { action: 'baseline'; head: bigint }
  | {
    action: 'scan';
    from: bigint;
    to: bigint;
    skippedFrom: bigint | null;
    skippedTo: bigint | null;
  };

export function planSubscriptionScan(
  lastProcessed: bigint | null,
  head: bigint,
  gapCap: bigint | number = WATCH_GAP_BLOCK_CAP,
): WatchScanPlan {
  const cap = BigInt(gapCap);
  if (lastProcessed === null) return { action: 'baseline', head };
  if (head === lastProcessed) return { action: 'none' };
  if (head < lastProcessed) return { action: 'baseline', head };

  const gap = head - lastProcessed;
  if (gap <= cap) {
    return {
      action: 'scan',
      from: lastProcessed + 1n,
      to: head,
      skippedFrom: null,
      skippedTo: null,
    };
  }
  return {
    action: 'scan',
    from: head - cap + 1n,
    to: head,
    skippedFrom: lastProcessed + 1n,
    skippedTo: head - cap,
  };
}

export function shapeLogEvent(
  chainId: number,
  watchedAddress: string,
  log: Log,
  at: Date = new Date(),
): WatchFeedEvent {
  return {
    kind: 'log',
    chainId,
    address: watchedAddress.toLowerCase(),
    blockNumber: (log.blockNumber ?? 0n).toString(),
    txHash: log.transactionHash ?? null,
    logIndex: log.logIndex ?? null,
    topic0: log.topics[0] ?? null,
    message: null,
    at: at.toISOString(),
  };
}

export function gapMarkerEvent(
  chainId: number,
  watchedAddress: string,
  skippedFrom: bigint,
  skippedTo: bigint,
  at: Date = new Date(),
): WatchFeedEvent {
  return {
    kind: 'gap',
    chainId,
    address: watchedAddress.toLowerCase(),
    blockNumber: skippedTo.toString(),
    txHash: null,
    logIndex: null,
    topic0: null,
    message: `monitoring lagged; blocks ${skippedFrom.toString()}–${skippedTo.toString()} unchecked`,
    at: at.toISOString(),
  };
}

async function sweepLogs(
  client: Pick<Awaited<ReturnType<typeof rpcManager.getClient>>, 'getLogs'>,
  chainId: number,
  address: `0x${string}`,
  fromBlock: bigint,
  toBlock: bigint,
): Promise<Log[]> {
  return fetchLogsAdaptive(client, chainId, address, fromBlock, toBlock, {
    minSpan: WATCH_MIN_LOG_SPAN_BLOCKS,
    onSpanShrunk: ({ fromBlock: cursor, span, err }) =>
      logger.warn(
        { err, chainId, address, fromBlock: cursor, span },
        'getLogs rejected the block span (provider range cap); retrying a smaller span',
      ),
  });
}

export class WatchEventRing {
  private readonly events: WatchFeedEvent[] = [];

  constructor(public readonly capacity: number) {}

  push(event: WatchFeedEvent): void {
    this.events.unshift(event);
    if (this.events.length > this.capacity) {
      this.events.length = this.capacity;
    }
  }

  newestFirst(limit: number): WatchFeedEvent[] {
    return this.events.slice(0, Math.max(0, limit));
  }

  get size(): number {
    return this.events.length;
  }
}

export function toSubscriptionView(row: WatchSubscriptionRecord): WatchSubscriptionView {
  return {
    chainId: row.chainId,
    address: row.address.toLowerCase(),
    label: row.label ?? null,
    lastProcessedBlock:
      row.lastProcessedBlock !== null && row.lastProcessedBlock !== undefined
        ? row.lastProcessedBlock.toString()
        : null,
    webhookUrl: row.webhookUrl ?? null,
    webhookStatus: row.webhookStatus ?? null,
    webhookLastAt: row.webhookLastAt instanceof Date ? row.webhookLastAt.toISOString() : null,
    createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : null,
    updatedAt: row.updatedAt instanceof Date ? row.updatedAt.toISOString() : null,
  };
}

type WatchUpsertResult =
  | { ok: true; subscription: WatchSubscriptionView }
  | { ok: false; error: 'rpc_unavailable' | 'watch_full'; message: string };

const webhookHostForLog = (url: string): string => {
  try {
    return new URL(url).host;
  } catch {
    return '(invalid url)';
  }
};

type WebhookEventNameResolver = (
  topic0s: readonly string[],
) => Promise<Map<string, string>>;

const resolveEventNamesFromSignatureDb: WebhookEventNameResolver = async topic0s => {
  const outcomes = await signatureService.lookup(
    topic0s.map(selector => ({ kind: 'event' as const, selector })),
  );
  const names = new Map<string, string>();
  for (const [selector, outcome] of outcomes) {
    if (!('signatures' in outcome)) continue;
    const name = eventNameFromSignature(outcome.signatures[0] ?? '');
    if (name !== null) names.set(selector, name);
  }
  return names;
};

export class WatchService {
  private rings = new Map<number, WatchEventRing>();
  private listeners = new Map<number, Set<(event: WatchFeedEvent) => void>>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private ticking = false;
  private rpcMissingChains = new Set<number>();
  private readonly webhookSender: WebhookSender;
  private readonly eventNameResolver: WebhookEventNameResolver;
  private readonly deliveredWebhookIds = new Set<string>();

  constructor(
    options: { webhookSender?: WebhookSender; eventNameResolver?: WebhookEventNameResolver } = {},
  ) {
    this.webhookSender = options.webhookSender ?? fetchWebhookSender;
    this.eventNameResolver = options.eventNameResolver ?? resolveEventNamesFromSignatureDb;
  }

  start(): void {
    if (this.timer !== null) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, WATCH_TICK_INTERVAL_MS);
    if (this.timer.unref) {
      this.timer.unref();
    }
  }

  stop(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  isRunning(): boolean {
    return this.timer !== null;
  }

  subscribeChainEvents(chainId: number, listener: (event: WatchFeedEvent) => void): () => void {
    let set = this.listeners.get(chainId);
    if (set === undefined) {
      set = new Set();
      this.listeners.set(chainId, set);
    }
    set.add(listener);
    return () => {
      set.delete(listener);
      if (set.size === 0) this.listeners.delete(chainId);
    };
  }

  recentEvents(chainId: number, limit: number): WatchFeedEvent[] {
    return this.ringFor(chainId).newestFirst(limit);
  }

  async listSubscriptions(chainId: number): Promise<WatchSubscriptionView[]> {
    const rows = await this.selectRows().where(eq(watchSubscriptions.chainId, chainId));
    return rows.map(toSubscriptionView);
  }

  async upsertSubscription(
    chainId: number,
    address: `0x${string}`,
    label: string | null,
    webhookUrl: string | null | undefined = undefined,
  ): Promise<WatchUpsertResult> {
    const effectiveUrl = getEffectiveRpcUrl(chainId, rpcManager.getUserRpcConfig(chainId));
    if (effectiveUrl === '') {
      return {
        ok: false,
        error: 'rpc_unavailable',
        message: `Chain ${chainId} has no RPC URL configured — set one (⚙ RPC panel or POST /api/rpc-configs) before subscribing`,
      };
    }
    try {
      await rpcManager.getClient(chainId);
    } catch {
      return {
        ok: false,
        error: 'rpc_unavailable',
        message: `No RPC client available for chain ${chainId} — set a working RPC URL (⚙ RPC panel or POST /api/rpc-configs) before subscribing`,
      };
    }

    const existingRows = await this.selectRows().where(eq(watchSubscriptions.chainId, chainId));
    const existing = existingRows.find(row => row.address === address);
    if (existing === undefined && existingRows.length >= WATCH_MAX_SUBSCRIPTIONS_PER_CHAIN) {
      return {
        ok: false,
        error: 'watch_full',
        message: `Watch limit reached for chain ${chainId} (${WATCH_MAX_SUBSCRIPTIONS_PER_CHAIN} addresses) — remove one before adding another`,
      };
    }

    const now = new Date();
    await db
      .insert(watchSubscriptions)
      .values({
        chainId,
        address,
        label,
        lastProcessedBlock: null,
        webhookUrl: webhookUrl ?? null,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [watchSubscriptions.chainId, watchSubscriptions.address],
        set:
          webhookUrl !== undefined
            ? { label, webhookUrl, webhookStatus: null, webhookLastAt: null, updatedAt: now }
            : { label, updatedAt: now },
      });

    const webhookChanged = webhookUrl !== undefined;
    return {
      ok: true,
      subscription: {
        chainId,
        address: address.toLowerCase(),
        label,
        lastProcessedBlock:
          existing?.lastProcessedBlock !== null && existing?.lastProcessedBlock !== undefined
            ? existing.lastProcessedBlock.toString()
            : null,
        webhookUrl: webhookChanged ? webhookUrl : (existing?.webhookUrl ?? null),
        webhookStatus: webhookChanged ? null : (existing?.webhookStatus ?? null),
        webhookLastAt: webhookChanged
          ? null
          : existing?.webhookLastAt instanceof Date
            ? existing.webhookLastAt.toISOString()
            : null,
        createdAt:
          existing?.createdAt instanceof Date
            ? existing.createdAt.toISOString()
            : now.toISOString(),
        updatedAt: now.toISOString(),
      },
    };
  }

  async removeSubscription(chainId: number, address: `0x${string}`): Promise<boolean> {
    const rows = await this.selectRows().where(
      and(eq(watchSubscriptions.chainId, chainId), eq(watchSubscriptions.address, address)),
    );
    if (rows.length === 0) return false;
    await db
      .delete(watchSubscriptions)
      .where(and(eq(watchSubscriptions.chainId, chainId), eq(watchSubscriptions.address, address)));
    return true;
  }

  async tick(): Promise<void> {
    if (this.ticking) return;
    this.ticking = true;
    try {
      const rows = await this.selectRows();
      if (rows.length === 0) return;

      const byChain = new Map<number, WatchSubscriptionRecord[]>();
      for (const row of rows) {
        const list = byChain.get(row.chainId);
        if (list === undefined) byChain.set(row.chainId, [row]);
        else list.push(row);
      }
      for (const [chainId, subs] of byChain) {
        await this.tickChain(chainId, subs);
      }
    } catch (err) {
      logger.warn({ err }, 'Watch tick failed; skipping this tick');
    } finally {
      this.ticking = false;
    }
  }

  private async tickChain(chainId: number, subs: WatchSubscriptionRecord[]): Promise<void> {
    let client: Awaited<ReturnType<typeof rpcManager.getClient>>;
    let head: bigint;
    try {
      client = await rpcManager.getClient(chainId);
      head = await client.getBlockNumber();
      this.rpcMissingChains.delete(chainId);
    } catch (err) {
      if (!this.rpcMissingChains.has(chainId)) {
        logger.warn(
          { err, chainId },
          'Watch tick skipping chain: no working RPC client (a subscription write on such a chain is rejected; configure an RPC URL to resume watching)',
        );
        this.rpcMissingChains.add(chainId);
      }
      return;
    }

    await runBoundedPool(subs, WATCH_GETLOGS_CONCURRENCY, async sub => {
      try {
        await this.scanSubscription(client, chainId, sub, head);
      } catch (err) {
        logger.warn(
          { err, chainId, address: sub.address },
          'Watch sweep failed for one subscription; range retried next tick',
        );
      }
    });
  }

  private async scanSubscription(
    client: Awaited<ReturnType<typeof rpcManager.getClient>>,
    chainId: number,
    sub: WatchSubscriptionRecord,
    head: bigint,
  ): Promise<void> {
    const plan = planSubscriptionScan(sub.lastProcessedBlock ?? null, head);
    if (plan.action === 'none') return;

    if (plan.action === 'baseline') {
      await db
        .update(watchSubscriptions)
        .set({ lastProcessedBlock: head, updatedAt: new Date() })
        .where(
          and(eq(watchSubscriptions.chainId, chainId), eq(watchSubscriptions.address, sub.address)),
        );
      return;
    }

    const at = new Date();
    const events: WatchFeedEvent[] = [];
    if (plan.skippedFrom !== null && plan.skippedTo !== null) {
      events.push(gapMarkerEvent(chainId, sub.address, plan.skippedFrom, plan.skippedTo, at));
    }
    const logs = await sweepLogs(
      client,
      chainId,
      sub.address as `0x${string}`,
      plan.from,
      plan.to,
    );
    for (const log of logs) {
      events.push(shapeLogEvent(chainId, sub.address, log, at));
    }

    this.publish(chainId, events);

    if (sub.webhookUrl) {
      await this.deliverWebhooks(chainId, sub, logs);
    }

    await db
      .update(watchSubscriptions)
      .set({ lastProcessedBlock: head, updatedAt: new Date() })
      .where(
        and(eq(watchSubscriptions.chainId, chainId), eq(watchSubscriptions.address, sub.address)),
      );
  }

  private async deliverWebhooks(
    chainId: number,
    sub: WatchSubscriptionRecord,
    logs: Log[],
  ): Promise<void> {
    const url = sub.webhookUrl;
    if (url === null || url === undefined || url === '') return;

    const discord = isDiscordWebhookUrl(url);
    let failure: string | null = null;
    let attempted = false;
    let lastAttemptAt = new Date();

    let resolvedEventNames = new Map<string, string>();
    const unknownTopic0s = [
      ...new Set(
        logs
          .map(log => log.topics[0])
          .filter(
            (topic0): topic0 is `0x${string}` =>
              topic0 !== null && topic0 !== undefined && wellKnownEventName(topic0) === null,
          ),
      ),
    ];
    if (unknownTopic0s.length > 0) {
      try {
        resolvedEventNames = await this.eventNameResolver(unknownTopic0s);
      } catch {
        resolvedEventNames = new Map();
      }
    }

    for (const log of logs) {
      const payload = buildWebhookPayload(
        chainId,
        sub.address,
        log,
        new Date(),
        resolvedEventNames,
      );
      if (this.deliveredWebhookIds.has(payload.id)) continue;

      const body = discord
        ? buildDiscordMessage(
            payload,
            payload.transactionHash !== null
              ? (getExternalTxLinks(chainId, payload.transactionHash)[0]?.url ?? null)
              : null,
          )
        : payload;
      attempted = true;
      lastAttemptAt = new Date();
      try {
        const result = await sendWebhookWithRetry(url, body, this.webhookSender);
        if (result.ok) {
          this.rememberDeliveredWebhookId(payload.id);
          continue;
        }
        failure = result.reason;
        logger.warn(
          { chainId, address: sub.address, host: webhookHostForLog(url), reason: result.reason },
          'Watch webhook delivery failed after its retry; status recorded on the subscription',
        );
      } catch (err) {
        failure = shortWebhookReason(errorMessage(err, 'delivery crashed'));
        logger.warn(
          { err, chainId, address: sub.address, host: webhookHostForLog(url) },
          'Watch webhook delivery threw (sender contract violated); recorded and skipped',
        );
      }
    }

    if (!attempted) return;
    await db
      .update(watchSubscriptions)
      .set({
        webhookStatus: failure !== null ? `failed: ${failure}` : 'ok',
        webhookLastAt: lastAttemptAt,
        updatedAt: lastAttemptAt,
      })
      .where(
        and(eq(watchSubscriptions.chainId, chainId), eq(watchSubscriptions.address, sub.address)),
      );
  }

  private rememberDeliveredWebhookId(id: string): void {
    this.deliveredWebhookIds.add(id);
    if (this.deliveredWebhookIds.size > WATCH_WEBHOOK_DEDUPE_CAPACITY) {
      const oldest = this.deliveredWebhookIds.values().next().value;
      if (oldest !== undefined) this.deliveredWebhookIds.delete(oldest);
    }
  }

  private publish(chainId: number, events: WatchFeedEvent[]): void {
    if (events.length === 0) return;
    const ring = this.ringFor(chainId);
    for (const event of events) ring.push(event);
    const set = this.listeners.get(chainId);
    if (set === undefined) return;
    for (const event of events) {
      for (const listener of set) listener(event);
    }
  }

  private ringFor(chainId: number): WatchEventRing {
    let ring = this.rings.get(chainId);
    if (ring === undefined) {
      ring = new WatchEventRing(WATCH_RING_CAPACITY);
      this.rings.set(chainId, ring);
    }
    return ring;
  }

  private selectRows() {
    return db.select().from(watchSubscriptions);
  }
}

export const watchService = new WatchService();
