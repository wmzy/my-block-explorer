import { Hono } from 'hono';
import { createLogger } from '../server/logger';
import { db } from '../database/init';
import { sql } from 'drizzle-orm';
import { readJsonBody, respondError } from '../util/api-error';
import { requireAdminToken } from '../middleware/admin-token';
import { createRateLimiter } from '../middleware/rate-limit';

const logger = createLogger('debug-routes');

const app = new Hono();

const debugQueryLimiter = createRateLimiter({
  name: 'debug-db-query',
  requestsPerMinute: 6,
  burst: 3,
});

app.use('/db/*', requireAdminToken);

app.post('/db/query', debugQueryLimiter, async c => {
  const body = await readJsonBody<{ sql?: unknown }>(c);
  const query = body.sql;

  try {
    if (!query || typeof query !== 'string') {
      return respondError(c, 400, 'invalid_query', 'Missing or invalid sql parameter');
    }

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
    logger.error({ err: error }, 'Debug DB query error');
    return respondError(c, 500, 'query_failed', 'Debug query failed.');
  }
});

export default app;
