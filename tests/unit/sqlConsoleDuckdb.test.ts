// SQL console against a REAL DuckDB (temp file, throwaway): the guards are
// string/state machines, so the only honest way to pin the engine backstop
// and the statement timeout is to run the actual driver.
// - `enable_external_access=false` on the console connection must block a
//   filesystem reader the denylist cannot name (read_csv_auto) WITHOUT
//   leaking the file's content; the denylist itself answers first for the
//   named readers (read_text/glob/…).
// - A runaway statement is interrupted by the console's own timer and
//   answered as 400 statement_timeout; the connection/instance stays
//   usable for the next query.
// DATABASE_URL MUST carry the duckdb:// scheme (a bare path silently lands
// on the single-writer data/blockchain.db); the temp file keeps this fork
// isolated. ADMIN_TOKEN is configured so the STRICT admin tier passes.
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Hono } from 'hono';
import { resetRateLimiterState } from '@/middleware/rate-limit';

const tempDir = mkdtempSync(join(tmpdir(), 'sql-console-duckdb-'));
const secretFile = join(tempDir, 'secret.csv');
const SECRET = 'this-must-never-appear-in-a-response-42';
writeFileSync(secretFile, `value\n${SECRET}\n`);

vi.stubEnv('DATABASE_URL', `duckdb://${join(tempDir, 'blockchain.db')}`);
vi.stubEnv('ADMIN_TOKEN', 'console-token');

const { default: sqlRoutes } = await import('@/routes/sql');
const { db } = await import('@/database/init');

const app = new Hono();
app.route('/api', sqlRoutes);

/** One POST per attempt with a fresh limiter bucket (6/min·burst 3). */
const query = async (sql: string) => {
  resetRateLimiterState();
  const res = await app.request('/api/sql/query', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-admin-token': 'console-token' },
    body: JSON.stringify({ sql }),
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
};

beforeAll(() => {
  // Force the adapter's lazy connect + migration chain BEFORE the first
  // console query so the timeout test does not race a 1s migration.
  return db.execute('SELECT 1');
}, 60_000);

beforeEach(() => {
  resetRateLimiterState();
});

afterAll(async () => {
  await db.$client.end?.();
  rmSync(tempDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
}, 60_000);

describe('POST /api/sql/query (real DuckDB)', () => {
  it('returns typed rows for a plain SELECT', async () => {
    const { status, body } = await query('SELECT 42 AS answer');
    expect(status).toBe(200);
    expect(body.rows).toEqual([[42]]);
    expect(body.columns).toEqual(['answer']);
    expect(body.truncated).toBe(false);
  });

  it('serves the main schema through GET /api/sql/tables with external access disabled', async () => {
    resetRateLimiterState();
    const res = await app.request('/api/sql/tables', {
      headers: { 'x-admin-token': 'console-token' },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { tables: Array<{ table: string; columns: string[] }> };
    const blocks = body.tables.find(table => table.table === 'blocks');
    expect(blocks?.columns).toContain('number');
  });

  it('rejects a named filesystem reader in the guard, before the driver', async () => {
    const { status, body } = await query('SELECT * FROM read_text(\'/etc/hostname\')');
    expect(status).toBe(400);
    expect(body.error).toBe('invalid_query');
    expect(String(body.message)).toContain('"READ_TEXT"');
  });

  it('blocks the reader the denylist cannot name (read_csv_auto) inside DuckDB, leaking no content', async () => {
    const { status, body } = await query(`SELECT * FROM read_csv_auto('${secretFile}')`);
    expect(status).toBe(400);
    expect(body.error).toBe('invalid_query');
    expect(String(body.message)).toMatch(/disabled|permission|external/i);
    expect(JSON.stringify(body)).not.toContain(SECRET);
  });

  it('interrupts a runaway statement after the configured ceiling and stays usable', async () => {
    vi.stubEnv('SQL_CONSOLE_STATEMENT_TIMEOUT_MS', '200');
    try {
      const started = Date.now();
      const { status, body } = await query('SELECT count(*) FROM range(20000000000)');
      expect(status).toBe(400);
      expect(body.error).toBe('statement_timeout');
      expect(String(body.message)).toContain('200 ms');
      expect(String(body.message)).toContain('SQL_CONSOLE_STATEMENT_TIMEOUT_MS');
      // Interrupt latency is milliseconds, not the full statement.
      expect(Date.now() - started).toBeLessThan(20_000);

      const next = await query('SELECT 7 AS ok');
      expect(next.status).toBe(200);
      expect(next.body.rows).toEqual([[7]]);
    } finally {
      vi.stubEnv('SQL_CONSOLE_STATEMENT_TIMEOUT_MS', '');
    }
  }, 30_000);
});
