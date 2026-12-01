// Address-label routes: user-authored annotations pinned to one address on
// one chain (GET /api/chains/:chainId/labels/:address) plus the list-all
// feed for local-data backup (GET /api/labels). Per-address reads are
// open — a label is the operator's own note about a public address —
// while the list dumps the operator's whole notes layer, so it is gated
// by requireAdminTokenIfConfigured (a shared-deploy server must not leak
// one visitor's notes to unauthenticated readers; a zero-config local
// session keeps full access). Writes (PUT upsert, DELETE) use the same
// opt-in gate.
//
// Honesty rules: a missing label is 404 'label_not_found' (an explicit
// "absent" answer, never a 200 with nulls); PUT replaces the row wholesale
// (an omitted note clears it — full-replace semantics, not a patch); and
// body validation fails loudly with 400 'invalid_label' instead of silently
// coercing garbage into the user's notes.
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

// Label/note caps live in util/labelContract.ts — the same wire
// contract the backup format enforces on restore (util/localBackup.ts).

// :chainId/:address param validation is the shared labels/watch contract
// (parseChainAndAddressRequest): a bare {error: 'invalid_request',
// message} 400, storage keys lowercase (C-3).

// PUT body validation: { label?: <=64 chars after trim, note?: <=500 chars }
// with AT LEAST ONE present. This is one annotation record, not two: the
// former browser-private note lives in the same row, so a note-only row
// (label absent) is valid. Empty/whitespace values normalize to null; an
// over-cap value is a 400, never a silent truncation. Unknown extra keys
// are ignored (forward compatibility).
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

// The label row for one (chain, address), or null — GET turns the null into
// an explicit 404 so "no label set" is never confused with an error.
const findLabelRow = async (chainId: number, address: `0x${string}`) => {
  const rows = await db
    .select({ label: addressLabels.label, note: addressLabels.note, source: addressLabels.source })
    .from(addressLabels)
    .where(and(eq(addressLabels.chainId, chainId), eq(addressLabels.address, address)));
  return rows[0] ?? null;
};

// GET /chains/:chainId/labels/:address — open read.
app.get('/chains/:chainId/labels/:address', async c => {
  const parsed = parseChainAndAddressRequest(c.req.param('chainId'), c.req.param('address'));
  if ('error' in parsed) return c.json(parsed, 400);

  try {
    const row = await findLabelRow(parsed.chainId, parsed.address);
    if (row === null) {
      return respondError(c, 404, 'label_not_found', 'No label set for this address');
    }
    c.header('Cache-Control', 'no-store');
    // source tells the client whether the row is a bundled seed
    // ('builtin') or operator-authored ('user') — the UI renders the
    // built-in marker from it. The column is nullable in storage (DuckDB
    // ADD COLUMN cannot carry constraints); the API contract is pinned
    // here: anything but 'builtin' reads as 'user'.
    const source = row.source === 'builtin' ? 'builtin' : 'user';
    return c.json({ label: row.label, note: row.note, source });
  } catch (error) {
    logger.error({ err: error }, 'Label lookup failed');
    return respondError(c, 500, 'internal_error', 'Label lookup failed');
  }
});

// updatedAt rides through toIsoTimestamp (util/dbTime): the drizzle
// adapter normalizes DuckDB datetime reads to Date, and any string
// reaching this layer without an explicit offset/designator is a naive
// UTC wall clock — never machine-local, which would skew every exported
// updatedAt by the server's timezone.

// The list endpoint scans the whole table on every hit, so it carries its
// own tight limiter (the per-address GET stays unlimited — it is a
// primary-key lookup).
const listRateLimiter = createRateLimiter({
  name: 'labels-list',
  requestsPerMinute: 10,
  burst: 3,
});

// 5 writes per minute per client (burst 5), mirroring the watch-writes
// bucket: the add/edit/remove gestures of one operator's labeling
// session, while a script cycling addresses cannot.
const labelsWriteLimiter = createRateLimiter({
  name: 'labels-writes',
  requestsPerMinute: 5,
  burst: 5,
});

// GET /labels — every label row across chains, the backup/export feed.
// Gated by requireAdminTokenIfConfigured: unlike the per-address read
// ("what does this address look like"), this dumps the operator's entire
// notes layer, which a shared deployment must not hand to
// unauthenticated readers. Deterministic ordering (chain, address) keeps
// repeated exports diff-friendly.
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
        // Same contract pin as the per-address GET: storage nulls read
        // as 'user' — the API never leaks a null source.
        source: row.source === 'builtin' ? 'builtin' : 'user',
        updatedAt: toIsoTimestamp(row.updatedAt),
      })),
    });
  } catch (error) {
    logger.error({ err: error }, 'Label list failed');
    return respondError(c, 500, 'internal_error', 'Failed to list labels');
  }
});

// PUT /chains/:chainId/labels/:address — upsert (full replace). The row's
// updatedAt rides the conflict path; createdAt keeps its original value on
// update and defaults to now() on first insert.
app.put('/chains/:chainId/labels/:address', requireAdminTokenIfConfigured, labelsWriteLimiter, async c => {
  const parsed = parseChainAndAddressRequest(c.req.param('chainId'), c.req.param('address'));
  if ('error' in parsed) return c.json(parsed, 400);

  const body = await readJsonBody(c, 'invalid_label');
  const parsedBody = parseLabelBody(body);
  // Same code ('invalid_label') as the invalid-JSON arm above — same
  // envelope, so one endpoint answers one error shape.
  if ('error' in parsedBody) {
    return respondError(c, 400, parsedBody.error, parsedBody.message);
  }

  const { chainId, address } = parsed;
  const { label, note } = parsedBody;

  try {
    // source is forced to 'user' on every write: an operator PUT over a
    // bundled seed converts the row into their own — user intent wins
    // over the dataset. Both the fresh-insert values and the
    // conflict-update set carry it (the update path is the conversion).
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

// DELETE /chains/:chainId/labels/:address — remove the label. Deleting an
// absent label is 404 (idempotence would hide typos in the client's key).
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
