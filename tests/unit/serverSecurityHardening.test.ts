import { describe, it, expect, afterAll, vi } from 'vitest';
import { createRequire } from 'node:module';

const packageVersion: string = createRequire(import.meta.url)('../../package.json').version;

vi.mock('@/database/init', async importOriginal => {
  const actual = await importOriginal<typeof import('@/database/init')>();
  return {
    ...actual,
    db: {
      select: vi.fn(() => ({ from: vi.fn().mockResolvedValue([]) })),
      execute: vi.fn().mockResolvedValue([]),
    },
  };
});

vi.stubEnv('ENABLE_DEBUG_API', '1');
vi.stubEnv('ADMIN_TOKEN', 'test-admin-token');

const { default: app } = await import('@/api-app');

app.get('/__test/boom', () => {
  throw new Error('secret internal detail: SELECT * FROM private_table');
});

afterAll(() => {
  vi.unstubAllEnvs();
});

describe('500-body convergence (app.onError)', () => {
  it('returns a fixed body without the error message', async () => {
    const response = await app.request('/__test/boom');

    expect(response.status).toBe(500);

    const body = await response.json();
    expect(body.error).toBe('internal_error');
    expect(body.message).toBe('Internal Server Error');
    expect(JSON.stringify(body)).not.toContain('secret internal detail');
  });
});

describe('GET /api/health', () => {
  it('reports the deployment security posture without gating', async () => {
    const response = await app.request('/api/health');

    expect(response.status).toBe(200);

    const body = await response.json();
    expect(body).toMatchObject({
      status: 'ok',
      adminTokenConfigured: true,
      debugApiEnabled: true,
    });
    expect(body.version).toBe(packageVersion);
    expect(typeof body.timestamp).toBe('string');
  });
});

describe('request body limit (hono/body-limit, 8 MB, all routes)', () => {
  const oversized = () => app.request('/api/sql/query', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sql: `SELECT '${'x'.repeat(9 * 1024 * 1024)}'` }),
  });

  it('answers 413 with the createApiError envelope on an oversized body', async () => {
    const response = await oversized();

    expect(response.status).toBe(413);
    const body = await response.json();
    expect(body).toMatchObject({
      error: 'payload_too_large',
      statusCode: 413,
    });
    expect(body.message).toMatch(/8 MB/);
    expect(typeof body.timestamp).toBe('string');
  });

  it('precedes the admin gate and every route handler (413, not 403)', async () => {
    const response = await oversized();
    expect(response.status).toBe(413);
  });

  it('passes normal-sized bodies through untouched', async () => {
    const response = await app.request('/api/sql/query', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sql: 'SELECT 1' }),
    });

    expect(response.status).toBe(403);
    expect((await response.json()).message).toBe('Invalid admin token.');
  });
});

describe('ops uninstall strict gate (composed app)', () => {
  it('gates both uninstall routes ahead of every route handler', async () => {
    for (const path of ['/api/ops/uninstall/preview', '/api/ops/uninstall']) {
      const response = await app.request(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      });
      expect(response.status).toBe(403);
      expect((await response.json()).message).toBe('Invalid admin token.');
    }
  });
});

describe('debug SQL endpoint gating', () => {
  it('rejects a request without the x-admin-token header once ADMIN_TOKEN is set', async () => {
    const response = await app.request('/debug/db/query', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sql: 'SELECT 1' }),
    });

    expect(response.status).toBe(403);
    expect((await response.json()).message).toBe('Invalid admin token.');
  });

  it('rejects a wrong token', async () => {
    const response = await app.request('/debug/db/query', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-admin-token': 'not-the-token' },
      body: JSON.stringify({ sql: 'SELECT 1' }),
    });

    expect(response.status).toBe(403);
  });

  it('executes the query with the matching token', async () => {
    const response = await app.request('/debug/db/query', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-admin-token': 'test-admin-token' },
      body: JSON.stringify({ sql: 'SELECT 1' }),
    });

    expect(response.status).toBe(200);
    expect((await response.json()).success).toBe(true);
  });

  it('fails closed in a zero-config local session (no ADMIN_TOKEN configured)', async () => {
    vi.stubEnv('ADMIN_TOKEN', '');

    const response = await app.request('/debug/db/query', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sql: 'SELECT 1' }),
    });

    expect(response.status).toBe(403);
    expect((await response.json()).message).toMatch(/Set ADMIN_TOKEN on the server/);
  });
});
