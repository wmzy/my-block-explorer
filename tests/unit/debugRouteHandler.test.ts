import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { resetRateLimiterState } from '@/middleware/rate-limit';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const tempDir = mkdtempSync(join(tmpdir(), 'debug-route-handler-'));
vi.stubEnv('DATABASE_URL', `duckdb://${join(tempDir, 'blockchain.db')}`);
vi.stubEnv('ENABLE_DEBUG_API', '1');
vi.stubEnv('ADMIN_TOKEN', 'debug-test-token');

const { default: app } = await import('@/api-app');
const { db } = await import('@/database/init');

const post = (body: unknown, token: string | undefined = 'debug-test-token') =>
  app.request('/debug/db/query', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token !== undefined ? { 'x-admin-token': token } : {}),
    },
    body: JSON.stringify(body),
  });

afterAll(async () => {
  await db.$client.end?.();
  rmSync(tempDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

describe('POST /debug/db/query (mounted via ENABLE_DEBUG_API=1)', () => {
  beforeEach(() => {
    resetRateLimiterState();
  });

  it('executes a read query and returns the rows', async () => {
    const response = await post({ sql: 'SELECT 1 AS one' });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      success: true,
      rowCount: 1,
      rows: [{ one: 1 }],
    });
  });

  it('executes a mutating statement — raw SQL by design, no read-only guard', async () => {
    const create = await post({ sql: 'CREATE TABLE debug_route_smoke (id INTEGER)' });
    expect(create.status).toBe(200);
    expect((await create.json()).success).toBe(true);

    const insert = await post({ sql: 'INSERT INTO debug_route_smoke VALUES (7)' });
    expect(insert.status).toBe(200);
    expect((await insert.json()).success).toBe(true);

    const select = await post({ sql: 'SELECT id FROM debug_route_smoke' });
    expect(select.status).toBe(200);
    expect(await select.json()).toEqual({
      success: true,
      rowCount: 1,
      rows: [{ id: 7 }],
    });
  });

  it('rejects a missing or non-string sql parameter with a 400 envelope', async () => {
    for (const body of [{}, { sql: 123 }, { sql: '' }]) {
      const response = await post(body);
      expect(response.status).toBe(400);
      const parsed = await response.json();
      expect(parsed).toMatchObject({ statusCode: 400, error: 'invalid_query' });
      expect(parsed.message).toContain('sql');
    }
  });

  it('maps a failing statement onto a GENERIC 500 envelope — no driver text in the body', async () => {
    const response = await post({ sql: 'SELECT * FROM table_that_does_not_exist' });

    expect(response.status).toBe(500);
    const parsed = await response.json();
    expect(parsed).toMatchObject({ statusCode: 500, error: 'query_failed' });
    expect(parsed.message).toBe('Debug query failed.');
    expect(JSON.stringify(parsed)).not.toMatch(/table_that_does_not_exist|Catalog Error/i);
  });

  it('fails closed without a token when ADMIN_TOKEN is unset', async () => {
    vi.stubEnv('ADMIN_TOKEN', '');
    try {
      const response = await post({ sql: 'SELECT 1' });
      expect(response.status).toBe(403);
    } finally {
      vi.stubEnv('ADMIN_TOKEN', 'debug-test-token');
    }
  });

  it('rejects a wrong token before touching the database', async () => {
    const response = await post({ sql: 'CREATE TABLE should_not_exist (id INTEGER)' }, 'wrong');
    expect(response.status).toBe(403);
    const check = await post({
      sql: 'SELECT table_name FROM information_schema.tables WHERE table_name = \'should_not_exist\'',
    });
    expect(check.status).toBe(200);
    expect((await check.json()).rows).toEqual([]);
  });
});
