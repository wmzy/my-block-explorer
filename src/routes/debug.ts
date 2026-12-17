import { Hono } from 'hono';
import { createLogger } from '../server/logger';
import { db } from '../database/init';
import { sql } from 'drizzle-orm';
import { readJsonBody, respondError } from '../util/api-error';
import { requireAdminToken } from '../middleware/admin-token';
import { createRateLimiter } from '../middleware/rate-limit';

const logger = createLogger('debug-routes');

const app = new Hono();

// Same bucket shape as the SQL console's sql-query limiter: this is the
// other ad-hoc raw-SQL surface, and (unlike the console) it accepts
// arbitrary statements — dev-only behind ENABLE_DEBUG_API, but a runaway
// loop spamming it still deserves the same backpressure.
const debugQueryLimiter = createRateLimiter({
  name: 'debug-db-query',
  requestsPerMinute: 6,
  burst: 3,
});

// STRICT gate for every endpoint in this sub-app — the SQL console's tier,
// not the opt-in one: this route executes ARBITRARY statements (DDL and
// DML included), and a raw-SQL guard behind the opt-in tier would be
// theater, because a zero-config local session passes it. AGENTS.md
// invariant 7 and ADR-0003 put raw-power surfaces on the fail-closed tier;
// the opt-in gate this route carried since e88be18 was the outlier, never
// a decision. So it fails closed (403) while ADMIN_TOKEN is unset and
// enforces x-admin-token once it is. Publicly reachable bindings are
// handled earlier — the startup check refuses to boot this app on a
// non-loopback HOST unless ALLOW_INSECURE_START=1 (src/startupChecks.ts).
//
// The pattern MUST be the sub-app's own route paths, never '*': Hono
// hoists a mounted sub-app's use('*') to <base>/* on the PARENT (here
// /debug/*), where it would swallow every sibling route mounted after
// this one and turn unknown paths into 403s instead of 404s — the exact
// leak sql.ts/ops.ts forbid after the hoisting incident (see
// tests/unit/mountGateIsolation.test.ts). '/db/*' covers every route this
// sub-app registers (POST /db/query is its whole surface).
app.use('/db/*', requireAdminToken);

/**
 * POST /debug/db/query
 * Execute arbitrary SQL query against DuckDB (development only)
 */
app.post('/db/query', debugQueryLimiter, async c => {
  // Parsed ABOVE the try on purpose: a malformed body must answer the
  // repo-wide 400 invalid_json (readJsonBody throws a prebuilt
  // HTTPException that app.onError replays verbatim), not fall into the
  // catch below and surface as an opaque 500 query_failed.
  const body = await readJsonBody<{ sql?: unknown }>(c);
  const query = body.sql;

  try {
    if (!query || typeof query !== 'string') {
      return respondError(c, 400, 'invalid_query', 'Missing or invalid sql parameter');
    }

    // Warn about dangerous operations
    const sqlUpper = query.toUpperCase();
    if (sqlUpper.includes('DROP') || sqlUpper.includes('DELETE') || sqlUpper.includes('TRUNCATE')) {
      logger.warn({ sql: query }, 'Dangerous SQL operation via debug endpoint');
    }

    const result = await db.execute(sql.raw(query));

    return c.json({
      success: true,
      rowCount: result.length,
      rows: result,
    });
  } catch (error) {
    // Same rule as api-app's onError: a 500 body never leaks internals
    // (SQL text, driver messages) — the cause lives in the log line here.
    logger.error({ err: error }, 'Debug DB query error');
    return respondError(c, 500, 'query_failed', 'Debug query failed.');
  }
});

export default app;
