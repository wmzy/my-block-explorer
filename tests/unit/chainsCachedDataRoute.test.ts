// DELETE /api/chains/:chainId/cached-data route contract (dev-chain
// reset recovery): honest counted response with an explicit scope note,
// 400s for invalid/unsupported ids, the opt-in admin gate (open in a
// zero-config session, enforced when ADMIN_TOKEN is set), a tight rate
// limit bucket, and 500 mapping when the database layer fails. The
// drizzle layer is faked (customChainsRoutes.test.ts pattern) so the
// REAL service runs behind the real route.
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from 'vitest';
import { Hono } from 'hono';
import { resetRateLimiterState } from '@/middleware/rate-limit';
import {
  addressScanFindings,
  addressScanInternalTxs,
  addressScanJobs,
  blocks,
  contractEvents,
  contractSources,
  indexingRanges,
  storageLayouts,
  transactions,
} from '@/database/schema';

function tableName(table: unknown): string {
  if (table === contractSources) return 'contract_sources';
  if (table === storageLayouts) return 'storage_layouts';
  if (table === blocks) return 'blocks';
  if (table === transactions) return 'transactions';
  if (table === contractEvents) return 'contract_events';
  if (table === indexingRanges) return 'indexing_ranges';
  if (table === addressScanJobs) return 'address_scan_jobs';
  if (table === addressScanFindings) return 'address_scan_findings';
  if (table === addressScanInternalTxs) return 'address_scan_internal_txs';
  return String(table);
}

const dbState = vi.hoisted(() => {
  const counts: Record<string, number> = {
    contract_sources: 2,
    storage_layouts: 1,
    blocks: 5,
    transactions: 7,
    contract_events: 3,
    indexing_ranges: 2,
    address_scan_jobs: 1,
    address_scan_findings: 4,
    address_scan_internal_txs: 6,
  };
  return {
    counts,
    deleted: [] as Array<string>,
    deleteError: null as Error | null,
  };
});

vi.mock('@/database/drizzle', () => {
  // The transaction handle is the same fake: whatever runs inside
  // db.transaction sees the same counts and records the same deletes.
  const fakeDb = {
    select: () => ({
      from: (table: unknown) => ({
        where: () => ({
          then: (resolve: unknown, reject: unknown) =>
            Promise.resolve([{ value: dbState.counts[tableName(table)] ?? 0 }]).then(
              resolve as never,
              reject as never,
            ),
        }),
      }),
    }),
    delete: (table: unknown) => ({
      where: () => {
        dbState.deleted.push(tableName(table));
        if (dbState.deleteError) return Promise.reject(dbState.deleteError);
        return Promise.resolve([]);
      },
    }),
    transaction: async (body: (tx: unknown) => Promise<unknown>) => body(fakeDb),
  };
  return { db: fakeDb };
});

vi.mock('@/services/RpcManager', () => ({
  rpcManager: { reloadConfigs: vi.fn() },
}));

import chainsRoutes from '@/routes/chains';

const app = new Hono();
app.route('/', chainsRoutes);

const clear = (chainId: string, headers: Record<string, string> = {}) =>
  app.request(`/chains/${chainId}/cached-data`, { method: 'DELETE', headers });

const envBefore = vi.hoisted(() => ({ ADMIN_TOKEN: '', RATE_LIMIT_DISABLED: '' }));

beforeAll(() => {
  envBefore.ADMIN_TOKEN = process.env.ADMIN_TOKEN ?? '';
  envBefore.RATE_LIMIT_DISABLED = process.env.RATE_LIMIT_DISABLED ?? '';
});

afterAll(() => {
  process.env.ADMIN_TOKEN = envBefore.ADMIN_TOKEN;
  process.env.RATE_LIMIT_DISABLED = envBefore.RATE_LIMIT_DISABLED;
});

beforeEach(() => {
  vi.clearAllMocks();
  dbState.counts = {
    contract_sources: 2,
    storage_layouts: 1,
    blocks: 5,
    transactions: 7,
    contract_events: 3,
    indexing_ranges: 2,
    address_scan_jobs: 1,
    address_scan_findings: 4,
    address_scan_internal_txs: 6,
  };
  dbState.deleted.length = 0;
  dbState.deleteError = null;
  resetRateLimiterState();
  delete process.env.ADMIN_TOKEN;
  // The limiter would 429 repeat assertions inside one test.
  process.env.RATE_LIMIT_DISABLED = '1';
});

afterEach(() => {
  delete process.env.ADMIN_TOKEN;
});

describe('DELETE /chains/:chainId/cached-data', () => {
  it('clears the chain caches and reports honest counted numbers', async () => {
    const res = await clear('31337');

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.cleared).toEqual({
      contractSources: 2,
      storageLayouts: 1,
      blocks: 5,
      transactions: 7,
      indexed: { events: 3, ranges: 2, scans: 1, scanFindings: 4, scanInternalTxs: 6 },
    });
    expect(dbState.deleted).toEqual([
      'contract_sources',
      'storage_layouts',
      'blocks',
      'transactions',
      'contract_events',
      'address_scan_findings',
      'address_scan_internal_txs',
      'indexing_ranges',
      'address_scan_jobs',
    ]);
  });

  it('documents the scope honestly: chain index is cleared, config stays', async () => {
    const res = await clear('1');
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.scope.cleared).toEqual([
      'contract sources',
      'storage layouts',
      'browse cache (blocks, transactions)',
      'indexed events',
      'indexing ranges',
      'address deep-scan jobs, findings and internal txs',
    ]);
    expect(String(body.scope.untouched)).toContain('labels, watches, custom chains and RPC configs');
  });

  it('reports honest zeros when the chain has no cached rows', async () => {
    dbState.counts = { contract_sources: 0, storage_layouts: 0, blocks: 0, transactions: 0 };

    const res = await clear('31337');

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.cleared).toEqual({
      contractSources: 0,
      storageLayouts: 0,
      blocks: 0,
      transactions: 0,
      indexed: { events: 0, ranges: 0, scans: 0, scanFindings: 0, scanInternalTxs: 0 },
    });
  });

  it('answers 400 for a non-numeric chain id', async () => {
    const res = await clear('abc');

    expect(res.status).toBe(400);
    expect(await res.text()).toContain('Invalid chain ID');
    expect(dbState.deleted).toEqual([]);
  });

  it('answers 400 for an unsupported chain id', async () => {
    const res = await clear('999999');

    expect(res.status).toBe(400);
    expect(await res.text()).toContain('Unsupported chain');
    expect(dbState.deleted).toEqual([]);
  });

  it('answers 500 when the database layer fails', async () => {
    dbState.deleteError = new Error('duckdb: database is locked');

    const res = await clear('31337');

    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe('internal_error');
    expect(body.message).toBe('Failed to clear chain cached data');
  });
});

describe('admin gate (opt-in tier)', () => {
  it('works without a token in a zero-config session', async () => {
    const res = await clear('31337');

    expect(res.status).toBe(200);
  });

  it('enforces ADMIN_TOKEN when configured: 403 without/with a wrong token, 200 with the right one', async () => {
    process.env.ADMIN_TOKEN = 'sekret';

    const noToken = await clear('31337');
    expect(noToken.status).toBe(403);

    const wrongToken = await clear('31337', { 'x-admin-token': 'nope' });
    expect(wrongToken.status).toBe(403);
    expect(dbState.deleted).toEqual([]);

    const rightToken = await clear('31337', { 'x-admin-token': 'sekret' });
    expect(rightToken.status).toBe(200);
    expect(dbState.deleted).toEqual([
      'contract_sources',
      'storage_layouts',
      'blocks',
      'transactions',
      'contract_events',
      'address_scan_findings',
      'address_scan_internal_txs',
      'indexing_ranges',
      'address_scan_jobs',
    ]);
  });
});

describe('rate limit', () => {
  beforeEach(() => {
    delete process.env.RATE_LIMIT_DISABLED;
  });

  it('admits the burst allowance then answers 429', async () => {
    const first = await clear('31337');
    const second = await clear('31337');
    const third = await clear('31337');

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(third.status).toBe(429);
  });
});
