/**
 * Failure-shape contract for the two read-only events endpoints:
 * - GET .../events must answer 500 with an error envelope ({error, message}),
 *   never a success-shaped body (empty events page) that clients could
 *   render as "no events found";
 * - GET .../indexing-status must answer 503 with an error envelope instead
 *   of fabricating a zeroed status object ("indexed nothing") the database
 *   never reported.
 * - GET .../events pagination: non-numeric offset/limit must 400 with
 *   invalid_offset/invalid_limit (the unified list contract), never leak NaN
 *   into SQL offsets; numeric input keeps the legacy clamp behavior.
 * - GET .../events argFilters: non-object JSON and non-scalar values
 *   (arrays/objects/null — a typo like {a: [1,2]}) must 400 with
 *   invalid_arg_filters naming the offending key; silently dropping them
 *   would run the query unfiltered and return a wrong answer that looks
 *   right. Scalar filters keep flowing through unchanged.
 * - GET .../events block bounds: junk like fromBlock=abc must 400 with
 *   invalid_from_block/invalid_to_block instead of being treated as absent
 *   (the silent-unfilter class again); numeric and empty/absent stay as-is.
 *
 * The service and middleware modules are mocked, mirroring
 * eventsRoutesCatchupGating.test.ts: these tests pin the route wiring, not
 * service semantics.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { resetRateLimiterState } from '@/middleware/rate-limit';

const mocks = vi.hoisted(() => ({
  gate: vi.fn(),
  addIndexingRange: vi.fn(),
  updateIndexingRange: vi.fn(),
  deleteIndexingRange: vi.fn(),
  startIndexingRange: vi.fn(),
  pauseIndexingRange: vi.fn(),
  resumeIndexingRange: vi.fn(),
  getActiveRangeJob: vi.fn(),
  updateRangeStatus: vi.fn(),
  createRangeAll: vi.fn(),
  createRangeRecent: vi.fn(),
  createRangeFirst: vi.fn(),
  createRangeContinue: vi.fn(),
  createRangeCatchup: vi.fn(),
  getIndexingRanges: vi.fn(),
  getContractEvents: vi.fn(),
  getEventStatistics: vi.fn(),
  getIndexingStatus: vi.fn(),
  getContractSource: vi.fn(),
}));

vi.mock('@/middleware/admin-token', () => ({
  requireAdminTokenIfConfigured: mocks.gate,
}));

vi.mock('@/services/EventIndexingService', () => ({
  addIndexingRange: mocks.addIndexingRange,
  updateIndexingRange: mocks.updateIndexingRange,
  deleteIndexingRange: mocks.deleteIndexingRange,
  startIndexingRange: mocks.startIndexingRange,
  pauseIndexingRange: mocks.pauseIndexingRange,
  resumeIndexingRange: mocks.resumeIndexingRange,
  getActiveRangeJob: mocks.getActiveRangeJob,
  updateRangeStatus: mocks.updateRangeStatus,
  createRangeAll: mocks.createRangeAll,
  createRangeRecent: mocks.createRangeRecent,
  createRangeFirst: mocks.createRangeFirst,
  createRangeContinue: mocks.createRangeContinue,
  createRangeCatchup: mocks.createRangeCatchup,
  getIndexingRanges: mocks.getIndexingRanges,
  getContractEvents: mocks.getContractEvents,
  getEventStatistics: mocks.getEventStatistics,
  getIndexingStatus: mocks.getIndexingStatus,
  // Re-imported by the real EventExportService from the same module.
  buildEventFilterConditions: vi.fn(() => []),
}));

vi.mock('@/services/EventExportService', () => ({
  buildEventsCsv: vi.fn(),
  EXPORT_MAX_ROWS: 100_000,
  fetchFilteredEventsForExport: vi.fn(),
  getFilteredEventCount: vi.fn(),
}));

vi.mock('@/services/ContractSourceService', () => ({
  contractSourceService: {
    getContractSource: mocks.getContractSource,
  },
}));

import app from '@/routes/events';

const CHAIN_ID = 1;
const ADDRESS = '0x1234567890123456789012345678901234567890';
const BASE = `/chains/${CHAIN_ID}/contracts/${ADDRESS}/events`;

const request = (path: string, init?: RequestInit) => app.request(path, init);

beforeEach(() => {
  vi.clearAllMocks();
  // Range-write POSTs share the event-range-write bucket (6/min·burst 3);
  // rapid sequential posts would 429 without the per-test reset.
  resetRateLimiterState();
  // Default gate behavior: allow through (the open/unset branch).
  mocks.gate.mockImplementation(async (_c: unknown, next: () => Promise<void>) => {
    await next();
  });
  mocks.getIndexingRanges.mockResolvedValue([]);
  mocks.getContractEvents.mockResolvedValue({
    events: [],
    total: 0,
    page: 1,
    pageSize: 50,
    totalPages: 0,
  });
  mocks.getEventStatistics.mockResolvedValue({
    totalEvents: 0,
    eventsByType: {},
    uniqueEventTypes: 0,
  });
  mocks.getIndexingStatus.mockResolvedValue({ status: 'idle', ranges: [] });
  mocks.getContractSource.mockResolvedValue(null);
});

// A service failure tagged with an errorCode is a retryable backend failure
// (e.g. the creation-block lookup threw): it must surface as 503 with that
// code, never as a 400 about the request — the validation never ran.
describe('range writes: a service-tagged retryable failure is 503, never a 400', () => {
  const lookupFailed = {
    success: false,
    error:
      'Contract creation block lookup failed — retry shortly, or add a range with an explicit start block',
    errorCode: 'creation_lookup_failed',
  };
  const json = (body: unknown, method: string) => ({
    method,
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  });

  it('POST .../ranges', async () => {
    mocks.addIndexingRange.mockResolvedValue(lookupFailed);

    const res = await request(`${BASE}/ranges`, json({ fromBlock: 1, toBlock: 50 }, 'POST'));

    expect(res.status).toBe(503);
    await expect(res.json()).resolves.toMatchObject({
      error: 'creation_lookup_failed',
      message: lookupFailed.error,
    });
  });

  it('PATCH .../ranges/:rangeId', async () => {
    mocks.updateIndexingRange.mockResolvedValue(lookupFailed);

    const res = await request(`${BASE}/ranges/7`, json({ fromBlock: 1, toBlock: 50 }, 'PATCH'));

    expect(res.status).toBe(503);
    await expect(res.json()).resolves.toMatchObject({ error: 'creation_lookup_failed' });
  });

  it('POST .../ranges/quick', async () => {
    mocks.createRangeAll.mockResolvedValue(lookupFailed);

    const res = await request(`${BASE}/ranges/quick`, json({ mode: 'all' }, 'POST'));

    expect(res.status).toBe(503);
    await expect(res.json()).resolves.toMatchObject({ error: 'creation_lookup_failed' });
  });
});

describe('GET .../events failure shape', () => {
  it('answers 500 with an error envelope, not a success-shaped empty page', async () => {
    mocks.getContractEvents.mockRejectedValue(new Error('duckdb boom'));

    const res = await request(BASE);

    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toMatchObject({
      error: 'internal_error',
      message: 'Failed to query contract events',
    });
  });
});

describe('GET .../events pagination validation', () => {
  it('answers 400 invalid_offset for a non-numeric offset instead of a 500 from NaN SQL offsets', async () => {
    const res = await request(`${BASE}?offset=abc`);

    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toMatchObject({
      error: 'invalid_offset',
      message: 'offset must be a non-negative integer',
    });
    expect(mocks.getContractEvents).not.toHaveBeenCalled();
  });

  it('answers 400 invalid_limit for a non-numeric limit', async () => {
    const res = await request(`${BASE}?limit=abc`);

    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toMatchObject({
      error: 'invalid_limit',
      message: 'limit must be a positive integer',
    });
    expect(mocks.getContractEvents).not.toHaveBeenCalled();
  });

  it('caps a numeric limit at 1000', async () => {
    await request(`${BASE}?offset=0&limit=5000`);

    expect(mocks.getContractEvents).toHaveBeenCalledTimes(1);
    expect(mocks.getContractEvents).toHaveBeenCalledWith(
      CHAIN_ID,
      ADDRESS,
      expect.objectContaining({ offset: 0, limit: 1000 }),
    );
  });

  it('clamps a numeric below-one limit to 1 instead of 400ing (only non-numeric input 400s)', async () => {
    const res = await request(`${BASE}?limit=0`);

    expect(res.status).toBe(200);
    expect(mocks.getContractEvents).toHaveBeenCalledWith(
      CHAIN_ID,
      ADDRESS,
      expect.objectContaining({ offset: 0, limit: 1 }),
    );
  });

  it('treats empty pagination params as absent (defaults 0/50)', async () => {
    const res = await request(`${BASE}?offset=&limit=`);

    expect(res.status).toBe(200);
    expect(mocks.getContractEvents).toHaveBeenCalledWith(
      CHAIN_ID,
      ADDRESS,
      expect.objectContaining({ offset: 0, limit: 50 }),
    );
  });
});

describe('GET .../events argFilters validation', () => {
  it('answers 400 invalid_arg_filters naming the key when a value is an array', async () => {
    const res = await request(`${BASE}?argFilters=${encodeURIComponent('{"owner":"0xabc","ids":[1,2]}')}`);

    expect(res.status).toBe(400);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.error).toBe('invalid_arg_filters');
    expect(body.message).toContain('ids');
    expect(body.message).toContain('string | number | boolean');
    expect(mocks.getContractEvents).not.toHaveBeenCalled();
  });

  it('answers 400 invalid_arg_filters for null and object values too', async () => {
    for (const bad of ['{"weird":null}', '{"weird":{"a":1}}']) {
      const res = await request(`${BASE}?argFilters=${encodeURIComponent(bad)}`);

      expect(res.status).toBe(400);
      const body = (await res.json()) as Record<string, unknown>;
      expect(body.error).toBe('invalid_arg_filters');
      expect(body.message).toContain('weird');
    }
    expect(mocks.getContractEvents).not.toHaveBeenCalled();
  });

  it('keeps answering 400 invalid_arg_filters for unparseable JSON', async () => {
    const res = await request(`${BASE}?argFilters=not-json`);

    expect(res.status).toBe(400);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.error).toBe('invalid_arg_filters');
    expect(body.message).toContain('{argName: string | number | boolean}');
    expect(mocks.getContractEvents).not.toHaveBeenCalled();
  });

  it('forwards valid scalar filters unchanged', async () => {
    const filters = encodeURIComponent('{"owner":"0xabc","value":1000,"active":true}');
    const res = await request(`${BASE}?argFilters=${filters}`);

    expect(res.status).toBe(200);
    expect(mocks.getContractEvents).toHaveBeenCalledWith(
      CHAIN_ID,
      ADDRESS,
      expect.objectContaining({
        argFilters: { owner: '0xabc', value: 1000, active: true },
      }),
    );
  });
});

describe('GET .../events block bound validation', () => {
  it('answers 400 invalid_from_block for junk instead of dropping the bound', async () => {
    const res = await request(`${BASE}?fromBlock=abc`);

    expect(res.status).toBe(400);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.error).toBe('invalid_from_block');
    expect(body.message).toContain('fromBlock');
    expect(mocks.getContractEvents).not.toHaveBeenCalled();
  });

  it('answers 400 invalid_to_block for junk', async () => {
    const res = await request(`${BASE}?toBlock=abc`);

    expect(res.status).toBe(400);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.error).toBe('invalid_to_block');
    expect(mocks.getContractEvents).not.toHaveBeenCalled();
  });

  it('forwards numeric bounds and treats empty values as absent', async () => {
    const res = await request(`${BASE}?fromBlock=18000000&toBlock=18000100`);

    expect(res.status).toBe(200);
    expect(mocks.getContractEvents).toHaveBeenCalledWith(
      CHAIN_ID,
      ADDRESS,
      expect.objectContaining({ fromBlock: 18000000, toBlock: 18000100 }),
    );

    const empty = await request(`${BASE}?fromBlock=&toBlock=`);
    expect(empty.status).toBe(200);
    expect(mocks.getContractEvents).toHaveBeenLastCalledWith(
      CHAIN_ID,
      ADDRESS,
      expect.objectContaining({ fromBlock: undefined, toBlock: undefined }),
    );
  });
});

describe('GET .../events/indexing-status failure shape', () => {
  it('answers 503 with an error envelope and no fabricated counters', async () => {
    mocks.getIndexingStatus.mockRejectedValue(new Error('db locked'));

    const res = await request(`${BASE}/indexing-status`);

    expect(res.status).toBe(503);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.error).toBe('indexing_status_unavailable');
    // The driver's own wording is logged, never echoed to the client.
    expect(body.message).toBe('Failed to load indexing status');
    expect(JSON.stringify(body)).not.toContain('db locked');
    // The zeroed status object of the old 200 response must not resurface.
    for (const field of [
      'status',
      'creationBlock',
      'lastIndexedBlock',
      'latestBlock',
      'lastFinalizedBlock',
      'totalEventsIndexed',
      'eventTypes',
    ]) {
      expect(body).not.toHaveProperty(field);
    }
  });

  it('never renders a non-Error rejection string in the body', async () => {
    mocks.getIndexingStatus.mockRejectedValue('raw string rejection');

    const res = await request(`${BASE}/indexing-status`);

    expect(res.status).toBe(503);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.error).toBe('indexing_status_unavailable');
    expect(body.message).toBe('Failed to load indexing status');
    expect(JSON.stringify(body)).not.toContain('raw string rejection');
  });
});

describe('malformed JSON on the range write routes', () => {
  // The three body-bearing write handlers parse via readJsonBody ABOVE
  // their generic catch (the contracts.ts read/simulate/estimate pattern):
  // malformed JSON must answer the repo-wide 400 invalid_json envelope,
  // never the 500 internal_error arm (which also logged a false alarm).
  const post = (path: string) =>
    request(path, { method: 'POST', body: '{not json', headers: { 'Content-Type': 'application/json' } });

  it('answers 400 invalid_json on POST .../ranges instead of 500 internal_error', async () => {
    const res = await post(`${BASE}/ranges`);

    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toMatchObject({
      error: 'invalid_json',
      message: 'Request body must be valid JSON',
    });
    expect(mocks.addIndexingRange).not.toHaveBeenCalled();
  });

  it('answers 400 invalid_json on POST .../ranges/quick instead of 500 internal_error', async () => {
    const res = await post(`${BASE}/ranges/quick`);

    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toMatchObject({
      error: 'invalid_json',
      message: 'Request body must be valid JSON',
    });
    expect(mocks.createRangeAll).not.toHaveBeenCalled();
  });

  it('answers 400 invalid_json on PATCH .../ranges/:rangeId instead of 500 internal_error', async () => {
    const res = await request(`${BASE}/ranges/7`, {
      method: 'PATCH',
      body: '{not json',
      headers: { 'Content-Type': 'application/json' },
    });

    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toMatchObject({
      error: 'invalid_json',
      message: 'Request body must be valid JSON',
    });
    expect(mocks.updateIndexingRange).not.toHaveBeenCalled();
  });
});

describe('5xx bodies never echo the driver error', () => {
  const DRIVER_TEXT = 'DuckDB Error: Binder Error: table "contract_events" does not exist';

  it('statistics answers 500 internal_error with the generic message only', async () => {
    mocks.getEventStatistics.mockRejectedValue(new Error(DRIVER_TEXT));

    const res = await request(`${BASE}/statistics`);

    expect(res.status).toBe(500);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.error).toBe('internal_error');
    expect(body.message).toBe('Failed to fetch event statistics');
    expect(JSON.stringify(body)).not.toContain('DuckDB');
    expect(JSON.stringify(body)).not.toContain('Binder');
  });

  it('export answers 500 internal_error with the generic message only', async () => {
    const exportModule = await import('@/services/EventExportService');
    vi.mocked(exportModule.getFilteredEventCount).mockRejectedValue(new Error(DRIVER_TEXT));
    vi.mocked(exportModule.fetchFilteredEventsForExport).mockResolvedValue([]);
    vi.mocked(exportModule.buildEventsCsv).mockReturnValue('');

    const res = await request(`${BASE}/export`);

    expect(res.status).toBe(500);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.error).toBe('internal_error');
    expect(body.message).toBe('Failed to export events');
    expect(JSON.stringify(body)).not.toContain('DuckDB');
    expect(JSON.stringify(body)).not.toContain('Binder');
  });
});

describe('start/resume ABI lookup failure vs no ABI', () => {
  const START = `${BASE}/ranges/7/start`;
  const RESUME = `${BASE}/ranges/7/resume`;
  const BODY_ABI = [{ type: 'event', name: 'Transfer', inputs: [] }];
  const post = (path: string, body?: unknown) =>
    request(path, {
      method: 'POST',
      ...(body !== undefined
        ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
        : {}),
    });

  it('answers 503 abi_lookup_failed (retryable, logged) when the lookup itself throws', async () => {
    mocks.getContractSource.mockRejectedValue(new Error('DuckDB Error: database is locked'));

    for (const path of [START, RESUME]) {
      const res = await post(path);

      expect(res.status).toBe(503);
      const body = (await res.json()) as Record<string, unknown>;
      expect(body.error).toBe('abi_lookup_failed');
      expect(JSON.stringify(body)).not.toContain('DuckDB');
      expect(JSON.stringify(body)).not.toContain('locked');
    }
    expect(mocks.startIndexingRange).not.toHaveBeenCalled();
    expect(mocks.resumeIndexingRange).not.toHaveBeenCalled();
  });

  it('keeps 400 abi_unavailable with verification guidance when the lookup succeeded with no ABI', async () => {
    mocks.getContractSource.mockResolvedValue(null);

    const res = await post(START);

    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toMatchObject({
      error: 'abi_unavailable',
      message: 'Contract ABI is required for indexing. Verify the contract on a block explorer first.',
    });
  });

  it('request-body ABI wins over a failing lookup', async () => {
    mocks.getContractSource.mockRejectedValue(new Error('Sourcify timeout'));
    mocks.getIndexingRanges.mockResolvedValue([{ rangeId: 7, status: 'pending' }]);
    mocks.startIndexingRange.mockResolvedValue(undefined);

    const res = await post(START, { abi: BODY_ABI });

    expect(res.status).toBe(202);
    expect(mocks.startIndexingRange).toHaveBeenCalledWith(CHAIN_ID, ADDRESS, 7, BODY_ABI);
    expect(mocks.getContractSource).not.toHaveBeenCalled();
  });

  it('quick create keeps the range pending and says the lookup failed (not "verify")', async () => {
    mocks.createRangeAll.mockResolvedValue({ success: true, rangeId: 7 });
    mocks.getContractSource.mockRejectedValue(new Error('Sourcify timeout'));

    const res = await post(`${BASE}/ranges/quick`, { mode: 'all' });

    expect(res.status).toBe(201);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.started).toBe(false);
    expect(body.startError).toContain('ABI lookup failed');
    expect(body.startError).not.toContain('Verify the contract');
    expect(JSON.stringify(body)).not.toContain('Sourcify');
    expect(mocks.startIndexingRange).not.toHaveBeenCalled();
  });
});
