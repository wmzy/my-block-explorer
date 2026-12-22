import { Hono } from 'hono';
import { and, eq, sql } from 'drizzle-orm';
import { db, addressLabels } from '../database/init';
import { createLogger } from '../server/logger';
import { parseChainAndAddressRequest } from '../server/validation';
import { requireAdminTokenIfConfigured } from '../middleware/admin-token';
import { createRateLimiter } from '../middleware/rate-limit';
import { toIsoTimestamp } from '../util/dbTime';
import { readJsonBody, respondError } from '../util/api-error';
import { LABEL_MAX_LENGTH, NOTE_MAX_LENGTH } from '../util/labelContract';

const logger = createLogger('labels-routes');

const app = new Hono();

const parseLabelBody = (
  body: unknown,
): { label: string | null; note: string | null } | { error: string; message: string } => {
  if (typeof body !== 'object' || body === null) {
    return { error: 'invalid_label', message: 'Request body must be a JSON object' };
  }
  const { label, note } = body as Record<string, unknown>;

  let normalizedLabel: string | null = null;
  if (label !== undefined && label !== null) {
    if (typeof label !== 'string') {
      return { error: 'invalid_label', message: 'label must be a string when present' };
    }
    const trimmed = label.trim();
    if (trimmed.length > LABEL_MAX_LENGTH) {
      return {
        error: 'invalid_label',
        message: `label must be at most ${LABEL_MAX_LENGTH} characters after trimming`,
      };
    }
    normalizedLabel = trimmed === '' ? null : trimmed;
  }

  let normalizedNote: string | null = null;
  if (note !== undefined && note !== null) {
    if (typeof note !== 'string') {
      return { error: 'invalid_label', message: 'note must be a string when present' };
    }
    const trimmed = note.trim();
    if (trimmed.length > NOTE_MAX_LENGTH) {
      return {
        error: 'invalid_label',
        message: `note must be at most ${NOTE_MAX_LENGTH} characters`,
      };
    }
    normalizedNote = trimmed === '' ? null : trimmed;
  }

  if (normalizedLabel === null && normalizedNote === null) {
    return {
      error: 'invalid_label',
      message: 'label or note is required (at least one non-empty value)',
    };
  }
  return { label: normalizedLabel, note: normalizedNote };
};

const findLabelRow = async (chainId: number, address: `0x${string}`) => {
  const rows = await db
    .select({ label: addressLabels.label, note: addressLabels.note, source: addressLabels.source })
    .from(addressLabels)
    .where(and(eq(addressLabels.chainId, chainId), eq(addressLabels.address, address)));
  return rows[0] ?? null;
};

app.get('/chains/:chainId/labels/:address', async c => {
  const parsed = parseChainAndAddressRequest(c.req.param('chainId'), c.req.param('address'));
  if ('error' in parsed) return c.json(parsed, 400);

  try {
    const row = await findLabelRow(parsed.chainId, parsed.address);
    if (row === null) {
      return respondError(c, 404, 'label_not_found', 'No label set for this address');
    }
    c.header('Cache-Control', 'no-store');
    const source = row.source === 'builtin' ? 'builtin' : 'user';
    return c.json({ label: row.label, note: row.note, source });
  } catch (error) {
    logger.error({ err: error }, 'Label lookup failed');
    return respondError(c, 500, 'internal_error', 'Label lookup failed');
  }
});

const listRateLimiter = createRateLimiter({
  name: 'labels-list',
  requestsPerMinute: 10,
  burst: 3,
});

const labelsWriteLimiter = createRateLimiter({
  name: 'labels-writes',
  requestsPerMinute: 5,
  burst: 5,
});

app.get('/labels', requireAdminTokenIfConfigured, listRateLimiter, async c => {
  try {
    const rows = await db
      .select({
        chainId: addressLabels.chainId,
        address: addressLabels.address,
        label: addressLabels.label,
        note: addressLabels.note,
        source: addressLabels.source,
        updatedAt: addressLabels.updatedAt,
      })
      .from(addressLabels)
      .orderBy(addressLabels.chainId, addressLabels.address);
    c.header('Cache-Control', 'no-store');
    return c.json({
      labels: rows.map(row => ({
        chainId: row.chainId,
        address: row.address,
        label: row.label,
        note: row.note,
        source: row.source === 'builtin' ? 'builtin' : 'user',
        updatedAt: toIsoTimestamp(row.updatedAt),
      })),
    });
  } catch (error) {
    logger.error({ err: error }, 'Label list failed');
    return respondError(c, 500, 'internal_error', 'Failed to list labels');
  }
});

app.put('/chains/:chainId/labels/:address', requireAdminTokenIfConfigured, labelsWriteLimiter, async c => {
  const parsed = parseChainAndAddressRequest(c.req.param('chainId'), c.req.param('address'));
  if ('error' in parsed) return c.json(parsed, 400);

  const body = await readJsonBody(c, 'invalid_label');
  const parsedBody = parseLabelBody(body);
  if ('error' in parsedBody) {
    return respondError(c, 400, parsedBody.error, parsedBody.message);
  }

  const { chainId, address } = parsed;
  const { label, note } = parsedBody;

  try {
    await db
      .insert(addressLabels)
      .values({ chainId, address, label, note, source: 'user' })
      .onConflictDoUpdate({
        target: [addressLabels.chainId, addressLabels.address],
        set: { label, note, source: 'user', updatedAt: sql`now()` },
      });
    c.header('Cache-Control', 'no-store');
    return c.json({ label, note, source: 'user' });
  } catch (error) {
    logger.error({ err: error }, 'Label upsert failed');
    return respondError(c, 500, 'internal_error', 'Failed to save label');
  }
});

app.delete('/chains/:chainId/labels/:address', requireAdminTokenIfConfigured, labelsWriteLimiter, async c => {
  const parsed = parseChainAndAddressRequest(c.req.param('chainId'), c.req.param('address'));
  if ('error' in parsed) return c.json(parsed, 400);

  try {
    const existing = await findLabelRow(parsed.chainId, parsed.address);
    if (existing === null) {
      return respondError(c, 404, 'label_not_found', 'No label set for this address');
    }
    await db
      .delete(addressLabels)
      .where(
        and(eq(addressLabels.chainId, parsed.chainId), eq(addressLabels.address, parsed.address)),
      );
    return c.body(null, 204);
  } catch (error) {
    logger.error({ err: error }, 'Label delete failed');
    return respondError(c, 500, 'internal_error', 'Failed to delete label');
  }
});

export default app;
