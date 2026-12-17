import { Hono } from 'hono';
import { createLogger } from '../server/logger';
import { addressService } from '../services/AddressService';
import type { DiscoveredTransaction } from '../services/AddressService';
import {
  catchupScanJob,
  createOrReplaceScanJob,
  deleteScanJob,
  getScanFindings,
  getScanJobRow,
  hydrateFindings,
  isScanJobActive,
  listInternalTransactions,
  pauseScanJob,
  resumeScanJob,
  toScanJobDto,
  validateScanJobBody,
  type ScanJobDto,
} from '../services/AddressScanService';
import { requireAdminTokenIfConfigured } from '../middleware/admin-token';
import { getChainName } from '../config/chains';
import { setChainNameHeader } from './chain-name-header';
import { windowParam } from '../util/scanParams';

const logger = createLogger('addresses-routes');
import { getValidatedChainId, getValidatedAddress } from '../server/validation';
import { parsePaginationParams } from '../util/validation';
import { csvAttachmentHeaders } from '../util/csv';
import { formatNumber } from '../util/format';
import { formatTransactionForApi, safeJsonResponse } from '../server/serialization';
import {
  createApiError,
  invalidLimitResponse,
  invalidOffsetResponse,
  readOptionalJsonBody,
  respondError,
} from '../util/api-error';
import { createRateLimiter } from '../middleware/rate-limit';
import {
  ADDRESS_EXPORT_MAX_ROWS,
  buildAddressTransactionsCsv,
} from '../services/AddressExportService';

const app = new Hono();

// Wei-denominated value filter params: exactly a non-negative integer
// decimal string parses (BigInt-exact on the wire); anything else —
// negative, NaN, fractional, scientific — is undefined here and a loud
// 400 at the call site (never a silent fallthrough).
const WEI_VALUE_RE = /^\d+$/;
const parseWeiFilterParam = (raw: string | undefined): bigint | undefined => {
  if (raw === undefined) return undefined;
  if (!WEI_VALUE_RE.test(raw)) return undefined;
  return BigInt(raw);
};

// Method (function-selector) filter param: exactly '0x' + 8 hex chars
// (case-insensitive hex — the comparison lowercases both ends). Anything
// else is a loud 400 at the call site, never a silent fallthrough.
const METHOD_SELECTOR_RE = /^0x[0-9a-fA-F]{8}$/;

// Optional ?window= search-window override in blocks, shared by the list
// and export endpoints: windowParam (util/scanParams.ts, strict decimal
// 1..50_000_000) — undefined, junk, empty, out-of-range all fall back to
// the txCount-tiered default (echoed in `searchWindowBlocks`). Delta from
// the old local reader: 0 and oversized values now degrade to the default
// here instead of reaching the service's clamp.

app.get('/chains/:chainId/addresses/:address', async c => {
  const chainId = getValidatedChainId(c.req.param('chainId'));
  const address = getValidatedAddress(c.req.param('address'));

  try {
    const addressInfo = await addressService.getAddressInfo(chainId, address);
    c.header('X-Data-Source', 'blockchain');
    setChainNameHeader(c, chainId);

    const responseData = safeJsonResponse({
      chainId,
      chainName: getChainName(chainId),
      address: addressInfo,
      timestamp: new Date().toISOString(),
    });

    return c.json(responseData);
  } catch (error) {
    logger.error({ err: error }, 'Address API error');
    return respondError(c, 500, 'internal_error', 'Failed to get address info');
  }
});

app.get('/chains/:chainId/addresses/:address/persistent', async c => {
  const chainId = getValidatedChainId(c.req.param('chainId'));
  const address = getValidatedAddress(c.req.param('address'));

  try {
    const persistentData = await addressService.getPersistentAddressData(chainId, address);

    c.header('X-Data-Source', 'database');
    setChainNameHeader(c, chainId);

    const responseData = safeJsonResponse({
      chainId,
      chainName: getChainName(chainId),
      address,
      ...persistentData,
      timestamp: new Date().toISOString(),
    });

    return c.json(responseData);
  } catch (error) {
    logger.error({ err: error }, 'Address persistent data API error');
    return respondError(c, 500, 'internal_error', 'Failed to get address persistent data');
  }
});

// Per-address transaction history can fall back to live RPC scans when the
// DuckDB cache is cold, so the endpoint is rate-limited per client.
const addressTransactionsRateLimiter = createRateLimiter({
  name: 'address-transactions',
  requestsPerMinute: 10,
  burst: 3,
});

// Upper bound on deep-scan findings one transactions response hydrates and
// merges (newest first, per getScanFindings' order); one extra row is
// fetched purely to detect truncation. Without a bound, a long walk with
// tens of thousands of findings made every transactions request hydrate
// every one of them over RPC.
const DEEP_SCAN_FINDINGS_LIMIT = 500;

// Pagination params fail loudly with 400 on non-numeric input instead of
// silently degrading to NaN arithmetic (same philosophy as the offset
// validation in transactions.ts). Non-positive limits are rejected too;
// pages below 1 keep the existing clamp-to-1 behavior.
app.get(
  '/chains/:chainId/addresses/:address/transactions',
  addressTransactionsRateLimiter,
  async c => {
    const chainId = getValidatedChainId(c.req.param('chainId'));
    const address = getValidatedAddress(c.req.param('address'));

    // The unified list pagination (offset+limit; the API-wide convention
    // since the page/offset merge). A '-' spelling is junk here — the
    // address endpoints reject negatives rather than clamping them.
    const { offset, limit } = parsePaginationParams(
      c.req.query('offset'),
      c.req.query('limit'),
      { maxLimit: 50, defaultOffset: 0, minOffset: 0, negativeOffset: 'reject' },
    );

    if (limit === null) {
      return invalidLimitResponse(c);
    }
    if (offset === null) {
      return invalidOffsetResponse(c);
    }

    // Optional search-window override in blocks (shared windowParam
    // above: strict decimal 1..50_000_000, anything else keeps the
    // txCount-tiered default).
    const windowBlocks = windowParam(c.req.query('window'));

    // Additive opt-in (?balanceHistory=1): attaches `balancePoints` — the
    // cumulative discovered-delta series computed from the SAME cached
    // discovery set this endpoint paginates (see AddressService). Only the
    // literal '1' opts in; any other value keeps the response payload
    // byte-identical for existing consumers.
    const includeBalanceHistory = c.req.query('balanceHistory') === '1';

    // Optional narrowing filters (?fromAddress / ?toAddress / ?minValue /
    // ?maxValue / ?method), applied server-side over the SAME cached
    // discovered set for the current window — never a new scan, never a
    // coverage claim. Empty-string params read as absent (the limit/page
    // convention). Addresses validate through the same two-tier
    // getValidatedAddress as the path param; wei values must be
    // non-negative integer decimals (BigInt-exact — 'NaN', fractions,
    // negatives are loud 400s, not silent fallthroughs); the method filter
    // must be a 0x-prefixed 4-byte selector (hex case-insensitive,
    // compared lowercase-exact against the rows' own selectors).
    const echoParam = (raw: string | undefined): string | undefined =>
      raw !== undefined && raw !== '' ? raw : undefined;
    const rawFromAddress = echoParam(c.req.query('fromAddress'));
    const rawToAddress = echoParam(c.req.query('toAddress'));
    const rawMinValue = echoParam(c.req.query('minValue'));
    const rawMaxValue = echoParam(c.req.query('maxValue'));
    const rawMethod = echoParam(c.req.query('method'));

    let fromAddressFilter: string | undefined;
    if (rawFromAddress !== undefined) {
      try {
        fromAddressFilter = getValidatedAddress(rawFromAddress);
      } catch {
        return respondError(c, 400, 'invalid_address', 'fromAddress must be a valid hex address');
      }
    }
    let toAddressFilter: string | undefined;
    if (rawToAddress !== undefined) {
      try {
        toAddressFilter = getValidatedAddress(rawToAddress);
      } catch {
        return respondError(c, 400, 'invalid_address', 'toAddress must be a valid hex address');
      }
    }
    const parsedMinValue = parseWeiFilterParam(rawMinValue);
    const parsedMaxValue = parseWeiFilterParam(rawMaxValue);
    if (rawMinValue !== undefined && parsedMinValue === undefined) {
      return respondError(
        c,
        400,
        'invalid_value',
        'minValue must be a non-negative integer wei amount',
      );
    }
    if (rawMaxValue !== undefined && parsedMaxValue === undefined) {
      return respondError(
        c,
        400,
        'invalid_value',
        'maxValue must be a non-negative integer wei amount',
      );
    }
    // Method filter: validated as a 4-byte selector, forwarded lowercase
    // (the service compares lowercase-exact against row selectors).
    if (rawMethod !== undefined && !METHOD_SELECTOR_RE.test(rawMethod)) {
      return respondError(
        c,
        400,
        'invalid_method',
        'method must be a 0x-prefixed 4-byte selector (0x + 8 hex characters)',
      );
    }
    const methodFilter = rawMethod !== undefined ? rawMethod.toLowerCase() : undefined;

    // The service only sees a filters object when at least one filter is
    // present — the unfiltered call shape (and response) stays untouched.
    const txFilters =
      fromAddressFilter === undefined &&
      toAddressFilter === undefined &&
      parsedMinValue === undefined &&
      parsedMaxValue === undefined &&
      methodFilter === undefined
        ? undefined
        : {
            ...(fromAddressFilter !== undefined ? { fromAddress: fromAddressFilter } : {}),
            ...(toAddressFilter !== undefined ? { toAddress: toAddressFilter } : {}),
            ...(parsedMinValue !== undefined ? { minValue: parsedMinValue } : {}),
            ...(parsedMaxValue !== undefined ? { maxValue: parsedMaxValue } : {}),
            ...(methodFilter !== undefined ? { method: methodFilter } : {}),
          };

    try {
      // Additive deep-scan contract: the `deepScan` field appears ONLY when
      // a scan job row exists (no row → legacy response byte-identical).
      // Persisted findings merge into the discovered list; a completed
      // genesis-anchored walk is the ONLY sanctioned coverage lift.
      let scanJobDto: ScanJobDto | undefined;
      let deepScanFindings: DiscoveredTransaction[] | undefined;
      // The 'complete' lift is only honest when the completed scan's rows
      // actually made it into THIS response: a failed findings hydrate
      // degrades to the heuristic list, which must keep its own verdict,
      // and a truncated findings set never contains the complete walk's rows.
      let findingsMerged = false;
      let findingsTruncated = false;
      // The scan STATE (is there a job, how far did it get) is a DuckDB
      // read: a failure answers 503 rather than masquerading as "no scan
      // job" (absence is not proof of absence).
      try {
        const scanJobRow = await getScanJobRow(chainId, address);
        if (scanJobRow) {
          scanJobDto = toScanJobDto(scanJobRow);
          // Bounded, newest-first read (getScanFindings order): at most
          // DEEP_SCAN_FINDINGS_LIMIT findings are hydrated and merged, and
          // one extra row is fetched purely to detect truncation.
          const findingRows = await getScanFindings(chainId, address, {
            limit: DEEP_SCAN_FINDINGS_LIMIT + 1,
          });
          findingsTruncated = findingRows.length > DEEP_SCAN_FINDINGS_LIMIT;
          const keptRows = findingsTruncated
            ? findingRows.slice(0, DEEP_SCAN_FINDINGS_LIMIT)
            : findingRows;
          if (keptRows.length === 0) {
            findingsMerged = true;
          } else {
            try {
              deepScanFindings = await hydrateFindings(chainId, address, keptRows);
              findingsMerged = true;
            } catch (error) {
              // RPC hydration is a provider read, not a DB query: one stale
              // or reorged finding row (or a provider blip) must not fail
              // the whole list, so this step alone degrades to the
              // heuristic-only list — warn-logged, and the coverage verdict
              // is NOT lifted (see coverageLifted below).
              logger.warn(
                { err: error, chainId, address },
                'Deep-scan findings hydration failed; serving heuristic-only list',
              );
            }
          }
        }
      } catch (error) {
        logger.error({ err: error, chainId, address }, 'Deep-scan state read failed');
        return c.json(
          createApiError(
            503,
            'scan_state_unavailable',
            'Could not read the deep-scan state for this address. Retry shortly.',
          ),
          503,
        );
      }

      const result = await addressService.getAddressTransactions(
        chainId,
        address,
        limit,
        offset,
        windowBlocks,
        {
          includeBalancePoints: includeBalanceHistory,
          ...(deepScanFindings ? { deepScanFindings } : {}),
          ...(txFilters ? { filters: txFilters } : {}),
        },
      );
      c.header('X-Data-Source', result.method);
      setChainNameHeader(c, chainId);

      const totalPages = Math.max(1, Math.ceil(result.total / limit));
      // The only sanctioned 'complete' in the product: a finished,
      // genesis-anchored deep scan WHOSE ROWS ARE IN THIS RESPONSE. If the
      // findings hydration failed, the body carries heuristic-only data
      // and must not borrow the scan's verdict; if the findings set was
      // truncated, the response lacks the older rows and must not claim
      // the walk's completeness either.
      const coverageLifted =
        scanJobDto?.coverage === 'complete' && findingsMerged && !findingsTruncated;

      const responseData = safeJsonResponse({
        chainId,
        chainName: getChainName(chainId),
        address,
        transactions: result.transactions.map(formatTransactionForApi),
        total: result.total,
        pagination: {
          offset,
          limit,
          totalPages,
          total: result.total,
        },
        method: result.method,
        coverage: coverageLifted ? 'complete' : result.coverage,
        reason: coverageLifted ? 'deep-scan' : result.reason,
        searchWindowBlocks: result.searchWindowBlocks,
        ...(includeBalanceHistory
          ? {
              // Per-tx cumulative discovered deltas + the leading 0 anchor;
              // count includes the anchor (discovered txs + 1 when non-empty).
              balancePoints: result.balancePoints ?? [],
              balancePointsCount: result.balancePoints?.length ?? 0,
            }
          : {}),
        // Echo of the filters applied, exactly as received — present ONLY
        // when at least one filter param was sent (unfiltered responses
        // stay byte-identical). `total`/pagination above already describe
        // the filtered view; filters never claim completeness.
        ...(txFilters
          ? {
              filtersApplied: {
                ...(rawFromAddress !== undefined ? { fromAddress: rawFromAddress } : {}),
                ...(rawToAddress !== undefined ? { toAddress: rawToAddress } : {}),
                ...(rawMinValue !== undefined ? { minValue: rawMinValue } : {}),
                ...(rawMaxValue !== undefined ? { maxValue: rawMaxValue } : {}),
                ...(rawMethod !== undefined ? { method: rawMethod } : {}),
              },
            }
          : {}),
        ...(scanJobDto ? { deepScan: scanJobDto, findingsTruncated } : {}),
        timestamp: new Date().toISOString(),
      });

      return c.json(responseData);
    } catch (error) {
      logger.error({ err: error }, 'Address transactions API error');
      return respondError(c, 500, 'internal_error', 'Failed to get address transactions');
    }
  },
);

// GET /chains/:chainId/addresses/:address/transactions/export — CSV of the
// SAME discovered set the transactions list paginates through (identical
// service call, params and validation), so the download always matches
// what the list shows. Like the list, the export re-runs a potentially
// expensive heuristic scan, so it carries its own tight limiter (mirroring
// the events export route's 5/min with a burst of 2).
const addressTransactionsExportRateLimiter = createRateLimiter({
  name: 'address-transactions-export',
  requestsPerMinute: 5,
  burst: 2,
});
app.get(
  '/chains/:chainId/addresses/:address/transactions/export',
  addressTransactionsExportRateLimiter,
  async c => {
    const chainId = getValidatedChainId(c.req.param('chainId'));
    const address = getValidatedAddress(c.req.param('address'));

    // Same window parsing as the list endpoint (shared windowParam:
    // strict decimal 1..50_000_000, anything else keeps the tiered
    // default).
    const windowBlocks = windowParam(c.req.query('window'));

    // Chunked exports start at a non-negative integer offset; anything
    // else fails loudly (same philosophy as the list's page validation)
    // rather than exporting from a mystery position. Uncapped: the chunk
    // size is the export row budget the response enforces separately.
    const { offset } = parsePaginationParams(c.req.query('offset'), undefined, {
      negativeOffset: 'reject',
    });
    if (offset === null) {
      return invalidOffsetResponse(c);
    }

    try {
      // One service call for the whole discovered set (the discovery
      // budget is bounded server-side; limit here is the export cap).
      const result = await addressService.getAddressTransactions(
        chainId,
        address,
        ADDRESS_EXPORT_MAX_ROWS,
        offset,
        windowBlocks,
      );

      // Refuse instead of truncating: a silently capped CSV would look
      // complete (heuristic windows stay far below the cap; backstop).
      if (result.total > ADDRESS_EXPORT_MAX_ROWS) {
        return respondError(
          c,
          400,
          'too_many_rows',
          `Export limited to ${formatNumber(ADDRESS_EXPORT_MAX_ROWS)} rows; ${formatNumber(result.total)} discovered — narrow the window`,
        );
      }

      const csv = buildAddressTransactionsCsv(result.transactions);

      // The filename lowercases the address (this route's convention);
      // csvAttachmentHeaders stamps the rest verbatim.
      for (const [name, value] of Object.entries(
        csvAttachmentHeaders('address-transactions', chainId, address.toLowerCase()),
      )) {
        c.header(name, value);
      }
      // An empty discovered set still downloads: header-only CSV, an
      // honest "nothing found", not an error.
      return c.body(csv);
    } catch (error) {
      logger.error({ err: error }, 'Address transactions export API error');
      return respondError(c, 500, 'internal_error', 'Failed to export address transactions');
    }
  },
);

// ============================================================
// Deep scan — persistent per-address transaction-discovery jobs.
// Writes (create/pause/resume/delete) are admin-opt-in gated and share
// one 3/min burst-2 bucket (a scan job drives long-lived RPC walks);
// GET is an open read. Tag bounds resolve ONCE at creation to concrete
// numbers; stored rows never carry tags.
// ============================================================
const addressScanWriteLimiter = createRateLimiter({
  name: 'address-scan-write',
  requestsPerMinute: 3,
  burst: 2,
});

// POST /chains/:chainId/addresses/:address/scan — create (202), return
// the existing job when the resolved bounds match (200, idempotent),
// 400 invalid_bounds on bad bodies/bounds, 400 scan_conflict when a job
// with different bounds exists unless force resets it. The walk runs in
// the background (202-async start); poll GET for progress.
app.post(
  '/chains/:chainId/addresses/:address/scan',
  requireAdminTokenIfConfigured,
  addressScanWriteLimiter,
  async c => {
    const chainId = getValidatedChainId(c.req.param('chainId'));
    const address = getValidatedAddress(c.req.param('address'));

    const rawBody = await readOptionalJsonBody(c);
    const body = rawBody === undefined ? {} : rawBody;

    const validated = validateScanJobBody(body);
    if (!validated.ok) {
      return respondError(c, 400, 'invalid_bounds', validated.message);
    }

    try {
      const outcome = await createOrReplaceScanJob(chainId, address, {
        fromBlock: validated.fromBlock,
        toBlock: validated.toBlock,
        force: validated.force,
        includeTraces: validated.includeTraces,
      });
      if (!outcome.ok) {
        return respondError(c, 400, 'invalid_bounds', outcome.message);
      }
      if (outcome.result.outcome === 'conflict') {
        return respondError(c, 400, 'scan_conflict', outcome.result.message);
      }

      setChainNameHeader(c, chainId);
      return c.json(
        toScanJobDto(outcome.result.job),
        outcome.result.outcome === 'created' ? 202 : 200,
      );
    } catch (error) {
      logger.error({ err: error }, 'Create address scan API error');
      return respondError(c, 500, 'internal_error', 'Failed to create address scan');
    }
  },
);

// GET /chains/:chainId/addresses/:address/scan — open read of the job
// (404 when no job row exists).
app.get('/chains/:chainId/addresses/:address/scan', async c => {
  const chainId = getValidatedChainId(c.req.param('chainId'));
  const address = getValidatedAddress(c.req.param('address'));

  try {
    const row = await getScanJobRow(chainId, address);
    if (!row) {
      return respondError(c, 404, 'no_scan_job', 'No scan job exists for this address');
    }
    setChainNameHeader(c, chainId);
    return c.json(toScanJobDto(row));
  } catch (error) {
    logger.error({ err: error }, 'Get address scan API error');
    return respondError(c, 500, 'internal_error', 'Failed to get address scan');
  }
});

// GET /chains/:chainId/addresses/:address/scan/internal-transactions —
// the internal transactions a traced deep scan recorded, paginated
// newest-first. An address with no rows (unknown, or a walk that never
// opted into tracing, or a provider without debug_traceTransaction) is
// an honest empty page, never an error. Open read like GET /scan: a
// DuckDB page, not an RPC walk, so it draws no limiter bucket.
app.get('/chains/:chainId/addresses/:address/scan/internal-transactions', async c => {
  const chainId = getValidatedChainId(c.req.param('chainId'));
  const address = getValidatedAddress(c.req.param('address'));

  // Same fail-loud pagination philosophy as the transactions list
  // (~parseInt + NaN check): non-numeric, negative offset, and
  // non-positive limit are 400s instead of silent NaN arithmetic; the
  // page cap is 100.
  const { offset, limit } = parsePaginationParams(c.req.query('offset'), c.req.query('limit'), {
    negativeOffset: 'reject',
    defaultLimit: 50,
    maxLimit: 100,
  });

  if (offset === null) {
    return invalidOffsetResponse(c);
  }
  if (limit === null) {
    return invalidLimitResponse(c);
  }

  try {
    const page = await listInternalTransactions(chainId, address, {
      offset,
      limit,
    });
    setChainNameHeader(c, chainId);
    return c.json(page);
  } catch (error) {
    logger.error({ err: error }, 'List scan internal transactions API error');
    return respondError(c, 500, 'internal_error', 'Failed to list internal transactions');
  }
});

// POST /chains/:chainId/addresses/:address/scan/pause — flags the live
// loop; the job settles into 'paused' at its last checkpointed cursor.
app.post(
  '/chains/:chainId/addresses/:address/scan/pause',
  requireAdminTokenIfConfigured,
  addressScanWriteLimiter,
  async c => {
    const chainId = getValidatedChainId(c.req.param('chainId'));
    const address = getValidatedAddress(c.req.param('address'));

    try {
      const row = await getScanJobRow(chainId, address);
      // Only a genuinely walking job can pause: the row claims 'running'
      // AND a live loop exists for it. A 'running' row without a loop is a
      // restart-stranded job (reconcile flips it to 'error' at startup).
      if (row?.status !== 'running' || !isScanJobActive(chainId, address)) {
        return respondError(
          c,
          400,
          'invalid_state',
          `Scan job is not running (status: ${row?.status ?? 'none'})`,
        );
      }

      pauseScanJob(chainId, address);

      setChainNameHeader(c, chainId);
      // The row still reads 'running' until the loop settles the current
      // segment; polling GET observes the 'paused' flip within a segment.
      return c.json(toScanJobDto(row), 202);
    } catch (error) {
      logger.error({ err: error }, 'Pause address scan API error');
      return respondError(c, 500, 'internal_error', 'Failed to pause address scan');
    }
  },
);

// POST /chains/:chainId/addresses/:address/scan/resume — continue a
// paused job exactly from its checkpointed cursor.
app.post(
  '/chains/:chainId/addresses/:address/scan/resume',
  requireAdminTokenIfConfigured,
  addressScanWriteLimiter,
  async c => {
    const chainId = getValidatedChainId(c.req.param('chainId'));
    const address = getValidatedAddress(c.req.param('address'));

    try {
      const resumed = await resumeScanJob(chainId, address);
      if (!resumed.ok) {
        return respondError(c, 400, 'invalid_state', resumed.message);
      }

      setChainNameHeader(c, chainId);
      return c.json(toScanJobDto(resumed.job), 202);
    } catch (error) {
      logger.error({ err: error }, 'Resume address scan API error');
      return respondError(c, 500, 'internal_error', 'Failed to resume address scan');
    }
  },
);

// POST /chains/:chainId/addresses/:address/scan/catchup — extend a
// settled walk's toBlock to the CURRENT chain head, preserving cursor
// and findings. 404 no_scan_job / 400 invalid_state (running — extending
// bounds under a live loop is unsafe) / 400 already_caught_up / 202 with
// the updated job (blocksTotal recomputed, blocksWalked unchanged so
// progress dips honestly; a completed walk requeues and resumes from
// cursor + 1).
app.post(
  '/chains/:chainId/addresses/:address/scan/catchup',
  requireAdminTokenIfConfigured,
  addressScanWriteLimiter,
  async c => {
    const chainId = getValidatedChainId(c.req.param('chainId'));
    const address = getValidatedAddress(c.req.param('address'));

    try {
      const result = await catchupScanJob(chainId, address);
      if (!result.ok) {
        if (result.error === 'no_scan_job') {
          return respondError(c, 404, 'no_scan_job', 'No scan job exists for this address');
        }
        return respondError(c, 400, result.error, result.message);
      }

      setChainNameHeader(c, chainId);
      return c.json(toScanJobDto(result.job), 202);
    } catch (error) {
      logger.error({ err: error }, 'Catch up address scan API error');
      return respondError(c, 500, 'internal_error', 'Failed to catch up address scan');
    }
  },
);

// DELETE /chains/:chainId/addresses/:address/scan — idempotent removal
// of the job row AND its findings.
app.delete(
  '/chains/:chainId/addresses/:address/scan',
  requireAdminTokenIfConfigured,
  addressScanWriteLimiter,
  async c => {
    const chainId = getValidatedChainId(c.req.param('chainId'));
    const address = getValidatedAddress(c.req.param('address'));

    try {
      await deleteScanJob(chainId, address);
      return c.body(null, 204);
    } catch (error) {
      logger.error({ err: error }, 'Delete address scan API error');
      return respondError(c, 500, 'internal_error', 'Failed to delete address scan');
    }
  },
);

export default app;
