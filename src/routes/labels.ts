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
import { parseCsv, CsvParseError } from '../util/csvParse';
import { escapeCsvField } from '../util/csv';
import type { LabelsImportInvalidRow, LabelsImportResponse } from '../types/metadata';

const logger = createLogger('labels-routes');

const app = new Hono();

type LabelSource = 'builtin' | 'pack' | 'user';

const normalizeLabelSource = (raw: string | null | undefined): LabelSource =>
  raw === 'builtin' || raw === 'pack' ? raw : 'user';

const LABELS_CSV_HEADER = 'chainId,address,label,note,source,updatedAt';
const LABELS_IMPORT_MAX_CHARS = 2_000_000;
const LABELS_IMPORT_MAX_ROWS = 50_000;
const LABELS_IMPORT_INVALID_SAMPLE = 20;
const LABELS_IMPORT_CHUNK_SIZE = 500;
const HEX_ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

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
    .select({
      label: addressLabels.label,
      note: addressLabels.note,
      source: addressLabels.source,
      updatedAt: addressLabels.updatedAt,
    })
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
    const source = normalizeLabelSource(row.source);
    return c.json({
      label: row.label,
      note: row.note,
      source,
      updatedAt: toIsoTimestamp(row.updatedAt),
    });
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
        source: normalizeLabelSource(row.source),
        updatedAt: toIsoTimestamp(row.updatedAt),
      })),
    });
  } catch (error) {
    logger.error({ err: error }, 'Label list failed');
    return respondError(c, 500, 'internal_error', 'Failed to list labels');
  }
});

const labelsExportLimiter = createRateLimiter({
  name: 'labels-export',
  requestsPerMinute: 10,
  burst: 3,
});

const labelsImportLimiter = createRateLimiter({
  name: 'labels-import',
  requestsPerMinute: 3,
  burst: 2,
});

app.get('/labels/export', requireAdminTokenIfConfigured, labelsExportLimiter, async c => {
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
    const lines = [LABELS_CSV_HEADER];
    for (const row of rows) {
      lines.push(
        [
          String(row.chainId),
          escapeCsvField(row.address),
          escapeCsvField(row.label ?? ''),
          escapeCsvField(row.note ?? ''),
          escapeCsvField(normalizeLabelSource(row.source)),
          escapeCsvField(toIsoTimestamp(row.updatedAt) ?? ''),
        ].join(','),
      );
    }
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    return c.body(`${lines.join('\n')}\n`, 200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="labels-${timestamp}.csv"`,
      'Cache-Control': 'no-store',
    });
  } catch (error) {
    logger.error({ err: error }, 'Label export failed');
    return respondError(c, 500, 'internal_error', 'Failed to export labels');
  }
});

type ImportableLabelRow = {
  line: number;
  chainId: number;
  address: `0x${string}`;
  label: string | null;
  note: string | null;
};

app.post('/labels/import', requireAdminTokenIfConfigured, labelsImportLimiter, async c => {
  const declaredLength = c.req.header('content-length');
  if (declaredLength !== undefined) {
    const parsedLength = Number(declaredLength);
    if (Number.isFinite(parsedLength) && parsedLength > LABELS_IMPORT_MAX_CHARS) {
      return respondError(
        c,
        413,
        'payload_too_large',
        `CSV body exceeds ${LABELS_IMPORT_MAX_CHARS} characters`,
      );
    }
  }

  let text: string;
  try {
    text = await c.req.text();
  } catch (error) {
    logger.error({ err: error }, 'Label import body read failed');
    return respondError(c, 400, 'invalid_csv', 'Could not read the CSV request body');
  }
  if (text.length > LABELS_IMPORT_MAX_CHARS) {
    return respondError(
      c,
      413,
      'payload_too_large',
      `CSV body exceeds ${LABELS_IMPORT_MAX_CHARS} characters`,
    );
  }

  let parsed: ReturnType<typeof parseCsv>;
  try {
    parsed = parseCsv(text);
  } catch (error) {
    if (error instanceof CsvParseError) {
      return respondError(c, 400, 'invalid_csv', error.message);
    }
    logger.error({ err: error }, 'Label import CSV parse failed');
    return respondError(c, 500, 'internal_error', 'Failed to import labels');
  }

  const headerLookup = new Map<string, number>();
  parsed.header.forEach((name, index) => {
    const key = name.trim().toLowerCase();
    if (!headerLookup.has(key)) headerLookup.set(key, index);
  });
  const chainIdColumn = headerLookup.get('chainid');
  const addressColumn = headerLookup.get('address');
  if (chainIdColumn === undefined || addressColumn === undefined) {
    return respondError(c, 400, 'invalid_csv', 'CSV header must include chainId and address');
  }
  const labelColumn = headerLookup.get('label');
  const noteColumn = headerLookup.get('note');

  if (parsed.records.length > LABELS_IMPORT_MAX_ROWS) {
    return respondError(
      c,
      400,
      'too_many_rows',
      `CSV has ${parsed.records.length} rows; the limit is ${LABELS_IMPORT_MAX_ROWS}`,
    );
  }

  const validRows: ImportableLabelRow[] = [];
  const invalidRows: LabelsImportInvalidRow[] = [];
  let invalidCount = 0;
  const recordInvalid = (line: number, reason: string) => {
    invalidCount += 1;
    if (invalidRows.length < LABELS_IMPORT_INVALID_SAMPLE) {
      invalidRows.push({ line, reason });
    }
  };

  for (const record of parsed.records) {
    if (record.cells.length !== parsed.header.length) {
      recordInvalid(
        record.line,
        `expected ${parsed.header.length} cells, got ${record.cells.length}`,
      );
      continue;
    }
    const chainIdRaw = (record.cells[chainIdColumn] ?? '').trim();
    const chainId = Number(chainIdRaw);
    if (!/^\d+$/.test(chainIdRaw) || !Number.isSafeInteger(chainId) || chainId <= 0) {
      recordInvalid(record.line, 'chainId must be a positive integer');
      continue;
    }
    const addressRaw = (record.cells[addressColumn] ?? '').trim();
    if (!HEX_ADDRESS_RE.test(addressRaw)) {
      recordInvalid(record.line, 'address must be a 0x-prefixed 40 hex character address');
      continue;
    }
    const labelRaw = labelColumn === undefined ? '' : (record.cells[labelColumn] ?? '').trim();
    if (labelRaw.length > LABEL_MAX_LENGTH) {
      recordInvalid(record.line, `label must be at most ${LABEL_MAX_LENGTH} characters`);
      continue;
    }
    const noteRaw = noteColumn === undefined ? '' : (record.cells[noteColumn] ?? '').trim();
    if (noteRaw.length > NOTE_MAX_LENGTH) {
      recordInvalid(record.line, `note must be at most ${NOTE_MAX_LENGTH} characters`);
      continue;
    }
    if (labelRaw === '' && noteRaw === '') {
      recordInvalid(record.line, 'label and note are both empty');
      continue;
    }
    validRows.push({
      line: record.line,
      chainId,
      address: addressRaw.toLowerCase() as `0x${string}`,
      label: labelRaw === '' ? null : labelRaw,
      note: noteRaw === '' ? null : noteRaw,
    });
  }

  if (validRows.length > 0) {
    const importTime = new Date();
    try {
      await db.transaction(async tx => {
        for (let index = 0; index < validRows.length; index += LABELS_IMPORT_CHUNK_SIZE) {
          const chunk = validRows.slice(index, index + LABELS_IMPORT_CHUNK_SIZE);
          const values: Array<typeof addressLabels.$inferInsert> = chunk.map(row => ({
            chainId: row.chainId,
            address: row.address,
            label: row.label,
            note: row.note,
            source: 'user',
            createdAt: importTime,
            updatedAt: importTime,
          }));
          await tx
            .insert(addressLabels)
            .values(values)
            .onConflictDoUpdate({
              target: [addressLabels.chainId, addressLabels.address],
              set: {
                label: sql`excluded.label`,
                note: sql`excluded.note`,
                source: 'user',
                updatedAt: sql`now()`,
              },
            });
        }
      });
    } catch (error) {
      logger.error({ err: error }, 'Label import failed');
      return respondError(c, 500, 'internal_error', 'Failed to import labels');
    }
  }

  const response: LabelsImportResponse = {
    imported: validRows.length,
    invalid: invalidCount,
    invalidRows,
  };
  return c.json(response);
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
  const now = new Date();

  try {
    await db
      .insert(addressLabels)
      // Explicit timestamps: the DuckDB adapter rewrites `default` INSERT tokens to NULL.
      .values({ chainId, address, label, note, source: 'user', createdAt: now, updatedAt: now })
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
