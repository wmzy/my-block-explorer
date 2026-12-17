// SQL console routes: an admin-only, read-only window onto the explorer's
// own DuckDB — "query your own indexer" as a power tool no hosted explorer
// offers. Two endpoints, both STRICT admin-gated (requireAdminToken, the
// tier that fails closed when ADMIN_TOKEN is unset): a raw-SQL guard would
// be theater behind the opt-in tier, because a zero-config local session
// passes it — raw SQL execution must never be reachable without an
// explicit operator decision.
//
// Honesty rules: results are capped at 500 rows with an explicit
// `truncated` flag (a silent cap would present a subset as the whole);
// duplicate output column names are deduplicated DuckDB-style (`a`, `a:1`)
// instead of silently collapsing; and a failed query returns the real
// DuckDB error message — the audience is the operator who typed the SQL.
// A RUNNING statement is bounded by a console-side timeout (see
// runWithStatementTimeout) and answered with its own statement_timeout
// error, distinct from a DuckDB failure.
import { Hono } from 'hono';
import type { DuckDBConnection, DuckDBResultReader } from '@duckdb/node-api';
import { db } from '../database/init';
import { createLogger } from '../server/logger';
import { requireAdminToken } from '../middleware/admin-token';
import { createRateLimiter } from '../middleware/rate-limit';
import { readJsonBody, respondError } from '../util/api-error';
import { parseStrictInteger } from '../util/strictInteger';
import { errorMessage } from '../util/errorHandler';

const logger = createLogger('sql-routes');

const app = new Hono();

// STRICT tier for the whole sub-app (see file header): every SQL-console
// endpoint fails closed without ADMIN_TOKEN.
//
// The pattern MUST be the sub-app's own path prefix, never '*': Hono
// hoists a mounted sub-app's use('*') to <base>/* on the PARENT, where it
// swallows every sibling route mounted AFTER this one (watch, the SSE
// stream, ops — they all 403'd in zero-config sessions, and unknown /api
// paths answered 403 instead of 404). /sql/* matches both endpoints below
// (there is no bare /sql route).
app.use('/sql/*', requireAdminToken);

// Raw DuckDB access reuses the single shared instance (db.$client is the
// adapter's postgres-style `sql`, whose getDuckDB() returns the one
// DuckDBInstance the whole app runs on — the same path the runtime
// migrator uses). A second instance would fight the single-writer lock.

// Words that have no business in a read-only console, checked as
// case-insensitive word tokens ANYWHERE in the text — conservative on
// purpose: a string literal or comment containing one of these rejects the
// query rather than risking a write slipping through a quoting trick.
// The list covers DuckDB's write/DDL/extension/session surface: DML
// (INSERT/UPDATE/DELETE), DDL (CREATE/DROP/ALTER/TRUNCATE/INTO),
// file-level side effects (COPY/EXPORT/IMPORT/ATTACH/DETACH/INSTALL/LOAD),
// session mutations (PRAGMA/SET/RESET/USE), statement-indirection escapes
// (CALL/PREPARE/EXECUTE), and — the same disclosure class — environment
// and filesystem READERS (GETENV, READ_*/GLOB/PARQUET_*/SCAN/SNIFF_*,
// secrets). A read-only console over the operator's machine must not be
// able to read arbitrary files or env vars: that is exfiltration, not
// analysis. The word list is the cheap first layer; the console connection
// also runs with enable_external_access=false (prepareConsoleConnection)
// so a reader this list misses (read_csv_auto, a future function, an
// extension) still fails inside DuckDB.
const FORBIDDEN_WORDS = [
  'INSERT',
  'UPDATE',
  'DELETE',
  'INTO',
  'CREATE',
  'DROP',
  'ALTER',
  'TRUNCATE',
  'COPY',
  'ATTACH',
  'DETACH',
  'PRAGMA',
  'INSTALL',
  'LOAD',
  'EXPORT',
  'IMPORT',
  'CALL',
  'EXECUTE',
  'PREPARE',
  'SET',
  'RESET',
  'USE',
  // Environment / filesystem readers (see the comment above). Spelled as
  // they appear in SQL; the token match is case-insensitive.
  'GETENV',
  'READ_TEXT',
  'READ_BLOB',
  'READ_CSV',
  'READ_JSON',
  'READ_NDJSON',
  'READ_PARQUET',
  'GLOB',
  'PARQUET_SCAN',
  'PARQUET_METADATA',
  'CSV_SCAN',
  'JSON_SCAN',
  'SNIFF_CSV',
  'DOTENV',
  'WHICH_SECRET',
  'DUCKDB_SECRETS',
] as const;

const forbiddenWordPatterns = FORBIDDEN_WORDS.map(word => ({
  word,
  pattern: new RegExp(`\\b${word}\\b`, 'i'),
}));

// The first token must be SELECT or WITH. Leading parentheses are allowed
// (DuckDB accepts parenthesized query expressions) but nothing else — not
// comments, not whitespace-padded keywords, so nothing can hide a prefix.
const LEADING_QUERY_KEYWORD = /^\(*\s*(select|with)\b/i;

/**
 * Why a read-only console rejected the query (null = acceptable).
 * Pure string function — no DB, no env, no clock.
 */
export function readOnlyQueryRejection(query: string): string | null {
  const trimmed = query.trim();
  if (trimmed === '') return 'Query is empty.';

  // Single statement only: at most one optional trailing ';' after trim.
  const body = trimmed.endsWith(';') ? trimmed.slice(0, -1) : trimmed;
  if (body.includes(';')) {
    return 'Only a single statement is allowed (one optional trailing ";" is fine).';
  }

  if (!LEADING_QUERY_KEYWORD.test(body)) {
    return 'Queries must start with SELECT or WITH.';
  }

  for (const { word, pattern } of forbiddenWordPatterns) {
    if (pattern.test(body)) {
      return `"${word}" is not allowed — the SQL console is read-only.`;
    }
  }
  return null;
}

/**
 * Pure read-only guard for SQL console input: true when the query is a
 * single statement starting with SELECT/WITH and free of every forbidden
 * write/DDL keyword. Exported for direct testing.
 */
export function isReadOnlyQuery(query: string): boolean {
  return readOnlyQueryRejection(query) === null;
}

// Cap + truncation semantics: one row past the cap is read on purpose —
// `truncated` then reports a fact about the result set, not a guess.
const MAX_RESULT_ROWS = 500;

// Per-statement ceiling for console queries. The bundled DuckDB 1.5.5
// (@duckdb/node-api) has NO statement_timeout configuration parameter —
// `SET statement_timeout` fails with "unrecognized configuration
// parameter" (probed on this build), so the ceiling is enforced at the
// driver boundary instead: a timer fires DuckDBConnection.interrupt(),
// which aborts the statement running on THAT connection and rejects the
// pending runAndRead* promise with "INTERRUPT Error: Interrupted!"
// (probed: ~ms latency, the connection stays usable afterwards, and an
// interrupt on an idle connection is a no-op). Override with
// SQL_CONSOLE_STATEMENT_TIMEOUT_MS (strict positive integer, milliseconds).
export const DEFAULT_STATEMENT_TIMEOUT_MS = 30_000;

const statementTimeoutMs = (env: NodeJS.ProcessEnv = process.env): number => {
  const configured = parseStrictInteger(env.SQL_CONSOLE_STATEMENT_TIMEOUT_MS);
  return configured !== null && configured > 0 ? configured : DEFAULT_STATEMENT_TIMEOUT_MS;
};

class StatementTimeoutError extends Error {
  constructor(readonly timeoutMs: number) {
    super(`Statement exceeded the ${timeoutMs} ms statement timeout and was interrupted.`);
    this.name = 'StatementTimeoutError';
  }
}

// `timedOut` is a fact about THIS call (the timer fired), never a match on
// the driver's error text: a query that completed before the interrupt
// landed still returns its result. A query that fails on its own after the
// ceiling has already passed is reported as the timeout it ran past.
async function runWithStatementTimeout(
  conn: DuckDBConnection,
  query: string,
  timeoutMs: number,
): Promise<DuckDBResultReader> {
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    conn.interrupt();
  }, timeoutMs);
  try {
    // Read one row past the cap so `truncated` is a measured fact.
    // runAndReadUntil stops after the chunk covering row 501 — it never
    // materializes a whole giant result just to cap it.
    return await conn.runAndReadUntil(query, MAX_RESULT_ROWS + 1);
  } catch (error) {
    if (timedOut) throw new StatementTimeoutError(timeoutMs);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

// Every console connection starts with the same two session settings,
// before any user SQL:
//  - TimeZone UTC: mixed-semantics timestamps are unreadable otherwise.
//    This internal SET is the session helper's, not user input — the guard
//    above rejects SET in submitted queries.
//  - enable_external_access=false: the engine-level backstop for the
//    denylist above. It blocks every filesystem/secret reader (read_csv,
//    read_text, glob, parquet_metadata, duckdb_secrets, …) and extension
//    autoinstall with "Permission Error: … file system operations are
//    disabled by configuration" (probed on the bundled DuckDB 1.5.5),
//    while reads of this database's own tables keep working (catalog
//    access, not external access).
const prepareConsoleConnection = async (conn: DuckDBConnection): Promise<void> => {
  await conn.run('SET TimeZone=\'UTC\'');
  await conn.run('SET enable_external_access=false');
};

// JSON-safe cell value: what the API returns after normalization.
export type SqlJsonValue =
  null | boolean | number | string | SqlJsonValue[] | { [key: string]: SqlJsonValue };

const bytesToHex = (bytes: Uint8Array): string => {
  let out = '0x';
  for (const byte of bytes) out += byte.toString(16).padStart(2, '0');
  return out;
};

/**
 * Normalize one DuckDB JS value for JSON. bigint → string (JSON has no
 * bigint), Date → ISO UTC string, binary → 0x-hex, nested lists/structs
 * recurse; null/bool/number/string pass through unchanged. Non-finite
 * numbers (DuckDB 'nan'/'inf' doubles) become strings — JSON.stringify
 * would silently null them, which reads as SQL NULL and lies.
 * Pure: no DB, no env.
 */
function normalizeSqlCell(value: unknown): SqlJsonValue {
  if (value === null || value === undefined) return null;
  if (typeof value === 'boolean' || typeof value === 'string') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : String(value);
  if (typeof value === 'bigint') return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Uint8Array) return bytesToHex(value);
  if (Array.isArray(value)) return value.map(normalizeSqlCell);
  if (typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(
        ([key, cell]): [string, SqlJsonValue] => [key, normalizeSqlCell(cell)],
      ),
    );
  }
  return String(value);
}

// The query endpoint scans whatever the operator points it at, so it is
// the tightest loop in the API besides the CSV exports: 6/min sustained,
// burst 3 (enough to iterate on a query, not enough to loop a script).
const sqlQueryRateLimiter = createRateLimiter({
  name: 'sql-query',
  requestsPerMinute: 6,
  burst: 3,
});

/**
 * POST /api/sql/query { sql } — run one read-only statement against the
 * explorer's DuckDB. Response:
 * { columns: string[], rows: SqlJsonValue[][], rowCount: number, truncated: boolean }
 */
app.post('/sql/query', sqlQueryRateLimiter, async c => {
  const body = await readJsonBody(
    c,
    'invalid_query',
    'Request body must be JSON: { "sql": "..." }.',
  );
  const query = (body as { sql?: unknown } | null)?.sql;
  if (typeof query !== 'string' || query.trim() === '') {
    return respondError(c, 400, 'invalid_query', 'Missing or empty "sql" string.');
  }

  const rejection = readOnlyQueryRejection(query);
  if (rejection !== null) {
    return respondError(c, 400, 'invalid_query', rejection);
  }

  const timeoutMs = statementTimeoutMs();
  try {
    const instance = await db.$client.getDuckDB();
    const conn: DuckDBConnection = await instance.connect();
    try {
      await prepareConsoleConnection(conn);
      const result: DuckDBResultReader = await runWithStatementTimeout(conn, query, timeoutMs);
      const columns = result.deduplicatedColumnNames();
      const allRows = result.getRowsJS();
      const truncated = allRows.length > MAX_RESULT_ROWS;
      const rows = allRows.slice(0, MAX_RESULT_ROWS).map(row => row.map(normalizeSqlCell));
      return c.json({ columns, rows, rowCount: rows.length, truncated });
    } finally {
      conn.disconnectSync();
    }
  } catch (error) {
    if (error instanceof StatementTimeoutError) {
      logger.warn({ err: error }, 'SQL console query timed out');
      return respondError(
        c,
        400,
        'statement_timeout',
        `${error.message} Narrow the query (filters, LIMIT, a smaller time range) ` +
        'or raise SQL_CONSOLE_STATEMENT_TIMEOUT_MS.',
      );
    }
    // Admin-only audience: surface the real DuckDB error verbatim — it is
    // the most useful thing on this page. Logged at warn because a typo'd
    // query is routine operator behavior, not a server fault.
    const message = errorMessage(error, 'Query execution failed.');
    logger.warn({ err: error }, 'SQL console query failed');
    return respondError(c, 400, 'invalid_query', message);
  }
});

/**
 * GET /api/sql/tables — the main schema's tables and column names (the
 * sidebar's lazy table browser). Response: { tables: [{ table, columns }] }.
 */
app.get('/sql/tables', async c => {
  try {
    const instance = await db.$client.getDuckDB();
    const conn: DuckDBConnection = await instance.connect();
    try {
      await prepareConsoleConnection(conn);
      const result: DuckDBResultReader = await conn.runAndReadAll(
        `SELECT table_name, column_name
         FROM information_schema.columns
         WHERE table_schema = 'main'
         ORDER BY table_name, ordinal_position`,
      );
      const tables: { table: string; columns: string[] }[] = [];
      for (const row of result.getRowObjects()) {
        const table = String(row.table_name);
        const column = String(row.column_name);
        const existing = tables.find(t => t.table === table);
        if (existing) {
          existing.columns.push(column);
        } else {
          tables.push({ table, columns: [column] });
        }
      }
      return c.json({ tables });
    } finally {
      conn.disconnectSync();
    }
  } catch (error) {
    const message = errorMessage(error, 'Schema listing failed.');
    logger.error({ err: error }, 'SQL console schema listing failed');
    return respondError(c, 500, 'schema_listing_failed', message);
  }
});

export default app;
