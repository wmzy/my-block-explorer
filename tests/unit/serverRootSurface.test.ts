// The root app (src/server.ts createRootApp) is the ONE app every socket
// request enters — API JSON, static assets, SPA documents, sw.js and the
// rejections alike. Two contracts live there and nowhere else:
//  1. response hardening: the narrow header set in SECURE_HEADERS
//     (anti-framing, nosniff, referrer policy, denied powerful features)
//     on every response;
//  2. the Host allowlist ABOVE the whole stack. It used to live only
//     inside api-app, so `/`, `/index.html`, `/assets/…` and `/sw.js`
//     answered any Host header — a DNS-rebinding page could read the
//     operator's local UI. API-only hosts are unaffected because
//     api-app keeps its own hostGuard for direct importers.
import { describe, it, expect, vi } from 'vitest';
import { Hono } from 'hono';

// src/server.ts pulls the whole server graph at import time (api-app,
// DuckDB, watch tickers). The helpers under test need none of it.
vi.mock('@/api-app', () => ({
  default: { fetch: vi.fn() },
  reconcileStartupState: vi.fn(),
  startStartupReorgSweep: vi.fn(),
  API_ENDPOINT_DIRECTORY: [],
}));
vi.mock('@/database/drizzle', () => ({ db: { $client: { end: vi.fn() } } }));
vi.mock('@/services/WatchService', () => ({ watchService: { start: vi.fn(), stop: vi.fn() } }));
vi.mock('@/services/reorgReconciler', () => ({
  startReorgReconciler: vi.fn(),
  stopReorgReconciler: vi.fn(),
}));
vi.mock('@/services/jobRuntime', () => ({ abortAllJobs: vi.fn() }));
vi.mock('@/services/selfDestruct', () => ({ registerSelfDestructCloser: vi.fn() }));

const { createRootApp, listenErrorMessage } = await import('@/server');

// The surface stands in for whatever server.ts chose to serve: the API app,
// or the static-frontend wrapper around it.
const buildSurface = (): Hono => {
  const surface = new Hono();
  surface.get('/api/health', c => c.json({ status: 'ok' }));
  surface.get('/', c => c.html('<!doctype html><html>root</html>'));
  surface.get('/index.html', c => c.html('<!doctype html><html>root</html>'));
  surface.get('/assets/app-abc12345.js', c =>
    c.body('console.log(1)', 200, { 'content-type': 'text/javascript' }),
  );
  surface.get('/sw.js', c => c.body('// sw', 200, { 'content-type': 'text/javascript' }));
  surface.notFound(c => c.json({ error: 'not_found' }, 404));
  return surface;
};

const rootApp = () => {
  const surface = buildSurface();
  return createRootApp(surface.fetch);
};

// Paths a rebinding page must never reach: the API, the document routes,
// a built asset and the service worker.
const STATIC_PATHS = ['/', '/index.html', '/assets/app-abc12345.js', '/sw.js', '/api/health'];

const expectHardened = (response: Response, label: string): void => {
  expect(response.headers.get('x-frame-options'), label).toBe('DENY');
  expect(response.headers.get('x-content-type-options'), label).toBe('nosniff');
  expect(response.headers.get('referrer-policy'), label).toBe(
    'strict-origin-when-cross-origin',
  );
  expect(response.headers.get('content-security-policy'), label).toBe('frame-ancestors \'none\'');
  expect(response.headers.get('permissions-policy'), label).toBe(
    'camera=(), geolocation=(), microphone=()',
  );
  // secureHeaders removes the framework fingerprint by default.
  expect(response.headers.get('x-powered-by'), label).toBeNull();
  // Headers that would change behavior beyond this app's contract stay OFF.
  expect(response.headers.get('strict-transport-security'), label).toBeNull();
  expect(response.headers.get('cross-origin-resource-policy'), label).toBeNull();
  expect(response.headers.get('cross-origin-opener-policy'), label).toBeNull();
};

describe('createRootApp — response hardening', () => {
  it('applies the header set to API, document, asset, sw.js, 403 and 404 responses', async () => {
    const app = rootApp();
    for (const path of STATIC_PATHS) {
      expectHardened(await app.request(path), path);
    }
    expectHardened(await app.request('/does-not-exist'), '404');
    expectHardened(
      await app.request('/api/health', { headers: { Host: 'evil.example:8201' } }),
      '403',
    );
  });

  it('keeps the narrow posture: no full CSP is invented, only anti-framing', async () => {
    const response = await rootApp().request('/');
    const csp = response.headers.get('content-security-policy') ?? '';
    expect(csp).toBe('frame-ancestors \'none\'');
    expect(csp).not.toContain('script-src');
  });
});

describe('createRootApp — Host allowlist above the whole surface', () => {
  it('rejects a rebinding Host on every static path with the canonical envelope', async () => {
    const app = rootApp();
    for (const path of STATIC_PATHS) {
      const response = await app.request(path, { headers: { Host: 'evil.example:8201' } });
      expect(response.status, path).toBe(403);
      const body = (await response.json()) as { error: string; message: string };
      expect(body.error, path).toBe('forbidden_host');
      expect(body.message, path).toContain('ALLOWED_HOSTS');
    }
  });

  it('lets loopback Hosts through to the surface untouched', async () => {
    const app = rootApp();
    for (const host of ['localhost:8201', '127.0.0.1:8201', '[::1]:8201']) {
      const health = await app.request('/api/health', { headers: { Host: host } });
      expect(health.status, host).toBe(200);
      expect(await health.json()).toEqual({ status: 'ok' });
    }
  });

  it('honours an ALLOWED_HOSTS entry above the surface too', async () => {
    const previous = process.env.ALLOWED_HOSTS;
    process.env.ALLOWED_HOSTS = 'explorer.lan:8201';
    try {
      const app = rootApp();
      expect((await app.request('/sw.js', { headers: { Host: 'explorer.lan:8201' } })).status).toBe(
        200,
      );
      expect((await app.request('/sw.js', { headers: { Host: 'other.lan' } })).status).toBe(403);
    } finally {
      if (previous === undefined) delete process.env.ALLOWED_HOSTS;
      else process.env.ALLOWED_HOSTS = previous;
    }
  });
});

describe('listenErrorMessage', () => {
  const errno = (code: string, message = code): NodeJS.ErrnoException =>
    Object.assign(new Error(message), { code });

  it('names the port, the cause and the way out for EADDRINUSE', () => {
    const message = listenErrorMessage(errno('EADDRINUSE', 'listen EADDRINUSE: address already in use'),
      { host: '127.0.0.1', port: 8201 });

    expect(message).toContain('127.0.0.1:8201');
    expect(message).toContain('already in use');
    expect(message).toContain('lsof -i :8201');
    expect(message).toContain('--port');
    // One line: no stack frames from the original error.
    expect(message).not.toContain('\n');
    expect(message).not.toContain('    at ');
  });

  it('explains privileged-port and unassigned-address failures', () => {
    expect(listenErrorMessage(errno('EACCES'), { host: '0.0.0.0', port: 80 })).toContain(
      'permission denied',
    );
    expect(listenErrorMessage(errno('EADDRNOTAVAIL'), { host: '10.0.0.9', port: 8201 })).toContain(
      'not assigned to this machine',
    );
  });

  it('falls back to the errno code and message for other failures', () => {
    const message = listenErrorMessage(errno('ENOSYS', 'unsupported'), { host: '::', port: 9000 });
    expect(message).toContain('ENOSYS');
    expect(message).toContain('unsupported');
  });
});
