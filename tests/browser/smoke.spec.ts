// Real-browser smoke: the shipped default shape is ONE process / ONE origin
// (SPA + API on the same port). This spec boots the BUILT server on a
// throwaway DuckDB file and drives the real Chromium against it:
//
//   1. the app connects to its own backend without port scanning (marker),
//   2. the shell routes render (tools, help, coverage legend, 404 cards),
//   3. a page-initiated same-origin API call works (and the cross-site write
//      guard does not interfere with same-origin reads).
//
// Deliberately no RPC-dependent assertions: the public endpoints are not a
// stable test dependency.
import { test, expect, type Page } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = 8291; // outside the discovery range (8201-8205) on purpose
const BASE = `http://127.0.0.1:${PORT}`;

// Relative navigations (page.goto('/')) resolve against the booted server.
test.use({ baseURL: BASE });

let server: ChildProcess | undefined;
let dataDir: string;

async function waitForHealth(): Promise<void> {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${BASE}/api/health`);
      if (response.ok) return;
    } catch {
      // not listening yet
    }
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error('server did not become healthy');
}

test.beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'be-browser-smoke-'));
  server = spawn(process.execPath, ['dist/server/cli.js', '--no-open', '--port', String(PORT)], {
    env: {
      ...process.env,
      DATABASE_URL: `duckdb://${join(dataDir, 'db.db')}`,
      SERVE_STATIC_DIR: join(process.cwd(), 'dist/client'),
      HOST: '127.0.0.1',
      ADMIN_TOKEN: '',
      LOG_LEVEL: 'warn',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await waitForHealth();
});

test.afterAll(async () => {
  server?.kill('SIGTERM');
  await new Promise(resolve => setTimeout(resolve, 500));
  server?.kill('SIGKILL');
  rmSync(dataDir, { recursive: true, force: true });
});

const shellRoutes = async (page: Page) => {
  await page.goto('/');
  // First settled visit shows the GettingStarted guide (connected mode
  // included) and holds the landing redirect until it is dismissed. The
  // marker means the backend was connected without a port scan.
  // The guide is a lazy chunk rendered once discovery settles: wait for
  // the button instead of sampling count() straight after 'load'.
  const closeGuide = page.getByRole('button', { name: 'Close getting started' });
  await closeGuide.waitFor({ state: 'visible', timeout: 15_000 }).catch(() => undefined);
  if (await closeGuide.isVisible().catch(() => false)) await closeGuide.click();
  await expect(page).toHaveURL(/\/chain\/\d+/);
  await expect(page.getByText('Backend not found')).toHaveCount(0);
  await expect(page.getByText('Blocks', { exact: true }).first()).toBeVisible();
};

test('default single-origin start: the UI connects to its own backend', async ({ page }) => {
  await shellRoutes(page);

  // The version chip comes from /api/health — same origin, no discovery.
  await expect(page.getByText(/^v\d+\.\d+\.\d+$/)).toBeVisible();

  const health = await page.evaluate(async () => {
    const response = await fetch('/api/health');
    return { ok: response.ok, body: (await response.json()) as { status?: string } };
  });
  expect(health.ok).toBe(true);
  expect(health.body.status).toBe('ok');
});

test('shell routes render from the same origin', async ({ page }) => {
  await shellRoutes(page);

  await page.goto('/tools');
  await expect(page.getByText('Tools', { exact: true }).first()).toBeVisible();

  await page.goto('/help');
  await expect(page.getByText('Help', { exact: true }).first()).toBeVisible();

  await page.goto('/about/coverage');
  await expect(page.getByText(/coverage/i).first()).toBeVisible();

  // Unknown route renders the app's 404 card (not a blank page).
  await page.goto('/definitely-not-a-route');
  await expect(page.getByText(/not found/i).first()).toBeVisible();
});

test('the SSR-served document carries the same-origin marker', async ({ request }) => {
  const response = await request.get(`${BASE}/chain/1`, {
    headers: { accept: 'text/html' },
  });
  expect(response.status()).toBe(200);
  expect(await response.text()).toContain('name="explorer-api" content="same-origin"');
});

// Route coverage: every shipped route renders a real page, never the
// router's crash card. Data-bearing pages legitimately show their own
// loading/error/empty states without a public RPC — the assertion is that
// the ROUTER did not crash (the failure class that bypasses every view).
const SHELL_ONLY_ROUTES = [
  '/sql',
  '/ops',
  '/signatures',
  '/tools',
  '/help',
  '/help/troubleshooting',
  '/about/coverage',
] as const;

const CHAIN_ROUTES = [
  '/chain/1',
  '/chain/1/blocks',
  '/chain/1/transactions',
  '/chain/1/pending',
  '/chain/1/contracts',
  '/chain/1/tokens',
  '/chain/1/charts',
  '/chain/1/broadcast',
  '/chain/1/block/0',
  '/chain/1/tx/0x0000000000000000000000000000000000000000000000000000000000000001',
  '/chain/1/address/0x0000000000000000000000000000000000000001',
] as const;

test('every route renders a page (no router crash card)', async ({ page }) => {
  for (const path of [...SHELL_ONLY_ROUTES, ...CHAIN_ROUTES]) {
    await page.goto(path, { waitUntil: 'domcontentloaded' });
    // Let the lazy route chunk resolve. A crashing loader/route renders
    // the RouterError card ("Something went wrong") within this window.
    await page.waitForTimeout(400);
    await expect(page.getByText('Something went wrong'), path).toHaveCount(0);
  }
});

// Same-origin SSE transport: the old in-process Vite bridge buffered the
// whole response (`await response.text()`), so a stream never delivered
// headers — live blocks silently fell back to polling and no jsdom test
// could see it. fetch() resolves on HEADERS, so this proves the response
// is a live stream without depending on the public RPC emitting a block.
test('the block stream responds as a live text/event-stream', async ({ page }) => {
  await shellRoutes(page);

  const stream = await page.evaluate(async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch('/api/chains/1/blocks/stream', {
        signal: controller.signal,
      });
      return {
        ok: response.ok,
        status: response.status,
        contentType: response.headers.get('content-type') ?? '',
      };
    } finally {
      clearTimeout(timer);
      controller.abort();
    }
  });

  expect(stream.ok).toBe(true);
  expect(stream.status).toBe(200);
  expect(stream.contentType).toContain('text/event-stream');
});

// Item 9 product fix: the recommended one-origin session now gets the same
// first-run orientation the degraded path always had — with copy that does
// not claim a backend is missing.
test('the connected first-run session gets an honest orientation card', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Get started in three steps' })).toBeVisible();
  await expect(page.getByText(/Connected to your local backend/i)).toBeVisible();
  await expect(page.getByText(/No local backend detected yet/i)).toHaveCount(0);
  await page.getByRole('button', { name: 'Close getting started' }).click();
  await expect(page).toHaveURL(/\/chain\/\d+/);
});
