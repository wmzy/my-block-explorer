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

app.use('/sql/*', requireAdminToken);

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

const LEADING_QUERY_KEYWORD = /^\(*\s*(select|with)\b/i;

export function readOnlyQueryRejection(query: string): string | null {
  const trimmed = query.trim();
  if (trimmed === '') return 'Query is empty.';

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

export function isReadOnlyQuery(query: string): boolean {
  return readOnlyQueryRejection(query) === null;
}

const MAX_RESULT_ROWS = 500;

const DEFAULT_STATEMENT_TIMEOUT_MS = 30_000;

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
    return await conn.runAndReadUntil(query, MAX_RESULT_ROWS + 1);
  } catch (error) {
    if (timedOut) throw new StatementTimeoutError(timeoutMs);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

const prepareConsoleConnection = async (conn: DuckDBConnection): Promise<void> => {
  await conn.run('SET TimeZone=\'UTC\'');
  await conn.run('SET enable_external_access=false');
};

type SqlJsonValue =
  null | boolean | number | string | SqlJsonValue[] | { [key: string]: SqlJsonValue };

const bytesToHex = (bytes: Uint8Array): string => {
  let out = '0x';
  for (const byte of bytes) out += byte.toString(16).padStart(2, '0');
  return out;
};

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

const sqlQueryRateLimiter = createRateLimiter({
  name: 'sql-query',
  requestsPerMinute: 6,
  burst: 3,
});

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
    const message = errorMessage(error, 'Query execution failed.');
    logger.warn({ err: error }, 'SQL console query failed');
    return respondError(c, 400, 'invalid_query', message);
  }
});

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
