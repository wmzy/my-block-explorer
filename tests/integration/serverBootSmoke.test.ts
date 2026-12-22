import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { request } from 'undici';
import { createRequire } from 'node:module';

type ServerHandle = Awaited<ReturnType<typeof import('@/server').createServer>>['server'];

const tempDir = mkdtempSync(join(tmpdir(), 'server-boot-smoke-'));
vi.stubEnv('DATABASE_URL', `duckdb://${join(tempDir, 'blockchain.db')}`);
vi.stubEnv('ADMIN_TOKEN', '');
vi.stubEnv('ENABLE_DEBUG_API', '');

const sigtermBefore = process.listeners('SIGTERM');
const sigintBefore = process.listeners('SIGINT');

const packageVersion: string = createRequire(import.meta.url)('../../package.json').version;

const staticDir = mkdtempSync(join(tmpdir(), 'server-boot-static-'));
mkdirSync(join(staticDir, 'assets'), { recursive: true });
writeFileSync(
  join(staticDir, 'index.html'),
  '<!doctype html><html><head><title>Boot smoke</title></head><body><div id="root"></div></body></html>',
);
writeFileSync(join(staticDir, 'assets', 'app-MIDeasQ7.js'), 'console.warn("boot smoke");\n');
writeFileSync(join(staticDir, 'sw.js'), '// boot smoke service worker\n');
writeFileSync(join(staticDir, 'manifest.webmanifest'), '{"name":"boot smoke"}');

const STATIC_PATHS = ['/', '/index.html', '/assets/app-MIDeasQ7.js', '/sw.js', '/api/health'];

let server: ServerHandle | undefined;
let port = 0;

const handle = (): ServerHandle => {
  if (!server) throw new Error('server was not booted in beforeAll');
  return server;
};

beforeAll(async () => {
  const { createServer } = await import('@/server');
  const started = await createServer({ port: 0, serveStaticDir: staticDir });
  server = started.server;

  if (!server.listening) await once(server, 'listening');

  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error(`unexpected server address: ${String(address)}`);
  }
  port = address.port;
}, 60_000);

afterAll(async () => {
  for (const listener of process.listeners('SIGTERM')) {
    if (!sigtermBefore.includes(listener)) process.removeListener('SIGTERM', listener);
  }
  for (const listener of process.listeners('SIGINT')) {
    if (!sigintBefore.includes(listener)) process.removeListener('SIGINT', listener);
  }
  const s = server;
  if (s?.listening) {
    if ('closeAllConnections' in s) s.closeAllConnections();
    await new Promise<void>(resolve => s.close(() => resolve()));
  }
  const { db } = await import('@/database/init');
  await db.$client.end?.();
  rmSync(tempDir, { recursive: true, force: true });
  rmSync(staticDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
}, 60_000);

describe('server boot smoke (real createServer, ephemeral port, temp DuckDB)', () => {
  it('serves GET /api/health with the documented shape over a real socket', async () => {
    const { statusCode, body } = await request(`http://127.0.0.1:${port}/api/health`);

    expect(statusCode).toBe(200);
    const health = (await body.json()) as Record<string, unknown>;
    expect(health).toEqual({
      status: 'ok',
      adminTokenConfigured: false,
      debugApiEnabled: false,
      version: packageVersion,
      timestamp: expect.any(String),
    });
    expect(handle().listening).toBe(true);
  });

  it('hardens every response on the composed static surface', async () => {
    for (const path of STATIC_PATHS) {
      const { statusCode, headers } = await request(`http://127.0.0.1:${port}${path}`);
      expect(statusCode, path).toBe(200);
      expect(headers['x-frame-options'], path).toBe('DENY');
      expect(headers['x-content-type-options'], path).toBe('nosniff');
      expect(headers['referrer-policy'], path).toBe('strict-origin-when-cross-origin');
      expect(headers['content-security-policy'], path).toBe('frame-ancestors \'none\'');
      expect(headers['permissions-policy'], path).toBe(
        'camera=(), geolocation=(), microphone=()',
      );
      expect(headers['x-powered-by'], path).toBeUndefined();
    }
  });

  it('rejects a rebinding Host on static paths and the API alike', async () => {
    for (const path of STATIC_PATHS) {
      const { statusCode, body } = await request(`http://127.0.0.1:${port}${path}`, {
        headers: { host: 'evil.example:8201' },
      });
      expect(statusCode, path).toBe(403);
      const rejected = (await body.json()) as Record<string, unknown>;
      expect(rejected.error, path).toBe('forbidden_host');
    }
  });

  it('serves the static layer with the documented cache split', async () => {
    const asset = await request(`http://127.0.0.1:${port}/assets/app-MIDeasQ7.js`);
    expect(asset.headers['cache-control']).toBe('public, max-age=31536000, immutable');

    const sw = await request(`http://127.0.0.1:${port}/sw.js`);
    expect(sw.headers['cache-control']).toBe('no-cache');

    const manifest = await request(`http://127.0.0.1:${port}/manifest.webmanifest`);
    expect(manifest.headers['cache-control']).toBe('no-cache');

    const document = await request(`http://127.0.0.1:${port}/`);
    expect(document.headers['cache-control']).toBe('no-cache');

    const deepLink = await request(`http://127.0.0.1:${port}/chain/1`, {
      headers: { accept: 'text/html' },
    });
    expect(deepLink.statusCode).toBe(200);
    expect(deepLink.headers['cache-control']).toBe('no-cache');
  });

  it('shuts down gracefully on the SIGTERM handler: listener closed, force-exit timer cleared', async () => {
    const added = process.listeners('SIGTERM').filter(l => !sigtermBefore.includes(l));
    expect(added).toHaveLength(1);

    const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
    try {
      const closed = once(handle(), 'close');
      await added[0]('SIGTERM');
      await closed;

      expect(handle().listening).toBe(false);
      expect(exit).toHaveBeenCalledTimes(1);
      expect(exit).toHaveBeenCalledWith(0);
    } finally {
      exit.mockRestore();
    }
  });
});
