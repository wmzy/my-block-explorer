import type { Context, MiddlewareHandler } from 'hono';
import { getConnInfo } from '@hono/node-server/conninfo';
import { createApiError } from '../util/api-error';

type RateLimiterConfig = {
  name: string;
  requestsPerMinute: number;
  burst: number;
};

type Bucket = {
  tokens: number;
  lastRefillMs: number;
};

const buckets = new Map<string, Bucket>();

const limiterStats = new Map<string, { hits: number; rejected: number }>();

const limiterConfigs = new Map<string, RateLimiterConfig>();

const SWEEP_INTERVAL_MS = 60_000;
const BUCKET_IDLE_TTL_MS = 300_000;

let lastSweepMs = 0;

type RateLimitPosture = 'local' | 'exposed';
let posture: RateLimitPosture = 'exposed';

export function setRateLimitPosture(next: RateLimitPosture): void {
  posture = next;
}

export function getRateLimitPosture(): RateLimitPosture {
  return posture;
}

const postureMultiplier = (): number => (posture === 'local' ? 10 : 1);

export function sweepStaleBuckets(now: number = Date.now()): number {
  let swept = 0;
  for (const [key, bucket] of buckets) {
    if (now - bucket.lastRefillMs > BUCKET_IDLE_TTL_MS) {
      buckets.delete(key);
      swept++;
    }
  }
  lastSweepMs = now;
  return swept;
}

export function resetRateLimiterState(): void {
  buckets.clear();
  limiterStats.clear();
  lastSweepMs = 0;
}

type RateLimitBucketStats = {
  name: string;
  capacity: number;
  requestsPerMinute: number;
  hits: number;
  rejected: number;
};

export function getRateLimitStats(): RateLimitBucketStats[] {
  return [...limiterConfigs.entries()]
    .map(([name, config]) => {
      const totals = limiterStats.get(name);
      return {
        name,
        capacity: config.burst * postureMultiplier(),
        requestsPerMinute: config.requestsPerMinute * postureMultiplier(),
        hits: totals?.hits ?? 0,
        rejected: totals?.rejected ?? 0,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

function recordLimiterHit(name: string, allowed: boolean): void {
  const totals = limiterStats.get(name);
  if (totals === undefined) {
    limiterStats.set(name, { hits: 1, rejected: allowed ? 0 : 1 });
    return;
  }
  totals.hits++;
  if (!allowed) totals.rejected++;
}

function normalizeClientAddress(address: string): string {
  return address.replace(/^::ffff:/, '');
}

function clientKey(c: Context): string {
  try {
    const { remote } = getConnInfo(c);
    if (remote.address) return normalizeClientAddress(remote.address);
  } catch {
    // No conninfo binding on the context — fall through to the shared key.
  }
  return 'unknown';
}

export function createRateLimiter(config: RateLimiterConfig): MiddlewareHandler {
  const { name, requestsPerMinute, burst } = config;
  if (!Number.isFinite(requestsPerMinute) || requestsPerMinute < 1) {
    throw new Error(`rate limiter "${name}": requestsPerMinute must be >= 1`);
  }
  if (!Number.isFinite(burst) || burst < 1) {
    throw new Error(`rate limiter "${name}": burst must be >= 1`);
  }

  limiterConfigs.set(name, config);

  const evaluate = (client: string, now: number): { allowed: boolean; retryAfterMs: number } => {
    const capacity = burst * postureMultiplier();
    const refillPerMs = (requestsPerMinute * postureMultiplier()) / 60_000;
    const key = `${name}|${client}`;
    const bucket = buckets.get(key);

    if (!bucket) {
      buckets.set(key, { tokens: capacity - 1, lastRefillMs: now });
      return { allowed: true, retryAfterMs: 0 };
    }

    const elapsed = Math.max(0, now - bucket.lastRefillMs);
    const tokens = Math.min(capacity, bucket.tokens + elapsed * refillPerMs);

    if (tokens + 1e-9 >= 1) {
      bucket.tokens = tokens - 1;
      bucket.lastRefillMs = now;
      return { allowed: true, retryAfterMs: 0 };
    }

    bucket.tokens = tokens;
    bucket.lastRefillMs = now;
    return { allowed: false, retryAfterMs: Math.ceil((1 - tokens) / refillPerMs) };
  };

  return async (c, next) => {
    if (process.env.RATE_LIMIT_DISABLED === '1') return next();

    const now = Date.now();
    if (now - lastSweepMs >= SWEEP_INTERVAL_MS) sweepStaleBuckets(now);

    const { allowed, retryAfterMs } = evaluate(clientKey(c), now);
    recordLimiterHit(name, allowed);
    if (allowed) return next();

    const retryAfterSeconds = Math.max(1, Math.ceil((retryAfterMs - 1) / 1000));
    c.header('Retry-After', String(retryAfterSeconds));
    return c.json(
      {
        ...createApiError(
          429,
          'rate_limited',
          `Rate limit exceeded for ${name}; retry after ${retryAfterSeconds}s.`,
        ),
        retryAfterSeconds,
      },
      429,
    );
  };
}
