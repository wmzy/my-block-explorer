// OpenAPI path items — event indexing endpoints.
// Hand-maintained like the rest of the document (see src/routes/openapi.ts);
// assembled there in document order.
import type { PathItemObject } from '../builder';
import { AUTH_OPEN, AUTH_OPT_IN, addressParam, arr, bool, chainIdParam, chainProps, error, fields, generatedPaginationParams, int, jsonBody, ok, q, str, tsProp } from '../builder';

export const eventsPaths: Record<string, PathItemObject> = {
  '/chains/{chainId}/contracts/{address}/events': {
    get: {
      tags: ['Events'],
      summary: 'Query indexed contract events',
      description:
          `Page over the indexed events with decoded-argument filtering pushed ` +
          `into DuckDB (argFilters/topicN). pageSize clamped to 1,000. Failures are a ` +
          `loud 500, never a success-shaped empty page. ${AUTH_OPEN}`,
      operationId: 'listContractEvents',
      parameters: [
        chainIdParam(),
        addressParam(),
        ...generatedPaginationParams(50, 1000),
        q('eventName', 'Exact event name filter.'),
        q('fromBlock', 'Inclusive lower block bound.', int()),
        q('toBlock', 'Inclusive upper block bound.', int()),
        q(
          'argFilters',
          'JSON object of decoded-argument equality filters, e.g. {"from":"0x…"} (400 on non-object JSON).',
        ),
        q('topic0', 'Raw topic hash filter (lowercased).', str('32-byte hex')),
        q('topic1', 'Raw topic filter.', str('32-byte hex')),
        q('topic2', 'Raw topic filter.', str('32-byte hex')),
        q('topic3', 'Raw topic filter.', str('32-byte hex')),
      ],
      responses: {
        200: ok(
          fields({
            ...chainProps,
            contractAddress: str(),
            events: arr(
              fields({
                eventName: str(),
                blockNumber: int(),
                transactionHash: str(),
                logIndex: int(),
                args: fields({}, 'Decoded event arguments'),
                isFinalized: bool(),
              }),
            ),
            total: int(),
            page: int(),
            pageSize: int(),
            timestamp: tsProp,
          }),
        ),
        500: error('500', 'internal_error — never a zeroed success page.'),
      },
    },
  },
  '/chains/{chainId}/contracts/{address}/events/statistics': {
    get: {
      tags: ['Events'],
      summary: 'Event indexing statistics',
      description: `Includes the overlap-safe "Indexing coverage" union of walked blocks. ${AUTH_OPEN}`,
      operationId: 'getContractEventStatistics',
      parameters: [chainIdParam(), addressParam()],
      responses: {
        200: ok(
          fields({
            ...chainProps,
            contractAddress: str(),
            totalEvents: int(),
            uniqueEvents: int(),
            blocksWithEvents: int(),
            coverage: fields({
              blocksCovered: int(),
              totalBlocks: int(),
              percentage: int(),
            }),
            timestamp: tsProp,
          }),
        ),
      },
    },
  },
  '/chains/{chainId}/contracts/{address}/events/indexing-status': {
    get: {
      tags: ['Events'],
      summary: 'Current indexing job status',
      description:
          `Status of the serial per-range job. Failures → 503 indexing_status_unavailable, ` +
          `never a zeroed status object. ${AUTH_OPEN}`,
      operationId: 'getContractEventIndexingStatus',
      parameters: [chainIdParam(), addressParam()],
      responses: {
        200: ok(
          fields({
            ...chainProps,
            contractAddress: str(),
            isIndexing: bool(),
            currentRangeId: int(),
            totalRanges: int(),
            timestamp: tsProp,
          }),
        ),
        503: error('503', 'indexing_status_unavailable.'),
      },
    },
  },
  '/chains/{chainId}/contracts/{address}/events/export': {
    get: {
      tags: ['Events'],
      summary: 'CSV export of the filtered event set',
      description:
          `Streams the filtered set as CSV (is_finalized column included). Hard cap ` +
          `100,000 rows → 400 (refuses instead of truncating). Rate limit 5/min · burst 2. ${
            AUTH_OPEN
          }`,
      operationId: 'exportContractEvents',
      parameters: [
        chainIdParam(),
        addressParam(),
        q('eventName', 'Exact event name filter.'),
        q('fromBlock', 'Inclusive lower block bound.', int()),
        q('toBlock', 'Inclusive upper block bound.', int()),
        q('argFilters', 'JSON object of decoded-argument equality filters.'),
        q('topic0', 'Raw topic hash filter.', str('32-byte hex')),
      ],
      responses: {
        200: {
          description: 'CSV attachment (text/csv).',
          content: { 'text/csv': { schema: fields({}, 'CSV rows incl. is_finalized') } },
        },
        400: error('400', 'too_many_rows (100,000-row cap) or invalid filters.'),
      },
    },
  },
  '/chains/{chainId}/contracts/{address}/events/ranges': {
    get: {
      tags: ['Events'],
      summary: 'List indexing ranges',
      description: `All ranges for the contract (the UI polls every 3s while indexing). ${AUTH_OPEN}`,
      operationId: 'listEventIndexingRanges',
      parameters: [chainIdParam(), addressParam()],
      responses: {
        200: ok(
          fields({
            ...chainProps,
            contractAddress: str(),
            ranges: arr(
              fields({
                id: int(),
                fromBlock: int('Concrete number — tags were resolved at creation'),
                toBlock: int(),
                status: str('pending | indexing | paused | completed | error'),
                eventsIndexed: int(),
                createdAt: str(),
                updatedAt: str(),
              }),
            ),
            timestamp: tsProp,
          }),
        ),
      },
    },
    post: {
      tags: ['Events'],
      summary: 'Add an indexing range',
      description:
          `Bounds accept a block number or a tag (latest/finalized/safe/earliest) — ` +
          `tags resolve to concrete numbers once, at creation. ${AUTH_OPT_IN}`,
      operationId: 'createEventIndexingRange',
      parameters: [chainIdParam(), addressParam()],
      requestBody: jsonBody(
        fields({
          fromBlock: str('Required — number or block tag'),
          toBlock: str('Required — number or block tag'),
          direction: str('Optional walk direction'),
          priority: int('Optional queue priority'),
        }),
      ),
      responses: {
        201: ok(
          fields({
            ...chainProps,
            contractAddress: str(),
            rangeId: int(),
            overlaps: arr(fields({})),
            truncatedToBlock: int('Present when a numeric toBlock was clamped to the chain head'),
            timestamp: tsProp,
          }),
        ),
        400: error(
          '400',
          'invalid_mode / invalid_block_count / range_overlap / no_previous_range / range_create_failed.',
        ),
        503: error(
          '503',
          'creation_lookup_failed — the creation-block lookup failed (retryable; the validation never ran).',
        ),
      },
    },
  },
  '/chains/{chainId}/contracts/{address}/events/ranges/quick': {
    post: {
      tags: ['Events'],
      summary: 'Quick-create a range by mode',
      description:
          `Modes: all | recent | first | continue | catchup (recent/first/continue also ` +
          `need blockCount). Quick-created ranges auto-start server-side (response ` +
          `carries started/startError). ${AUTH_OPT_IN}`,
      operationId: 'quickCreateEventIndexingRange',
      parameters: [chainIdParam(), addressParam()],
      requestBody: jsonBody(
        fields({
          mode: str('Required — all | recent | first | continue | catchup'),
          blockCount: int('Required for recent/first/continue'),
          direction: str(),
          priority: int(),
          abi: arr(fields({}), 'Optional ABI used for decoding'),
          confirmFullHistory: bool('Explicit confirmation unlocking mode=all over a huge span'),
        }),
      ),
      responses: {
        201: ok(
          fields({
            ...chainProps,
            contractAddress: str(),
            rangeId: int(),
            fromBlock: int(),
            toBlock: int(),
            started: bool(),
            startError: str(),
            timestamp: tsProp,
          }),
        ),
        400: error(
          '400',
          'Invalid mode/blockCount, no previous range for catchup, or full-history confirmation required.',
        ),
        503: error(
          '503',
          'creation_lookup_failed — the creation-block lookup failed (retryable; the validation never ran).',
        ),
      },
    },
  },
  '/chains/{chainId}/contracts/{address}/events/ranges/{rangeId}': {
    patch: {
      tags: ['Events'],
      summary: 'Update an indexing range',
      description: AUTH_OPT_IN,
      operationId: 'updateEventIndexingRange',
      parameters: [
        chainIdParam(),
        addressParam(),
        {
          name: 'rangeId',
          in: 'path',
          required: true,
          description: 'Numeric range id.',
          schema: int(),
        },
      ],
      requestBody: jsonBody(
        fields({
          fromBlock: str('Number or block tag (optional here)'),
          toBlock: str('Number or block tag (optional here)'),
          direction: str(),
          priority: int(),
        }),
      ),
      responses: {
        200: ok(
          fields({
            ...chainProps,
            contractAddress: str(),
            rangeId: int(),
            overlaps: arr(fields({})),
            timestamp: tsProp,
          }),
        ),
        400: error('400', 'invalid_range_id / invalid_bounds / range_overlap.'),
        503: error(
          '503',
          'creation_lookup_failed — the creation-block lookup failed (retryable; the validation never ran).',
        ),
      },
    },
    delete: {
      tags: ['Events'],
      summary: 'Delete an indexing range',
      description: `400 while the range is indexing; 404 for unknown rangeId. ${AUTH_OPT_IN}`,
      operationId: 'deleteEventIndexingRange',
      parameters: [
        chainIdParam(),
        addressParam(),
        {
          name: 'rangeId',
          in: 'path',
          required: true,
          description: 'Numeric range id.',
          schema: int(),
        },
      ],
      responses: {
        200: ok(
          fields({ ...chainProps, contractAddress: str(), rangeId: int(), timestamp: tsProp }),
        ),
        400: error('400', 'invalid_state — the range is currently indexing.'),
        404: error('404', 'range_not_found.'),
      },
    },
  },
  '/chains/{chainId}/contracts/{address}/events/ranges/{rangeId}/start': {
    post: {
      tags: ['Events'],
      summary: 'Start indexing a range',
      description: `Returns 202 immediately; progress via GET .../events polling. ${AUTH_OPT_IN}`,
      operationId: 'startIndexingRange',
      parameters: [
        chainIdParam(),
        addressParam(),
        {
          name: 'rangeId',
          in: 'path',
          required: true,
          description: 'Numeric range id.',
          schema: int(),
        },
      ],
      responses: {
        202: ok(
          fields({
            ...chainProps,
            contractAddress: str(),
            rangeId: int(),
            message: str(),
            timestamp: tsProp,
          }),
        ),
        400: error(
          '400',
          'abi_unavailable (no ABI for the contract) / invalid_state (already indexing or completed).',
        ),
        404: error('404', 'range_not_found.'),
        503: error(
          '503',
          'abi_lookup_failed — the ABI lookup itself failed (retryable; the body works without a lookup).',
        ),
      },
    },
  },
  '/chains/{chainId}/contracts/{address}/events/ranges/{rangeId}/pause': {
    post: {
      tags: ['Events'],
      summary: 'Pause indexing a range',
      description: AUTH_OPT_IN,
      operationId: 'pauseIndexingRange',
      parameters: [
        chainIdParam(),
        addressParam(),
        {
          name: 'rangeId',
          in: 'path',
          required: true,
          description: 'Numeric range id.',
          schema: int(),
        },
      ],
      responses: {
        200: ok(
          fields({ ...chainProps, contractAddress: str(), rangeId: int(), timestamp: tsProp }),
        ),
        400: error('400', 'no_active_job.'),
        404: error('404', 'range_not_found.'),
      },
    },
  },
  '/chains/{chainId}/contracts/{address}/events/ranges/{rangeId}/resume': {
    post: {
      tags: ['Events'],
      summary: 'Resume indexing a paused range',
      description: `Returns 202 immediately. ${AUTH_OPT_IN}`,
      operationId: 'resumeIndexingRange',
      parameters: [
        chainIdParam(),
        addressParam(),
        {
          name: 'rangeId',
          in: 'path',
          required: true,
          description: 'Numeric range id.',
          schema: int(),
        },
      ],
      responses: {
        202: ok(
          fields({
            ...chainProps,
            contractAddress: str(),
            rangeId: int(),
            message: str(),
            timestamp: tsProp,
          }),
        ),
        400: error('400', 'abi_unavailable (no ABI for the contract) / invalid_state (not paused).'),
        404: error('404', 'range_not_found.'),
        503: error(
          '503',
          'abi_lookup_failed — the ABI lookup itself failed (retryable; the body works without a lookup).',
        ),
      },
    },
  },

};
