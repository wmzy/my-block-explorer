import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Hono } from 'hono';
import {
  createRateLimiter,
  resetRateLimiterState,
  sweepStaleBuckets,
} from '@/middleware/rate-limit';

type ConnInfoBindings = { incoming: { socket: { remoteAddress?: string } } };
type TestApp = Hono<{ Bindings: ConnInfoBindings }>;

const makeApp = (): TestApp => {
  const app: TestApp = new Hono();
  app.get(
    '/limited',
    createRateLimiter({ name: 'test-bucket', requestsPerMinute: 5, burst: 2 }),
    c => c.json({ ok: true }),
  );
  return app;
};

const get = (app: TestApp, ip?: string) =>
  app.request(
    '/limited',
    undefined,
    ip === undefined ? undefined : { incoming: { socket: { remoteAddress: ip } } },
  );

beforeEach(() => {
  resetRateLimiterState();
  vi.useFakeTimers();
  delete process.env.RATE_LIMIT_DISABLED;
});

afterEach(() => {
  vi.useRealTimers();
});

describe('token bucket arithmetic', () => {
  it('allows the burst, then rejects with 429 and Retry-After', async () => {
    const app = makeApp();

    expect((await get(app, '203.0.113.1')).status).toBe(200);
    expect((await get(app, '203.0.113.1')).status).toBe(200);

    const res = await get(app, '203.0.113.1');
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('12');
    expect(await res.json()).toMatchObject({
      error: 'rate_limited',
      retryAfterSeconds: 12,
    });
  });

  it('refills over time and allows again after the wait', async () => {
    const app = makeApp();
    await get(app, '203.0.113.1');
    await get(app, '203.0.113.1');
    expect((await get(app, '203.0.113.1')).status).toBe(429);

    vi.advanceTimersByTime(12_000);
    expect((await get(app, '203.0.113.1')).status).toBe(200);
    expect((await get(app, '203.0.113.1')).status).toBe(429);
  });

  it('keeps fractional refill progress across rejected polls', async () => {
    const app = makeApp();
    await get(app, '203.0.113.1');
    await get(app, '203.0.113.1');

    vi.advanceTimersByTime(4_000);
    expect((await get(app, '203.0.113.1')).status).toBe(429);
    vi.advanceTimersByTime(4_000);
    expect((await get(app, '203.0.113.1')).status).toBe(429);
    vi.advanceTimersByTime(4_000);
    expect((await get(app, '203.0.113.1')).status).toBe(200);
  });

  it('caps the bucket at the burst size after long idle', async () => {
    const app = makeApp();
    await get(app, '203.0.113.1');

    vi.advanceTimersByTime(100_000);
    expect((await get(app, '203.0.113.1')).status).toBe(200);
    expect((await get(app, '203.0.113.1')).status).toBe(200);
    expect((await get(app, '203.0.113.1')).status).toBe(429);
  });
});

describe('bucket partitioning', () => {
  it('gives each client IP its own bucket', async () => {
    const app = makeApp();

    for (const ip of ['203.0.113.1', '203.0.113.2']) {
      expect((await get(app, ip)).status).toBe(200);
      expect((await get(app, ip)).status).toBe(200);
      expect((await get(app, ip)).status).toBe(429);
    }
  });

  it('merges IPv4-mapped IPv6 with the plain IPv4 form', async () => {
    const app = makeApp();

    expect((await get(app, '::ffff:203.0.113.7')).status).toBe(200);
    expect((await get(app, '::ffff:203.0.113.7')).status).toBe(200);
    expect((await get(app, '203.0.113.7')).status).toBe(429);
  });

  it('keeps limiter names in separate buckets', async () => {
    const app = new Hono();
    app.get('/a', createRateLimiter({ name: 'limiter-a', requestsPerMinute: 60, burst: 1 }), c =>
      c.json({ ok: true }),
    );
    app.get('/b', createRateLimiter({ name: 'limiter-b', requestsPerMinute: 60, burst: 1 }), c =>
      c.json({ ok: true }),
    );

    expect((await app.request('/a')).status).toBe(200);
    expect((await app.request('/a')).status).toBe(429);
    expect((await app.request('/b')).status).toBe(200);
  });

  it('falls back to one shared bucket when no conninfo is available', async () => {
    const app = makeApp();

    expect((await get(app)).status).toBe(200);
    expect((await get(app)).status).toBe(200);
    expect((await get(app)).status).toBe(429);
  });
});

describe('stale bucket sweeping', () => {
  it('drops buckets idle past the TTL and grants a fresh burst', async () => {
    const app = makeApp();
    await get(app, '203.0.113.1');

    vi.advanceTimersByTime(300_001);
    expect(sweepStaleBuckets()).toBe(1);

    expect((await get(app, '203.0.113.1')).status).toBe(200);
    expect((await get(app, '203.0.113.1')).status).toBe(200);
    expect((await get(app, '203.0.113.1')).status).toBe(429);
  });

  it('keeps recently active buckets', async () => {
    const app = makeApp();
    await get(app, '203.0.113.1');
    await get(app, '203.0.113.1');
    await get(app, '203.0.113.2');

    vi.advanceTimersByTime(10_000);
    expect(sweepStaleBuckets()).toBe(0);
    expect((await get(app, '203.0.113.1')).status).toBe(429);
    expect((await get(app, '203.0.113.2')).status).toBe(200);
  });
});

describe('RATE_LIMIT_DISABLED switch', () => {
  it('passes everything through while disabled, then re-enables', async () => {
    const app = makeApp();
    process.env.RATE_LIMIT_DISABLED = '1';

    for (let i = 0; i < 6; i++) {
      expect((await get(app, '203.0.113.1')).status).toBe(200);
    }

    delete process.env.RATE_LIMIT_DISABLED;
    expect((await get(app, '203.0.113.1')).status).toBe(200);
    expect((await get(app, '203.0.113.1')).status).toBe(200);
    expect((await get(app, '203.0.113.1')).status).toBe(429);
  });
});

describe('factory config validation', () => {
  it('rejects nonsensical quotas at construction time', () => {
    expect(() => createRateLimiter({ name: 'x', requestsPerMinute: 0, burst: 1 })).toThrow();
    expect(() => createRateLimiter({ name: 'x', requestsPerMinute: 60, burst: 0 })).toThrow();
  });
});
