// Host allowlist contract: loopback names always work (the default local
// topology), a rebinding hostname is rejected with the canonical envelope,
// and ALLOWED_HOSTS/HOST are the only ways to widen reachability.
import { describe, it, expect, afterEach } from 'vitest';
import { Hono } from 'hono';
import { hostGuard, isAllowedHost, allowsNonLoopbackHost } from '@/middleware/host-check';

const app = new Hono();
app.use('*', hostGuard);
app.get('/api/ping', c => c.json({ ok: true }));

const ENV_KEYS = ['ALLOWED_HOSTS', 'HOST'] as const;
const saved = Object.fromEntries(ENV_KEYS.map(key => [key, process.env[key]]));

afterEach(() => {
  for (const key of ENV_KEYS) {
    const value = saved[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe('host guard', () => {
  it('allows loopback hostnames with any port', async () => {
    for (const host of ['localhost:8201', '127.0.0.1:3000', '[::1]:8201']) {
      const response = await app.request('http://localhost/api/ping', {
        headers: { Host: host },
      });
      expect(response.status, host).toBe(200);
    }
  });

  it('rejects a rebinding hostname with the canonical error envelope', async () => {
    const response = await app.request('http://localhost/api/ping', {
      headers: { Host: 'evil.example:8201' },
    });
    expect(response.status).toBe(403);
    const body = (await response.json()) as { error: string; message: string };
    expect(body.error).toBe('forbidden_host');
    expect(body.message).toContain('ALLOWED_HOSTS');
  });

  it('honours ALLOWED_HOSTS entries and tolerates ports in config', () => {
    process.env.ALLOWED_HOSTS = 'explorer.lan:8201, 192.168.1.10';
    expect(isAllowedHost('explorer.lan', process.env)).toBe(true);
    expect(isAllowedHost('192.168.1.10:8201', process.env)).toBe(true);
    expect(isAllowedHost('other.lan', process.env)).toBe(false);
  });

  it('treats ALLOWED_HOSTS=* as an explicit opt-out', () => {
    process.env.ALLOWED_HOSTS = '*';
    expect(isAllowedHost('anything.example', process.env)).toBe(true);
    expect(allowsNonLoopbackHost(process.env)).toBe(true);
  });

  it('allows a request with no Host header (embedders, app.fetch callers)', () => {
    expect(isAllowedHost(undefined, process.env)).toBe(true);
  });

  it('allows the literal non-wildcard HOST bind and flags the exposure', () => {
    process.env.HOST = 'mybox.local';
    expect(isAllowedHost('mybox.local:8201', process.env)).toBe(true);
    expect(allowsNonLoopbackHost(process.env)).toBe(true);
  });

  it('reports a loopback-only allowlist as not exposed', () => {
    delete process.env.ALLOWED_HOSTS;
    delete process.env.HOST;
    expect(allowsNonLoopbackHost(process.env)).toBe(false);
    process.env.HOST = '0.0.0.0';
    expect(allowsNonLoopbackHost(process.env)).toBe(false);
  });

  it('treats a non-loopback ALLOWED_HOSTS entry as exposed', () => {
    delete process.env.HOST;
    process.env.ALLOWED_HOSTS = '192.168.1.5';
    expect(allowsNonLoopbackHost(process.env)).toBe(true);
  });
});
