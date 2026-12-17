// Host allowlist contract: loopback names always work (the default local
// topology), a rebinding hostname is rejected with the canonical envelope,
// and ALLOWED_HOSTS/HOST are the only ways to widen reachability.
import { describe, it, expect, afterEach } from 'vitest';
import { Hono } from 'hono';
import { hostGuard, isAllowedHost, isLoopbackBind } from '@/middleware/host-check';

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
  });

  it('allows a request with no Host header (embedders, app.fetch callers)', () => {
    expect(isAllowedHost(undefined, process.env)).toBe(true);
  });

  it('allows the literal non-wildcard HOST bind and flags the exposure', () => {
    process.env.HOST = 'mybox.local';
    expect(isAllowedHost('mybox.local:8201', process.env)).toBe(true);
  });
});

// Rate-limit posture comes from the BIND ADDRESS ONLY (isLoopbackBind): the
// default HOST is loopback and a loopback bind is not reachable from the
// network regardless of what Host header a client sends or what ALLOWED_HOSTS
// lists. A wildcard or non-loopback bind's requests all share the few local
// buckets, so they get the public ceiling (the proxy caveat is documented in
// middleware/rate-limit.ts).
describe('isLoopbackBind — bind-address posture', () => {
  it('unset/empty HOST means the default loopback bind → local', () => {
    delete process.env.HOST;
    expect(isLoopbackBind(process.env)).toBe(true);
    process.env.HOST = '';
    expect(isLoopbackBind(process.env)).toBe(true);
  });

  it('loopback literals and localhost (incl. bracketed/v4-mapped) → local', () => {
    for (const host of ['localhost', '127.0.0.1', '127.0.1.1', '::1', '[::1]', '::ffff:127.0.0.1']) {
      expect(isLoopbackBind({ HOST: host }), host).toBe(true);
    }
  });

  it('wildcard and non-loopback binds → exposed', () => {
    for (const host of ['0.0.0.0', '::', '[::]', '192.168.1.5', 'mybox.local']) {
      expect(isLoopbackBind({ HOST: host }), host).toBe(false);
    }
  });

  it('ALLOWED_HOSTS never affects the posture — it maps names to the bind, not reachability', () => {
    expect(isLoopbackBind({ ALLOWED_HOSTS: '192.168.1.5,explorer.lan' })).toBe(true);
    expect(isLoopbackBind({ HOST: '0.0.0.0', ALLOWED_HOSTS: '*' })).toBe(false);
  });
});
