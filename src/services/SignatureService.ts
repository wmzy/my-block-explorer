import { and, eq, inArray, sql } from 'drizzle-orm';
import { db, signatureCache } from '../database/init';
import { negativeEntryFresh, NOT_FOUND_CACHE_TTL_HOURS } from '../util/negativeCache';
import { isRecord } from '../util/isRecord';
import { fetchWithTimeout } from '../util/fetchWithTimeout';
import { createLogger } from '../server/logger';

const logger = createLogger('signature-service');

const OPENCHAIN_LOOKUP_URL = 'https://api.openchain.xyz/signature-database/v1/lookup';
const FETCH_TIMEOUT_MS = 5_000;

export type SignatureKind = 'function' | 'event';

export type SelectorLookup = {
  kind: SignatureKind;
  selector: string;
};

export type SignatureLookupOutcome =
  | { kind: SignatureKind; signatures: string[]; source: 'openchain' }
  | { kind: SignatureKind; signatures: []; notFound: true }
  | { unavailable: true };

type QueuedLookup = {
  request: SelectorLookup;
  resolve: (outcome: SignatureLookupOutcome) => void;
};

const extractNames = (entry: unknown): string[] => {
  if (!Array.isArray(entry)) return [];
  const names: string[] = [];
  for (const item of entry) {
    if (isRecord(item) && typeof item.name === 'string' && item.name.trim() !== '') {
      names.push(item.name);
    }
  }
  return names;
};

const parseStoredSignatures = (stored: string): string[] | null => {
  try {
    const parsed: unknown = JSON.parse(stored);
    if (!Array.isArray(parsed)) return null;
    const names = parsed.filter((name): name is string => typeof name === 'string');
    return names.length > 0 ? names : null;
  } catch {
    return null;
  }
};

class SignatureService {
  private readonly inflight = new Map<string, Promise<SignatureLookupOutcome>>();

  private queue: QueuedLookup[] = [];
  private flushScheduled = false;

  async lookup(requests: readonly SelectorLookup[]): Promise<Map<string, SignatureLookupOutcome>> {
    const settled = await Promise.all(
      requests.map(
        async request => [request.selector, await this.resolveSelector(request)] as const,
      ),
    );
    return new Map(settled);
  }

  private resolveSelector(request: SelectorLookup): Promise<SignatureLookupOutcome> {
    const key = `${request.kind}:${request.selector}`;
    const running = this.inflight.get(key);
    if (running) return running;

    const promise = new Promise<SignatureLookupOutcome>(resolve => {
      this.queue.push({ request, resolve });
      this.scheduleFlush();
    });
    this.inflight.set(key, promise);
    void promise.finally(() => {
      if (this.inflight.get(key) === promise) this.inflight.delete(key);
    });
    return promise;
  }

  private scheduleFlush(): void {
    if (this.flushScheduled) return;
    this.flushScheduled = true;
    queueMicrotask(() => {
      this.flushScheduled = false;
      const batch = this.queue.splice(0, this.queue.length);
      void this.runBatch(batch);
    });
  }

  private async runBatch(batch: readonly QueuedLookup[]): Promise<void> {
    const byKey = new Map<string, QueuedLookup>();
    for (const entry of batch) byKey.set(`${entry.request.kind}:${entry.request.selector}`, entry);

    const cachedRows = new Map<string, { signature: string | null; fetchedAt: Date | null }>();
    try {
      const selectors = [...byKey.values()].map(entry => entry.request.selector);
      const rows = await db
        .select()
        .from(signatureCache)
        .where(inArray(signatureCache.selector, selectors));
      for (const row of rows) {
        cachedRows.set(`${row.kind}:${row.selector}`, {
          signature: row.signature,
          fetchedAt: row.fetchedAt,
        });
      }
    } catch (error) {
      logger.warn({ err: error }, 'signature cache read failed; treating batch as misses');
    }

    const toFetch: QueuedLookup[] = [];
    for (const [key, entry] of byKey) {
      const cached = cachedRows.get(key);
      if (cached === undefined) {
        toFetch.push(entry);
        continue;
      }
      if (cached.signature !== null) {
        const names = parseStoredSignatures(cached.signature);
        if (names !== null) {
          entry.resolve({
            kind: entry.request.kind,
            signatures: names,
            source: 'openchain',
          });
          continue;
        }
        toFetch.push(entry);
        continue;
      }
      if (negativeEntryFresh(cached.fetchedAt, NOT_FOUND_CACHE_TTL_HOURS)) {
        entry.resolve({ kind: entry.request.kind, signatures: [], notFound: true });
        continue;
      }
      toFetch.push(entry);
    }

    if (toFetch.length === 0) return;

    const fetched = await this.fetchFromOpenchain(toFetch.map(entry => entry.request));

    const resolved: Array<{ entry: QueuedLookup; outcome: SignatureLookupOutcome }> = [];
    const upsertRows: Array<typeof signatureCache.$inferInsert> = [];
    for (const entry of toFetch) {
      const key = `${entry.request.kind}:${entry.request.selector}`;
      if (fetched === null) {
        resolved.push({ entry, outcome: { unavailable: true } });
        continue;
      }
      const names = fetched.get(key) ?? [];
      if (names.length === 0) {
        resolved.push({
          entry,
          outcome: { kind: entry.request.kind, signatures: [], notFound: true },
        });
        upsertRows.push({
          kind: entry.request.kind,
          selector: entry.request.selector,
          source: 'openchain',
          signature: null,
          fetchedAt: new Date(),
        });
      } else {
        resolved.push({
          entry,
          outcome: { kind: entry.request.kind, signatures: names, source: 'openchain' },
        });
        upsertRows.push({
          kind: entry.request.kind,
          selector: entry.request.selector,
          source: 'openchain',
          signature: JSON.stringify(names),
          fetchedAt: new Date(),
        });
      }
    }

    if (upsertRows.length > 0) {
      try {
        await db
          .insert(signatureCache)
          .values(upsertRows)
          .onConflictDoUpdate({
            target: [signatureCache.kind, signatureCache.selector],
            set: {
              signature: sql`excluded.signature`,
              source: sql`excluded.source`,
              fetchedAt: sql`excluded.fetched_at`,
            },
          });
      } catch (error) {
        logger.warn({ err: error }, 'failed to persist signature cache rows');
      }
    }

    for (const { entry, outcome } of resolved) entry.resolve(outcome);
  }

  private async fetchFromOpenchain(
    requests: readonly SelectorLookup[],
  ): Promise<Map<string, string[]> | null> {
    const params = new URLSearchParams();
    const functions = requests
      .filter(request => request.kind === 'function')
      .map(request => request.selector)
      .join(',');
    const events = requests
      .filter(request => request.kind === 'event')
      .map(request => request.selector)
      .join(',');
    if (functions !== '') params.set('function', functions);
    if (events !== '') params.set('event', events);
    const url = `${OPENCHAIN_LOOKUP_URL}?${params.toString()}`;

    try {
      const response = await fetchWithTimeout(
        url,
        { headers: { accept: 'application/json' } },
        FETCH_TIMEOUT_MS,
      );
      if (!response.ok) {
        logger.warn({ status: response.status }, 'openchain lookup answered non-OK');
        return null;
      }
      const payload: unknown = await response.json();
      if (!isRecord(payload) || payload.ok !== true || !isRecord(payload.result)) {
        logger.warn('openchain lookup payload failed envelope validation');
        return null;
      }
      const maps: Record<SignatureKind, Record<string, unknown>> = {
        function: isRecord(payload.result.function) ? payload.result.function : {},
        event: isRecord(payload.result.event) ? payload.result.event : {},
      };
      const results = new Map<string, string[]>();
      for (const request of requests) {
        const names = extractNames(maps[request.kind][request.selector]);
        if (names.length > 0) {
          results.set(`${request.kind}:${request.selector}`, names);
        }
      }
      return results;
    } catch (error) {
      logger.warn({ err: error }, 'openchain signature lookup failed');
      return null;
    }
  }

  async clearCache(requests: readonly SelectorLookup[]): Promise<void> {
    try {
      for (const request of requests) {
        await db
          .delete(signatureCache)
          .where(
            and(
              eq(signatureCache.kind, request.kind),
              eq(signatureCache.selector, request.selector),
            ),
          );
      }
    } catch (error) {
      logger.warn({ err: error }, 'failed to clear signature cache rows');
    }
  }
}

export const signatureService = new SignatureService();
