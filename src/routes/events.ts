import { Hono } from 'hono';
import type { Context } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { Abi } from 'viem';
import { createLogger } from '../server/logger';
import { createRateLimiter } from '../middleware/rate-limit';
import { getChainName } from '../config/chains';
import { setChainNameHeader } from './chain-name-header';
import {
  parseChainAndAddressParams,
  parsePaginationParams,
  parseStrictInteger,
} from '../util/validation';
import {
  addIndexingRange,
  getIndexingRanges,
  updateIndexingRange,
  deleteIndexingRange,
  startIndexingRange,
  pauseIndexingRange,
  resumeIndexingRange,
  getActiveRangeJob,
  getContractEvents,
  getEventStatistics,
  getIndexingStatus,
  updateRangeStatus,
  createRangeAll,
  createRangeRecent,
  createRangeFirst,
  createRangeContinue,
  createRangeCatchup,
  type EventArgFilters,
  type EventTopicFilters,
} from '../services/EventIndexingService';
import {
  buildEventsCsv,
  EXPORT_MAX_ROWS,
  fetchFilteredEventsForExport,
  getFilteredEventCount,
} from '../services/EventExportService';
import { safeJsonResponse } from '../server/serialization';
import { csvAttachmentHeaders } from '../util/csv';
import {
  createApiError,
  invalidLimitResponse,
  invalidOffsetResponse,
  readJsonBody,
  readOptionalJsonBody,
  respondError,
} from '../util/api-error';
import { contractSourceService } from '../services/ContractSourceService';
import { requireAdminTokenIfConfigured } from '../middleware/admin-token';
import type { BlockTagInput } from '@/types/events';

const logger = createLogger('events-routes');
const app = new Hono();

const VALID_BLOCK_TAGS = ['latest', 'finalized', 'safe', 'earliest'];

// Range bounds arrive as concrete block numbers or one of the supported
// block tags; the service resolves tags to concrete numbers before storing.
const isValidBlockBound = (value: unknown): value is BlockTagInput =>
  typeof value === 'number' || (typeof value === 'string' && VALID_BLOCK_TAGS.includes(value));

// Loose wire shapes for the range write bodies: the guards inside each
// handler are the actual runtime validation (bounds, mode, blockCount);
// direction/priority/abi pass through to the service unvalidated, exactly
// as they did when c.req.json() returned any — these types only write
// that implied contract down. The direction union mirrors
// EventIndexingService's RangeDirection; a drift fails at the service
// call, not silently.
type RangeWriteBody = {
  fromBlock?: BlockTagInput;
  toBlock?: BlockTagInput;
  direction?: 'forward' | 'backward';
  priority?: number;
};

type QuickRangeBody = {
  mode?: string;
  blockCount?: number;
  direction?: 'forward' | 'backward';
  priority?: number;
  abi?: Abi;
  confirmFullHistory?: unknown;
};

const validateChainAndAddress = (chainIdStr: string, addressStr: string) => {
  const parsed = parseChainAndAddressParams(chainIdStr, addressStr);
  if ('error' in parsed) {
    // Chain failures keep today's surface: the HTTPException escapes this
    // helper and the app-level onError renders it as the canonical JSON
    // envelope (the short message doubles as the machine-readable error
    // code). Address failures convert to the JSON error shape used across
    // this file instead — the two-tier verdict's message rides along
    // (all-lowercase/all-uppercase pass as the checksum-less convention,
    // a mixed-case address must carry a correct EIP-55 checksum).
    if (parsed.error === 'invalid_chain_id' || parsed.error === 'unsupported_chain') {
      throw new HTTPException(400, { message: parsed.message });
    }
    return {
      error: createApiError(400, 'invalid_address', parsed.message),
      status: 400 as const,
    };
  }

  // Storage keys stay lowercase (C-3): rows written before checksum-tight
  // validation remain reachable.
  return parsed;
};

// The :rangeId URL segment, once for every range route that addresses a
// specific range (PATCH/DELETE/start/pause/resume). Strict decimal
// parse (parseStrictInteger): parseInt() accepted a valid prefix, so
// `…/ranges/3abc` addressed range 3, `…/ranges/0x10` range 16 and
// `…/ranges/1e3` range 1 — a mutating request could delete, start or
// pause a range the caller never named. Junk is 400 before any service is
// reached, same rule as every other numeric route param.
type ApiErrorBody = ReturnType<typeof createApiError>;

const readRangeIdParam = (
  raw: string,
): { rangeId: number } | { error: ApiErrorBody; status: 400 } => {
  const rangeId = parseStrictInteger(raw);
  return rangeId === null
    ? { error: createApiError(400, 'invalid_range_id', 'rangeId must be a number'), status: 400 }
    : { rangeId };
};

// The :rangeId routes' shared param prologue, once: chain+address
// validation first (the same precedence as every other route in this
// file — chain errors throw HTTPException, address errors return the
// 400), then the strict rangeId parse. Takes the raw strings (not `c`)
// so callers keep their route-typed `c.req.param(...)` inference — a
// generic Context here would widen the params to `string | undefined`.
const resolveRangeParams = (
  chainIdStr: string,
  addressStr: string,
  rangeIdStr: string,
): { chainId: number; address: `0x${string}`; rangeId: number } | { error: ApiErrorBody; status: 400 } => {
  const result = validateChainAndAddress(chainIdStr, addressStr);
  if ('error' in result) return result;
  const rangeIdParsed = readRangeIdParam(rangeIdStr);
  if ('error' in rangeIdParsed) return rangeIdParsed;
  return {
    chainId: result.chainId,
    address: result.address,
    rangeId: rangeIdParsed.rangeId,
  };
};

// Query params shared by the events list and export endpoints. Malformed
// argFilters fail loudly with 400 instead of being ignored: silently dropping
// them would present unfiltered results as if they were filtered. The same
// goes for non-scalar filter values — a typo like {a: [1,2]} must not run the
// query unfiltered and return a wrong answer that looks right — and for junk
// block bounds, which must not be treated as absent.
type ParsedEventFilters =
  | (EventArgFiltersOwner & { topics?: EventTopicFilters })
  | { error: ApiErrorBody; status: 400 };

type EventArgFiltersOwner = {
  eventName?: string;
  fromBlock?: number;
  toBlock?: number;
  argFilters?: EventArgFilters;
};

const parseEventFilters = (searchParams: URLSearchParams): ParsedEventFilters => {
  // Same loud-400 contract as page/pageSize above: junk like 'abc' used to
  // be treated as absent, silently dropping the bound. Empty string and
  // missing stay absent, and only plain decimal is honored — hex block
  // numbers were never meaningful input (parseInt with radix 10 reads
  // '0x10' as 0) and the UI only ever sends Number.prototype.toString().
  const parseBlock = (
    key: string,
    errorCode: string,
  ): number | undefined | { error: ApiErrorBody; status: 400 } => {
    const raw = searchParams.get(key);
    if (raw === null || raw === '') return undefined;
    // Strict decimal parse: parseInt() accepted a valid prefix, so
    // `?fromBlock=100abc` filtered from block 100 instead of 400-ing.
    const parsed = parseStrictInteger(raw);
    if (parsed === null) {
      return {
        error: createApiError(
          400,
          errorCode,
          `${key} must be a decimal block number, e.g. ${key}=18000000`,
        ),
        status: 400 as const,
      };
    }
    return parsed;
  };

  let argFilters: EventArgFilters | undefined;
  const argFiltersRaw = searchParams.get('argFilters');
  if (argFiltersRaw !== null && argFiltersRaw !== '') {
    let parsed: unknown;
    try {
      parsed = JSON.parse(argFiltersRaw);
    } catch {
      parsed = undefined;
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return {
        error: createApiError(
          400,
          'invalid_arg_filters',
          'argFilters must be a JSON object of {argName: string | number | boolean}',
        ),
        status: 400 as const,
      };
    }
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
        return {
          error: createApiError(
            400,
            'invalid_arg_filters',
            `argFilters.${key} must be a scalar — expected the shape {argName: string | number | boolean}`,
          ),
          status: 400 as const,
        };
      }
    }
    argFilters = parsed as EventArgFilters;
  }

  const topics: EventTopicFilters = {};
  for (const key of ['topic0', 'topic1', 'topic2', 'topic3'] as const) {
    const raw = searchParams.get(key);
    if (raw !== null && raw !== '') {
      topics[key] = raw.toLowerCase();
    }
  }

  const eventName = searchParams.get('eventName');

  const fromBlock = parseBlock('fromBlock', 'invalid_from_block');
  if (typeof fromBlock === 'object') return { error: fromBlock.error, status: fromBlock.status };
  const toBlock = parseBlock('toBlock', 'invalid_to_block');
  if (typeof toBlock === 'object') return { error: toBlock.error, status: toBlock.status };

  return {
    eventName: eventName !== null && eventName !== '' ? eventName : undefined,
    fromBlock,
    toBlock,
    argFilters,
    topics: (topics.topic0 ?? topics.topic1 ?? topics.topic2 ?? topics.topic3) ? topics : undefined,
  };
};

// ABI resolution shared by the start/resume/quick routes: an explicit
// request-body ABI wins, then the server-side contract source
// (implementation side first); { ok: true, abi: [] } when neither has
// one. A lookup that FAILED is not "no ABI": the DuckDB read, Sourcify
// fallback or JSON parse failing answers { ok: false, cause } so callers
// report a retryable backend failure instead of telling the user to
// verify a contract that may already be verified (invariant 9).
type IndexingAbiResolution =
  | { ok: true; abi: unknown[] }
  | { ok: false; cause: unknown };

const resolveIndexingAbi = async (
  bodyAbi: unknown,
  chainId: number,
  address: `0x${string}`,
): Promise<IndexingAbiResolution> => {
  if (Array.isArray(bodyAbi) && bodyAbi.length > 0) return { ok: true, abi: bodyAbi };
  try {
    const contractSource = await contractSourceService.getContractSource(chainId, address);
    const abiStr = contractSource?.implementationContract?.abi ?? contractSource?.abi;
    if (abiStr) return { ok: true, abi: JSON.parse(abiStr) as unknown[] };
  } catch (cause) {
    return { ok: false, cause };
  }
  return { ok: true, abi: [] };
};

// Quick-create auto-start: a freshly created 'pending' range reads as
// "indexing started" in the UI, so mirror the /start route's semantics and
// kick the background job off immediately. The returned outcome rides
// along on the quick response instead of failing the create: a missing
// ABI keeps the range pending and startable later.
const autoStartQuickRange = async (
  chainId: number,
  address: `0x${string}`,
  rangeId: number,
  bodyAbi: unknown,
): Promise<{ started: boolean; startError?: string }> => {
  const resolved = await resolveIndexingAbi(bodyAbi, chainId, address);

  if (!resolved.ok) {
    // The range itself was created; a failed lookup only keeps it pending
    // and is reported with its own wording so the user retries the lookup
    // instead of chasing a "verify the contract" instruction.
    logger.error(
      { err: resolved.cause, chainId, address, rangeId },
      'ABI lookup failed for quick-created range',
    );
    return {
      started: false,
      startError:
        'ABI lookup failed — the range stays pending. Retry starting it shortly, or send an abi in the request body.',
    };
  }

  if (resolved.abi.length === 0) {
    return {
      started: false,
      startError:
        'No ABI available — the range stays pending. Verify the contract or send an abi in the request body, then start it.',
    };
  }

  if (getActiveRangeJob(chainId, address, rangeId)) {
    return { started: false, startError: 'Range is already being indexed' };
  }

  // Indexing a range can run for hours: acknowledge immediately and let
  // the loop continue in the background, exactly like the /start route.
  void startIndexingRange(chainId, address, rangeId, resolved.abi as Abi).catch(err =>
    logger.error({ err }, 'Background indexing failed'),
  );
  return { started: true };
};

// GET /chains/:chainId/contracts/:address/events/statistics
app.get('/chains/:chainId/contracts/:address/events/statistics', async c => {
  const result = validateChainAndAddress(c.req.param('chainId'), c.req.param('address'));
  if ('error' in result) return c.json(result.error, result.status);

  const { chainId, address } = result;

  try {
    const stats = await getEventStatistics(chainId, address);

    setChainNameHeader(c, chainId);
    c.header('Cache-Control', 'public, max-age=30');

    return c.json(
      safeJsonResponse({
        chainId,
        chainName: getChainName(chainId),
        contractAddress: address,
        ...stats,
        timestamp: new Date().toISOString(),
      }),
    );
  } catch (error) {
    logger.error({ err: error, chainId, address }, 'Event statistics API error');
    return respondError(
      c,
      500,
      'internal_error',
      'Failed to fetch event statistics',
    );
  }
});

// GET /chains/:chainId/contracts/:address/events/indexing-status
app.get('/chains/:chainId/contracts/:address/events/indexing-status', async c => {
  const result = validateChainAndAddress(c.req.param('chainId'), c.req.param('address'));
  if ('error' in result) return c.json(result.error, result.status);

  const { chainId, address } = result;

  try {
    const status = await getIndexingStatus(chainId, address);

    c.header('X-Data-Source', 'database');
    setChainNameHeader(c, chainId);
    c.header('Cache-Control', 'public, max-age=5');

    return c.json(status);
  } catch (error) {
    logger.error({ err: error, chainId, address }, 'Event indexing status API error');
    // 503 + error envelope: answering 200 with zeroed counters would
    // fabricate an "indexed nothing" state the database never reported.
    return c.json(
      createApiError(
        503,
        'indexing_status_unavailable',
        'Failed to load indexing status',
      ),
      503,
    );
  }
});

// GET /chains/:chainId/contracts/:address/events — query indexed events
app.get('/chains/:chainId/contracts/:address/events', async c => {
  const result = validateChainAndAddress(c.req.param('chainId'), c.req.param('address'));
  if ('error' in result) return c.json(result.error, result.status);

  const { chainId, address } = result;

  // Unified list pagination: offset+limit (same contract as the address
  // list). Junk would otherwise flow into the SQL offset and surface as a
  // 500; a '-' spelling is junk. A NUMERIC below-one limit clamps to 1
  // (only non-numeric input 400s), preserving the legacy pageSize rule.
  const { offset, limit } = parsePaginationParams(
    c.req.query('offset'),
    c.req.query('limit'),
    {
      defaultOffset: 0,
      minOffset: 0,
      negativeOffset: 'reject',
      defaultLimit: 50,
      maxLimit: 1000,
      limitBelowOne: 'clamp',
    },
  );
  if (offset === null) {
    return invalidOffsetResponse(c);
  }
  if (limit === null) {
    return invalidLimitResponse(c);
  }
  const parsedFilters = parseEventFilters(new URL(c.req.url).searchParams);
  if ('error' in parsedFilters) return c.json(parsedFilters.error, parsedFilters.status);

  try {
    const data = await getContractEvents(chainId, address, {
      offset,
      limit,
      eventName: parsedFilters.eventName,
      fromBlock: parsedFilters.fromBlock,
      toBlock: parsedFilters.toBlock,
      argFilters: parsedFilters.argFilters,
      topics: parsedFilters.topics,
    });

    c.header('X-Data-Source', 'database');
    setChainNameHeader(c, chainId);
    c.header('Cache-Control', 'public, max-age=10');

    return c.json(
      safeJsonResponse({
        chainId,
        chainName: getChainName(chainId),
        contractAddress: address,
        ...data,
        timestamp: new Date().toISOString(),
      }),
    );
  } catch (error) {
    logger.error({ err: error, chainId, address }, 'Contract events API error');
    // Error envelope, never a success shape: a 500 body that looks like an
    // empty result page invites clients to render backend failures as
    // "no events found".
    return respondError(c, 500, 'internal_error', 'Failed to query contract events');
  }
});

// GET /chains/:chainId/contracts/:address/events/export — CSV of the filtered set
// CSV export re-runs the filtered query and serializes up to 100k rows, so
// it carries the tightest limit in the API: 5/min with a burst of 2.
const exportRateLimiter = createRateLimiter({
  name: 'events-export',
  requestsPerMinute: 5,
  burst: 2,
});
app.get('/chains/:chainId/contracts/:address/events/export', exportRateLimiter, async c => {
  const result = validateChainAndAddress(c.req.param('chainId'), c.req.param('address'));
  if ('error' in result) return c.json(result.error, result.status);

  const { chainId, address } = result;

  const parsedFilters = parseEventFilters(new URL(c.req.url).searchParams);
  if ('error' in parsedFilters) return c.json(parsedFilters.error, parsedFilters.status);

  try {
    // Refuse instead of truncating: a silently capped CSV would look complete.
    const count = await getFilteredEventCount(chainId, address, parsedFilters);
    if (count > EXPORT_MAX_ROWS) {
      return respondError(
        c,
        400,
        'too_many_rows',
        'Export limited to 100,000 rows; narrow your filters',
      );
    }

    const rows = await fetchFilteredEventsForExport(chainId, address, parsedFilters);
    const csv = buildEventsCsv(rows);

    const headers = csvAttachmentHeaders('events', chainId, address);
    for (const [name, value] of Object.entries(headers)) {
      c.header(name, value);
    }
    return c.body(csv);
  } catch (error) {
    logger.error({ err: error, chainId, address }, 'Event export API error');
    return respondError(
      c,
      500,
      'internal_error',
      'Failed to export events',
    );
  }
});

// GET /chains/:chainId/contracts/:address/events/ranges — get all ranges
app.get('/chains/:chainId/contracts/:address/events/ranges', async c => {
  const result = validateChainAndAddress(c.req.param('chainId'), c.req.param('address'));
  if ('error' in result) return c.json(result.error, result.status);

  const { chainId, address } = result;

  try {
    const ranges = await getIndexingRanges(chainId, address);

    setChainNameHeader(c, chainId);
    c.header('Cache-Control', 'public, max-age=10');

    return c.json(
      safeJsonResponse({
        chainId,
        chainName: getChainName(chainId),
        contractAddress: address,
        ranges,
        timestamp: new Date().toISOString(),
      }),
    );
  } catch (error) {
    logger.error({ err: error, chainId, address }, 'Get indexing ranges API error');
    return respondError(
      c,
      500,
      'internal_error',
      'Failed to fetch indexing ranges',
    );
  }
});

// The seven mutating range routes (create/quick/PATCH/DELETE/start/pause/
// resume) share one 6/min burst-3 bucket: like the address-scan writes
// they are admin-opt-in gated AND kick off long-lived RPC walks (range
// creation resolves bounds; start/resume launch indexing jobs). Burst 3
// (not the scan panel's 2) because the range manager's realistic rapid
// sequence is create → start → pause/delete back-to-back — that must not
// 429; a GET poll (the UI polls every 3s) never touches this bucket.
const eventRangeWriteLimiter = createRateLimiter({
  name: 'event-range-write',
  requestsPerMinute: 6,
  burst: 3,
});

// POST /chains/:chainId/contracts/:address/events/ranges — add new range
app.post(
  '/chains/:chainId/contracts/:address/events/ranges',
  requireAdminTokenIfConfigured,
  eventRangeWriteLimiter,
  async c => {
    const result = validateChainAndAddress(c.req.param('chainId'), c.req.param('address'));
    if ('error' in result) return c.json(result.error, result.status);

    const { chainId, address } = result;

    // Malformed JSON must answer the repo-wide 400 invalid_json envelope,
    // not this handler's generic 500 internal_error arm.
    const body = await readJsonBody<RangeWriteBody>(c);

    try {
      const { fromBlock, toBlock, direction, priority } = body;

      if (!isValidBlockBound(fromBlock) || !isValidBlockBound(toBlock)) {
        return respondError(
          c,
          400,
          'invalid_bounds',
          'fromBlock and toBlock are required and must be numbers or valid block tags (latest, finalized, safe, earliest)',
        );
      }

      const response = await addIndexingRange(chainId, address, {
        fromBlock,
        toBlock,
        direction,
        priority,
      });

      if (!response.success) {
        // A retryable backend failure (the service tags it with errorCode,
        // e.g. a failed creation-block lookup) is never a 400 "overlap":
        // the validation never ran.
        if (response.errorCode !== undefined) {
          return respondError(c, 503, response.errorCode, response.error);
        }
        return respondError(c, 400, 'range_overlap', response.error, {
          overlaps: response.overlaps,
        });
      }

      setChainNameHeader(c, chainId);

      return c.json(
        safeJsonResponse({
          chainId,
          chainName: getChainName(chainId),
          contractAddress: address,
          rangeId: response.rangeId,
          overlaps: response.overlaps,
          // Present when the service clamped a numeric toBlock to the chain
          // head — the UI turns it into an inline notice.
          truncatedToBlock: response.truncatedToBlock,
          timestamp: new Date().toISOString(),
        }),
        201,
      );
    } catch (error) {
      logger.error({ err: error, chainId, address }, 'Add indexing range API error');
      return respondError(
        c,
        500,
        'internal_error',
        'Failed to add indexing range',
      );
    }
  },
);

// POST /chains/:chainId/contracts/:address/events/ranges/quick — quick creation modes
app.post(
  '/chains/:chainId/contracts/:address/events/ranges/quick',
  requireAdminTokenIfConfigured,
  eventRangeWriteLimiter,
  async c => {
    const result = validateChainAndAddress(c.req.param('chainId'), c.req.param('address'));
    if ('error' in result) return c.json(result.error, result.status);

    const { chainId, address } = result;

    // Malformed JSON must answer the repo-wide 400 invalid_json envelope,
    // not this handler's generic 500 internal_error arm.
    const body = await readJsonBody<QuickRangeBody>(c);

    try {
      const { mode, blockCount, direction, priority, abi, confirmFullHistory } = body;

      const validModes = ['all', 'recent', 'first', 'continue', 'catchup'];
      if (!mode || typeof mode !== 'string' || !validModes.includes(mode)) {
        return respondError(
          c,
          400,
          'invalid_mode',
          'mode is required and must be one of: all, recent, first, continue, catchup',
        );
      }

      const needsBlockCount = ['recent', 'first', 'continue'].includes(mode);
      if (needsBlockCount && (typeof blockCount !== 'number' || blockCount <= 0)) {
        return respondError(
          c,
          400,
          'invalid_block_count',
          'blockCount is required and must be a positive number for mode: recent, first, continue',
        );
      }
      // Guard-proven number for the modes that consume it below (TS cannot
      // correlate the mode array membership with the switch narrowing).
      const resolvedBlockCount = blockCount!;

      let response:
        | {
          success: boolean;
          rangeId?: number;
          fromBlock?: number;
          toBlock?: number;
          truncatedToBlock?: number;
          reason?: 'full-history-unconfirmed';
          spanBlocks?: number;
          head?: number;
          error?: string;
          errorCode?: string;
        }
        | undefined;
      switch (mode) {
        case 'all':
          response = await createRangeAll(chainId, address, {
            direction,
            priority,
            // Strict true: only an explicit confirmation unlocks full history.
            confirmFullHistory: confirmFullHistory === true,
          });
          break;
        case 'recent':
          response = await createRangeRecent(chainId, address, resolvedBlockCount, { direction, priority });
          break;
        case 'first':
          response = await createRangeFirst(chainId, address, resolvedBlockCount, { direction, priority });
          break;
        case 'continue':
          response = await createRangeContinue(chainId, address, resolvedBlockCount, {
            direction,
            priority,
          });
          break;
        case 'catchup':
          response = await createRangeCatchup(chainId, address, { direction, priority });
          break;
      }

      if (!response?.success) {
        // A retryable backend failure (the service tags it with errorCode,
        // e.g. a failed creation-block lookup) is never a 400 about the
        // request: the validation never ran.
        if (response?.errorCode !== undefined) {
          return respondError(c, 503, response.errorCode, response.error);
        }
        // Catchup without history has its own contract error body.
        if (response?.error === 'No previous range found. Cannot catch up.') {
          return respondError(c, 400, 'no_previous_range', response.error);
        }
        // The full-history gate is a confirmation prompt, not a failure:
        // mirror the span facts into `details` — the frontend HTTP layer
        // (toApiError) only surfaces message/code/details, so that is the
        // channel the UI reads the reason from.
        if (response?.reason === 'full-history-unconfirmed') {
          return c.json(
            createApiError(
              400,
              'full_history_confirmation_required',
              response.error ?? 'Full history confirmation required',
              {
                reason: response.reason,
                spanBlocks: response.spanBlocks,
                fromBlock: response.fromBlock,
                head: response.head,
              },
            ),
            400,
          );
        }
        return respondError(
          c,
          400,
          'range_create_failed',
          response?.error ?? `Failed to create range with mode: ${mode}`,
        );
      }

      setChainNameHeader(c, chainId);

      // Auto-start the created range right away — same semantics the /start
      // route applies (body ABI → contract-source ABI, background job). A
      // start failure keeps the range pending and is reported, not thrown.
      const autoStart =
        typeof response.rangeId === 'number'
          ? await autoStartQuickRange(chainId, address, response.rangeId, abi)
          : { started: false as const };

      return c.json(
        safeJsonResponse({
          chainId,
          chainName: getChainName(chainId),
          contractAddress: address,
          rangeId: response.rangeId,
          fromBlock: response.fromBlock,
          toBlock: response.toBlock,
          truncatedToBlock: response.truncatedToBlock,
          mode,
          started: autoStart.started,
          startError: autoStart.startError,
          timestamp: new Date().toISOString(),
        }),
        201,
      );
    } catch (error) {
      logger.error({ err: error, chainId, address }, 'Quick create indexing range API error');
      return respondError(
        c,
        500,
        'internal_error',
        'Failed to create indexing range',
      );
    }
  },
);

// PATCH /chains/:chainId/contracts/:address/events/ranges/:rangeId — update range
app.patch(
  '/chains/:chainId/contracts/:address/events/ranges/:rangeId',
  requireAdminTokenIfConfigured,
  eventRangeWriteLimiter,
  async c => {
    const params = resolveRangeParams(c.req.param('chainId'), c.req.param('address'), c.req.param('rangeId'));
    if ('error' in params) return c.json(params.error, params.status);

    const { chainId, address, rangeId } = params;

    // Malformed JSON must answer the repo-wide 400 invalid_json envelope,
    // not this handler's generic 500 internal_error arm.
    const body = await readJsonBody<RangeWriteBody>(c);

    try {
      const { fromBlock, toBlock, direction, priority } = body;

      if (
        (fromBlock !== undefined && !isValidBlockBound(fromBlock)) ||
        (toBlock !== undefined && !isValidBlockBound(toBlock))
      ) {
        return respondError(
          c,
          400,
          'invalid_bounds',
          'fromBlock and toBlock must be numbers or valid block tags (latest, finalized, safe, earliest)',
        );
      }

      const response = await updateIndexingRange(chainId, address, rangeId, {
        fromBlock,
        toBlock,
        direction,
        priority,
      });

      if (!response.success) {
        // A retryable backend failure (the service tags it with errorCode,
        // e.g. a failed creation-block lookup) is never a 400 "overlap":
        // the validation never ran.
        if (response.errorCode !== undefined) {
          return respondError(c, 503, response.errorCode, response.error);
        }
        return respondError(c, 400, 'range_overlap', response.error, {
          overlaps: response.overlaps,
        });
      }

      setChainNameHeader(c, chainId);

      return c.json(
        safeJsonResponse({
          chainId,
          chainName: getChainName(chainId),
          contractAddress: address,
          rangeId,
          overlaps: response.overlaps,
          timestamp: new Date().toISOString(),
        }),
      );
    } catch (error) {
      logger.error({ err: error, chainId, address, rangeId }, 'Update indexing range API error');
      return respondError(
        c,
        500,
        'internal_error',
        'Failed to update indexing range',
      );
    }
  },
);

// DELETE /chains/:chainId/contracts/:address/events/ranges/:rangeId — delete range
app.delete(
  '/chains/:chainId/contracts/:address/events/ranges/:rangeId',
  requireAdminTokenIfConfigured,
  eventRangeWriteLimiter,
  async c => {
    const params = resolveRangeParams(c.req.param('chainId'), c.req.param('address'), c.req.param('rangeId'));
    if ('error' in params) return c.json(params.error, params.status);

    const { chainId, address, rangeId } = params;

    try {
      const response = await deleteIndexingRange(chainId, address, rangeId);

      if (!response.success) {
        // A missing range is the same 404 resource state the pause/start/
        // resume routes return; other failures (e.g. deleting while
        // indexing) are state conflicts and stay 400.
        if (response.error === 'Range not found') {
          return respondError(c, 404, 'range_not_found', 'Range not found');
        }
        return respondError(c, 400, 'invalid_state', response.error);
      }

      setChainNameHeader(c, chainId);

      return c.json(
        safeJsonResponse({
          chainId,
          chainName: getChainName(chainId),
          contractAddress: address,
          rangeId,
          deleted: true,
          timestamp: new Date().toISOString(),
        }),
      );
    } catch (error) {
      logger.error({ err: error, chainId, address, rangeId }, 'Delete indexing range API error');
      return respondError(
        c,
        500,
        'internal_error',
        'Failed to delete indexing range',
      );
    }
  },
);

// The start and resume routes are the same request from prologue to tail:
// both validate the params, read the optional body ABI (swallowing a
// missing/invalid body), resolve it against the cached contract source,
// reject while a job is already active or the range is missing, kick the
// (potentially hours-long) indexing loop in the background and answer the
// same 202. Only the middle status gate differs — start refuses a
// completed range, resume requires paused|error — so the per-kind facts
// live in one table and everything else is shared.
const START_RESUME_KINDS = {
  start: {
    statusRejected: (status: string) => status === 'completed',
    statusMessage: 'Range is already completed',
    kick: startIndexingRange,
    logLabel: 'Start indexing range API error',
    failureMessage: 'Failed to start indexing range',
  },
  resume: {
    statusRejected: (status: string) => status !== 'paused' && status !== 'error',
    statusMessage: 'Can only resume paused or errored ranges',
    kick: resumeIndexingRange,
    logLabel: 'Resume indexing range API error',
    failureMessage: 'Failed to resume indexing range',
  },
} as const;

const startOrResumeIndexing = async (c: Context, kind: keyof typeof START_RESUME_KINDS) => {
  const shape = START_RESUME_KINDS[kind];

  // Generic Context widens param() to `string | undefined`; both routes
  // carry all three params in their patterns, so the fallback only maps
  // the impossible case onto the same 400 the validators already emit.
  const params = resolveRangeParams(
    c.req.param('chainId') ?? '',
    c.req.param('address') ?? '',
    c.req.param('rangeId') ?? '',
  );
  if ('error' in params) return c.json(params.error, params.status);

  const { chainId, address, rangeId } = params;

  try {
    const body = (await readOptionalJsonBody(c)) as { abi?: unknown } | undefined;
    const bodyAbi = body?.abi;

    const resolved = await resolveIndexingAbi(bodyAbi, chainId, address);
    if (!resolved.ok) {
      // The lookup itself failed (DuckDB / Sourcify / corrupt cached ABI):
      // a retryable 503, never the 400 "verify the contract" guidance —
      // that would tell the user to fix a contract that may already be
      // verified (invariant 9).
      logger.error(
        { err: resolved.cause, chainId, address, rangeId },
        'Indexing ABI lookup failed',
      );
      return c.json(
        createApiError(
          503,
          'abi_lookup_failed',
          'Could not look up the contract ABI. Retry shortly, or send an abi in the request body.',
        ),
        503,
      );
    }
    const abi = resolved.abi;

    if (abi.length === 0) {
      return respondError(
        c,
        400,
        'abi_unavailable',
        'Contract ABI is required for indexing. Verify the contract on a block explorer first.',
      );
    }

    // Fail fast on invalid states so clients still get actionable 400s
    // before the (potentially hours-long) indexing work is kicked off.
    if (getActiveRangeJob(chainId, address, rangeId)) {
      return respondError(c, 400, 'invalid_state', 'Range is already being indexed');
    }

    const ranges = await getIndexingRanges(chainId, address);
    const range = ranges.find(r => r.rangeId === rangeId);

    if (!range) {
      // Mirrors the pause route: a missing range is a 404 resource state,
      // while state conflicts (already indexing/completed/not paused)
      // stay 400.
      return respondError(c, 404, 'range_not_found', 'Range not found');
    }

    if (shape.statusRejected(range.status)) {
      return respondError(c, 400, 'invalid_state', shape.statusMessage);
    }

    // Indexing (or resuming) a range can run for hours: acknowledge
    // immediately and let the loop continue in the background. Progress
    // is observable via the ranges and indexing-status endpoints.
    void shape.kick(chainId, address, rangeId, abi as Abi).catch(err =>
      logger.error({ err }, 'Background indexing failed'),
    );

    setChainNameHeader(c, chainId);

    return c.json(
      {
        chainId,
        contractAddress: address,
        rangeId,
        started: true,
        status: 'indexing',
        message: 'Indexing started in background; poll ranges or indexing-status for progress',
      },
      202,
    );
  } catch (error) {
    logger.error({ err: error, chainId, address, rangeId }, shape.logLabel);
    return respondError(c, 500, 'internal_error', shape.failureMessage);
  }
};

// POST /chains/:chainId/contracts/:address/events/ranges/:rangeId/start — start indexing
app.post(
  '/chains/:chainId/contracts/:address/events/ranges/:rangeId/start',
  requireAdminTokenIfConfigured,
  eventRangeWriteLimiter,
  async c => startOrResumeIndexing(c, 'start'),
);

// POST /chains/:chainId/contracts/:address/events/ranges/:rangeId/pause — pause indexing
app.post(
  '/chains/:chainId/contracts/:address/events/ranges/:rangeId/pause',
  requireAdminTokenIfConfigured,
  eventRangeWriteLimiter,
  async c => {
    const params = resolveRangeParams(c.req.param('chainId'), c.req.param('address'), c.req.param('rangeId'));
    if ('error' in params) return c.json(params.error, params.status);

    const { chainId, address, rangeId } = params;

    try {
      const isActive = getActiveRangeJob(chainId, address, rangeId);

      if (!isActive) {
        const ranges = await getIndexingRanges(chainId, address);
        const range = ranges.find(r => r.rangeId === rangeId);

        if (!range) {
          return respondError(c, 404, 'range_not_found', 'Range not found');
        }

        if (range.currentBlock !== null && range.toBlock !== null) {
          const currentBlock = range.currentBlock;
          const toBlock = range.toBlock;
          const fromBlock = range.fromBlock;
          const isComplete =
            range.direction === 'forward' ? currentBlock >= toBlock : currentBlock <= fromBlock;

          if (isComplete) {
            // Consume the CAS result instead of ignoring it: the service
            // refuses status flips on rows still in live 'indexing' (the
            // indexing loop's compare-and-set writes own that row's final
            // status, possibly from a peer process sharing the database).
            // Answering the canned 'completed' body anyway would overstate
            // the outcome while the row actually stays 'indexing', so the
            // refusal surfaces as 400 invalid_state — the state-invalid
            // convention this file uses per AGENTS.md (no 409s anywhere) —
            // and a row deleted in the race surfaces as the same 404 the
            // other range routes return.
            const flip = await updateRangeStatus(chainId, address, rangeId, 'completed');
            if (!flip.success) {
              if (flip.error === 'Range not found') {
                return respondError(c, 404, 'range_not_found', 'Range not found');
              }
              return respondError(
                c,
                400,
                'invalid_state',
                flip.error ?? 'Range status could not be updated',
              );
            }
            return c.json(
              safeJsonResponse({
                chainId,
                chainName: getChainName(chainId),
                contractAddress: address,
                rangeId,
                status: 'completed',
                message: 'Range was already complete, status updated',
                timestamp: new Date().toISOString(),
              }),
            );
          }
        }

        return respondError(c, 400, 'no_active_job', 'Range is not currently being indexed');
      }

      pauseIndexingRange(chainId, address, rangeId);

      setChainNameHeader(c, chainId);

      return c.json(
        safeJsonResponse({
          chainId,
          chainName: getChainName(chainId),
          contractAddress: address,
          rangeId,
          status: 'paused',
          timestamp: new Date().toISOString(),
        }),
      );
    } catch (error) {
      logger.error({ err: error, chainId, address, rangeId }, 'Pause indexing range API error');
      return respondError(
        c,
        500,
        'internal_error',
        'Failed to pause indexing range',
      );
    }
  },
);

// POST /chains/:chainId/contracts/:address/events/ranges/:rangeId/resume — resume indexing
app.post(
  '/chains/:chainId/contracts/:address/events/ranges/:rangeId/resume',
  requireAdminTokenIfConfigured,
  eventRangeWriteLimiter,
  async c => startOrResumeIndexing(c, 'resume'),
);

export default app;
