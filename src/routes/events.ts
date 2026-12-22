import { Hono } from 'hono';
import type { Context } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { Abi } from 'viem';
import { createLogger } from '../server/logger';
import { createRateLimiter } from '../middleware/rate-limit';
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
import { chainEnvelope } from '../server/serialization';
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

const isValidBlockBound = (value: unknown): value is BlockTagInput =>
  typeof value === 'number' || (typeof value === 'string' && VALID_BLOCK_TAGS.includes(value));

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
    if (parsed.error === 'invalid_chain_id' || parsed.error === 'unsupported_chain') {
      throw new HTTPException(400, { message: parsed.message });
    }
    return {
      error: createApiError(400, 'invalid_address', parsed.message),
      status: 400 as const,
    };
  }

  return parsed;
};

type ApiErrorBody = ReturnType<typeof createApiError>;

const readRangeIdParam = (
  raw: string,
): { rangeId: number } | { error: ApiErrorBody; status: 400 } => {
  const rangeId = parseStrictInteger(raw);
  return rangeId === null
    ? { error: createApiError(400, 'invalid_range_id', 'rangeId must be a number'), status: 400 }
    : { rangeId };
};

// The shared failure answer of the add/update range writes: a lookup failure is a
// retryable 503, anything else the 400 overlap refusal carrying the overlapping ranges.
const respondRangeWriteFailure = (
  c: Context,
  response: { error?: string; errorCode?: string; overlaps?: unknown[] },
) => {
  if (response.errorCode !== undefined) {
    return respondError(c, 503, response.errorCode, response.error ?? '');
  }
  return respondError(c, 400, 'range_overlap', response.error ?? '', {
    overlaps: response.overlaps,
  });
};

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
  const parseBlock = (
    key: string,
    errorCode: string,
  ): number | undefined | { error: ApiErrorBody; status: 400 } => {
    const raw = searchParams.get(key);
    if (raw === null || raw === '') return undefined;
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

const autoStartQuickRange = async (
  chainId: number,
  address: `0x${string}`,
  rangeId: number,
  bodyAbi: unknown,
): Promise<{ started: boolean; startError?: string }> => {
  const resolved = await resolveIndexingAbi(bodyAbi, chainId, address);

  if (!resolved.ok) {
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

  void startIndexingRange(chainId, address, rangeId, resolved.abi as Abi).catch(err =>
    logger.error({ err }, 'Background indexing failed'),
  );
  return { started: true };
};

app.get('/chains/:chainId/contracts/:address/events/statistics', async c => {
  const result = validateChainAndAddress(c.req.param('chainId'), c.req.param('address'));
  if ('error' in result) return c.json(result.error, result.status);

  const { chainId, address } = result;

  try {
    const stats = await getEventStatistics(chainId, address);

    setChainNameHeader(c, chainId);
    c.header('Cache-Control', 'public, max-age=30');

    return c.json(
      chainEnvelope(chainId, {
        contractAddress: address,
        ...stats,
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

app.get('/chains/:chainId/contracts/:address/events', async c => {
  const result = validateChainAndAddress(c.req.param('chainId'), c.req.param('address'));
  if ('error' in result) return c.json(result.error, result.status);

  const { chainId, address } = result;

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
      chainEnvelope(chainId, {
        contractAddress: address,
        ...data,
      }),
    );
  } catch (error) {
    logger.error({ err: error, chainId, address }, 'Contract events API error');
    return respondError(c, 500, 'internal_error', 'Failed to query contract events');
  }
});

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

app.get('/chains/:chainId/contracts/:address/events/ranges', async c => {
  const result = validateChainAndAddress(c.req.param('chainId'), c.req.param('address'));
  if ('error' in result) return c.json(result.error, result.status);

  const { chainId, address } = result;

  try {
    const ranges = await getIndexingRanges(chainId, address);

    setChainNameHeader(c, chainId);
    c.header('Cache-Control', 'public, max-age=10');

    return c.json(
      chainEnvelope(chainId, {
        contractAddress: address,
        ranges,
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

const eventRangeWriteLimiter = createRateLimiter({
  name: 'event-range-write',
  requestsPerMinute: 6,
  burst: 3,
});

app.post(
  '/chains/:chainId/contracts/:address/events/ranges',
  requireAdminTokenIfConfigured,
  eventRangeWriteLimiter,
  async c => {
    const result = validateChainAndAddress(c.req.param('chainId'), c.req.param('address'));
    if ('error' in result) return c.json(result.error, result.status);

    const { chainId, address } = result;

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

      if (!response.success) return respondRangeWriteFailure(c, response);

      setChainNameHeader(c, chainId);

      return c.json(
        chainEnvelope(chainId, {
          contractAddress: address,
          rangeId: response.rangeId,
          overlaps: response.overlaps,
          truncatedToBlock: response.truncatedToBlock,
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

app.post(
  '/chains/:chainId/contracts/:address/events/ranges/quick',
  requireAdminTokenIfConfigured,
  eventRangeWriteLimiter,
  async c => {
    const result = validateChainAndAddress(c.req.param('chainId'), c.req.param('address'));
    if ('error' in result) return c.json(result.error, result.status);

    const { chainId, address } = result;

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
        if (response?.errorCode !== undefined) {
          return respondError(c, 503, response.errorCode, response.error);
        }
        if (response?.error === 'No previous range found. Cannot catch up.') {
          return respondError(c, 400, 'no_previous_range', response.error);
        }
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

      const autoStart =
        typeof response.rangeId === 'number'
          ? await autoStartQuickRange(chainId, address, response.rangeId, abi)
          : { started: false as const };

      return c.json(
        chainEnvelope(chainId, {
          contractAddress: address,
          rangeId: response.rangeId,
          fromBlock: response.fromBlock,
          toBlock: response.toBlock,
          truncatedToBlock: response.truncatedToBlock,
          mode,
          started: autoStart.started,
          startError: autoStart.startError,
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

app.patch(
  '/chains/:chainId/contracts/:address/events/ranges/:rangeId',
  requireAdminTokenIfConfigured,
  eventRangeWriteLimiter,
  async c => {
    const params = resolveRangeParams(c.req.param('chainId'), c.req.param('address'), c.req.param('rangeId'));
    if ('error' in params) return c.json(params.error, params.status);

    const { chainId, address, rangeId } = params;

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

      if (!response.success) return respondRangeWriteFailure(c, response);

      setChainNameHeader(c, chainId);

      return c.json(
        chainEnvelope(chainId, {
          contractAddress: address,
          rangeId,
          overlaps: response.overlaps,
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
        if (response.error === 'Range not found') {
          return respondError(c, 404, 'range_not_found', 'Range not found');
        }
        return respondError(c, 400, 'invalid_state', response.error);
      }

      setChainNameHeader(c, chainId);

      return c.json(
        chainEnvelope(chainId, {
          contractAddress: address,
          rangeId,
          deleted: true,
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

    if (getActiveRangeJob(chainId, address, rangeId)) {
      return respondError(c, 400, 'invalid_state', 'Range is already being indexed');
    }

    const ranges = await getIndexingRanges(chainId, address);
    const range = ranges.find(r => r.rangeId === rangeId);

    if (!range) {
      return respondError(c, 404, 'range_not_found', 'Range not found');
    }

    if (shape.statusRejected(range.status)) {
      return respondError(c, 400, 'invalid_state', shape.statusMessage);
    }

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

app.post(
  '/chains/:chainId/contracts/:address/events/ranges/:rangeId/start',
  requireAdminTokenIfConfigured,
  eventRangeWriteLimiter,
  async c => startOrResumeIndexing(c, 'start'),
);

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
              chainEnvelope(chainId, {
                contractAddress: address,
                rangeId,
                status: 'completed',
                message: 'Range was already complete, status updated',
              }),
            );
          }
        }

        return respondError(c, 400, 'no_active_job', 'Range is not currently being indexed');
      }

      pauseIndexingRange(chainId, address, rangeId);

      setChainNameHeader(c, chainId);

      return c.json(
        chainEnvelope(chainId, {
          contractAddress: address,
          rangeId,
          status: 'paused',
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

app.post(
  '/chains/:chainId/contracts/:address/events/ranges/:rangeId/resume',
  requireAdminTokenIfConfigured,
  eventRangeWriteLimiter,
  async c => startOrResumeIndexing(c, 'resume'),
);

export default app;
