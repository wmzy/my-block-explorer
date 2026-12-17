// The mounted face of the debug SQL endpoint. Existing coverage pins that
// /debug/db/query stays UNMOUNTED without ENABLE_DEBUG_API (api-routes)
// and its admin gating + mocked-db success shape (serverSecurityHardening);
// this file composes the real api-app with the flag set and a REAL temp
// DuckDB, pinning the actual execution semantics:
// - SELECT results come back as rows,
// - the endpoint is deliberately RAW SQL — a mutating statement EXECUTES
//   (there is no read-only guard here by design; that guard lives in the
//   /api/sql console route, and the non-loopback mount is refused by
//   startupChecks — this danger is exactly why the flag defaults off AND
//   why the sub-app sits behind the STRICT admin tier: a zero-config local
//   session gets 403 here, token or no token),
// - invalid input answers the createApiError envelope, not a crash,
// - a failing statement answers a GENERIC 500 body (no SQL/driver text),
//   the cause going to the server log instead.
import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { resetRateLimiterState } from '@/middleware/rate-limit';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// DATABASE_URL MUST carry the duckdb:// scheme: a bare path is silently
// ignored by the adapter's parseConnectionString, which then opens the
// DEFAULT data/blockchain.db — the single-writer file other suite forks
// may hold. The scheme-stripped temp path keeps this fork isolated.
// ENABLE_DEBUG_API is read at module load to decide the /debug mount, so
// both stubs precede the first api-app import.
const tempDir = mkdtempSync(join(tmpdir(), 'debug-route-handler-'));
vi.stubEnv('DATABASE_URL', `duckdb://${join(tempDir, 'blockchain.db')}`);
vi.stubEnv('ENABLE_DEBUG_API', '1');
// STRICT tier (requireAdminToken): the route fails closed while ADMIN_TOKEN
// is unset, so the success-path tests below configure one and send it.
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
  // end() checkpoints and closes the DuckDB instance (idempotent) so the
  // temp dir can be removed while nothing holds the file.
  await db.$client.end?.();
  rmSync(tempDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

describe('POST /debug/db/query (mounted via ENABLE_DEBUG_API=1)', () => {
  beforeEach(() => {
    // The endpoint carries the debug-db-query bucket (6/min·burst 3) and
    // some cases post up to 3 times — reset between tests.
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
    // The guard the review asked about lives in the /api/sql console
    // (isReadOnlyQuery, tests/unit/sqlReadOnlyGuard.test.ts); the debug
    // endpoint is the explicit escape hatch, which is why mounting it is
    // opt-in and a non-loopback bind with the flag refuses to boot. Pin
    // the semantics honestly: DDL+DML execute and persist.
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
