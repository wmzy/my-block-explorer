// The local single-user posture scales the public-API buckets 10x so normal
// browsing (two transfer scans + pagination) is not self-DoS'd; an exposed
// instance keeps the documented limits. Default stays 'exposed' for tests
// and embedders.
import { describe, it, expect, afterEach } from 'vitest';
import { Hono } from 'hono';
import {
  createRateLimiter,
  getRateLimitPosture,
  resetRateLimiterState,
  setRateLimitPosture,
} from '@/middleware/rate-limit';

const app = new Hono();
app.use('/probe', createRateLimiter({ name: 'posture-probe', requestsPerMinute: 1, burst: 1 }));
app.get('/probe', c => c.json({ ok: true }));

const probe = () => app.request('http://localhost/probe');

afterEach(() => {
  setRateLimitPosture('exposed');
  resetRateLimiterState();
});

describe('rate-limit posture', () => {
  it('defaults to the documented public-API limits', async () => {
    expect(getRateLimitPosture()).toBe('exposed');
    expect((await probe()).status).toBe(200);
    expect((await probe()).status).toBe(429);
  });

  it('relaxes the same limiter 10x in the local posture', async () => {
    setRateLimitPosture('local');
    for (let i = 0; i < 10; i += 1) {
      expect((await probe()).status, `request ${i + 1}`).toBe(200);
    }
    expect((await probe()).status).toBe(429);
  });
});
