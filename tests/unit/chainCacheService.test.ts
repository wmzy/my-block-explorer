// ChainCacheService contract: a dev-chain reset clear deletes ONLY the
// chain's rows in the cached-data tables (contract_sources, storage_layouts
// and the browse cache blocks/transactions), counts each table immediately
// before its delete and reports those counts verbatim, and lets failures
// propagate so the route can answer 500. The drizzle
// client is faked (storageLayoutService.test.ts pattern) with the REAL
// schema tables, so the captured predicates carry genuine drizzle
// columns and bind values.
import { describe, it, expect, vi, beforeEach } from 'vitest';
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

const state = vi.hoisted(() => {
  // rows per table as drizzle's count() reports them ({ value } with a
  // real number — the string-count normalization now lives in the count()
  // mapper/sqlCountTotal, not in the service).
  const counts: Record<string, number> = {
    contract_sources: 3,
    storage_layouts: 2,
    blocks: 5,
    transactions: 7,
    contract_events: 11,
    indexing_ranges: 4,
    address_scan_jobs: 2,
    address_scan_findings: 6,
    address_scan_internal_txs: 9,
  };
  return {
    counts,
    // ordered log of db operations: ['count:contract_sources', 'delete:...', ...]
    ops: [] as Array<string>,
    // raw where-predicate per op, in call order
    conditions: [] as Array<unknown>,
    // when set, db.delete rejects with this error
    deleteError: null as Error | null,
    // when set, db.delete rejects ONLY for this table (name in tableNameOf)
    failDeleteFor: null as string | null,
    // transaction frame markers: 'begin@<ops length>', 'commit@…', 'rollback@…'
    tx: [] as Array<string>,
  };
});

const tableNameOf = (table: unknown): string => {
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
};

vi.mock('@/database/drizzle', () => {
  // One fake answers for the top-level db AND for the handle a transaction
  // body receives — the service must issue its group on that handle (the
  // real adapter's BEGIN/COMMIT/ROLLBACK is exercised in
  // tests/integration/dbTransactionGroups.test.ts).
  const fakeDb = {
    select: () => ({
      from: (table: unknown) => ({
        where: (condition: unknown) => {
          const name = tableNameOf(table);
          state.ops.push(`count:${name}`);
          state.conditions.push(condition);
          return {
            then: (resolve: unknown, reject: unknown) =>
              Promise.resolve([{ value: state.counts[name] ?? 0 }]).then(
                resolve as never,
                reject as never,
              ),
          };
        },
      }),
    }),
    delete: (table: unknown) => ({
      where: (condition: unknown) => {
        const name = tableNameOf(table);
        state.ops.push(`delete:${name}`);
        state.conditions.push(condition);
        if (state.deleteError) return Promise.reject(state.deleteError);
        if (state.failDeleteFor === name) return Promise.reject(new Error(`delete ${name} failed`));
        return Promise.resolve([]);
      },
    }),
  };
  return {
    db: {
      ...fakeDb,
      transaction: async (body: (tx: typeof fakeDb) => Promise<unknown>) => {
        state.tx.push(`begin@${state.ops.length}`);
        try {
          const result = await body(fakeDb);
          state.tx.push(`commit@${state.ops.length}`);
          return result;
        } catch (error) {
          state.tx.push(`rollback@${state.ops.length}`);
          throw error;
        }
      },
    },
  };
});

import { chainCacheService } from '@/services/ChainCacheService';

const CHAIN = 31337;

// drizzle lays an eq() predicate out as queryChunks
// [glue, column, glue, Param(value), glue]. Scanning for the known
// column identities (reference equality against the real schema) and for
// the Param (the only chunk with both `value` and `encoder`) keeps the
// scoping assertion independent of the glue ordering.
function predicateParts(condition: unknown): { column: unknown; value: unknown } {
  const chunks = (condition as { queryChunks?: ReadonlyArray<unknown> } | null)?.queryChunks ?? [];
  let column: unknown = null;
  let value: unknown = undefined;
  for (const chunk of chunks) {
    if (
      chunk === contractSources.chainId ||
      chunk === storageLayouts.chainId ||
      chunk === blocks.chainId ||
      chunk === transactions.chainId ||
      chunk === contractEvents.chainId ||
      chunk === indexingRanges.chainId ||
      chunk === addressScanJobs.chainId ||
      chunk === addressScanFindings.chainId ||
      chunk === addressScanInternalTxs.chainId
    ) {
      column = chunk;
    }
    if (typeof chunk === 'object' && chunk !== null && 'value' in chunk && 'encoder' in chunk) {
      value = (chunk as { value: unknown }).value;
    }
  }
  return { column, value };
}

beforeEach(() => {
  vi.clearAllMocks();
  state.counts = {
    contract_sources: 3,
    storage_layouts: 2,
    blocks: 5,
    transactions: 7,
    contract_events: 11,
    indexing_ranges: 4,
    address_scan_jobs: 2,
    address_scan_findings: 6,
    address_scan_internal_txs: 9,
  };
  state.ops.length = 0;
  state.conditions.length = 0;
  state.deleteError = null;
  state.failDeleteFor = null;
  state.tx.length = 0;
});

describe('clearChainCachedData', () => {
  it('counts each cache table immediately before deleting it', async () => {
    await chainCacheService.clearChainCachedData(CHAIN);

    expect(state.ops).toEqual([
      'count:contract_sources',
      'delete:contract_sources',
      'count:storage_layouts',
      'delete:storage_layouts',
      'count:blocks',
      'count:transactions',
      'delete:blocks',
      'delete:transactions',
      'count:contract_events',
      'delete:contract_events',
      'count:address_scan_findings',
      'delete:address_scan_findings',
      'count:address_scan_internal_txs',
      'delete:address_scan_internal_txs',
      'count:indexing_ranges',
      'delete:indexing_ranges',
      'count:address_scan_jobs',
      'delete:address_scan_jobs',
    ]);
  });

  it('scopes every predicate (count and delete) to exactly this chain', async () => {
    await chainCacheService.clearChainCachedData(CHAIN);

    // 4 cache families + 5 indexed families, count+delete each.
    expect(state.conditions).toHaveLength(18);
    for (const condition of state.conditions) {
      const { column, value } = predicateParts(condition);
      expect(value).toBe(CHAIN);
      expect([
        contractSources.chainId,
        storageLayouts.chainId,
        blocks.chainId,
        transactions.chainId,
        contractEvents.chainId,
        indexingRanges.chainId,
        addressScanJobs.chainId,
        addressScanFindings.chainId,
        addressScanInternalTxs.chainId,
      ]).toContain(column);
    }
  });

  it('reports the counted rows verbatim', async () => {
    const cleared = await chainCacheService.clearChainCachedData(CHAIN);

    expect(cleared).toEqual({
      contractSources: 3,
      storageLayouts: 2,
      blocks: 5,
      transactions: 7,
      indexed: {
        events: 11,
        ranges: 4,
        scans: 2,
        scanFindings: 6,
        scanInternalTxs: 9,
      },
    });
  });

  it('reports honest zeros when nothing was cached for the chain', async () => {
    state.counts = {
      contract_sources: 0,
      storage_layouts: 0,
      blocks: 0,
      transactions: 0,
    };

    const cleared = await chainCacheService.clearChainCachedData(CHAIN);

    expect(cleared).toEqual({
      contractSources: 0,
      storageLayouts: 0,
      blocks: 0,
      transactions: 0,
      indexed: { events: 0, ranges: 0, scans: 0, scanFindings: 0, scanInternalTxs: 0 },
    });
  });

  it('propagates a database failure so the route can answer 500', async () => {
    state.deleteError = new Error('duckdb: database is locked');

    await expect(chainCacheService.clearChainCachedData(CHAIN)).rejects.toThrow(
      'duckdb: database is locked',
    );
  });

  it('runs all five indexed count+delete pairs inside ONE transaction', async () => {
    await chainCacheService.clearChainCachedData(CHAIN);

    // 4 ops precede the transaction (source/layout pairs); the browse-cache
    // pair and all 10 indexed ops (5 counts + 5 deletes) land between
    // begin/commit — one consistent state for the whole chain-scoped clear.
    expect(state.tx).toEqual(['begin@4', 'commit@18']);
  });

  it('rolls the indexed-side transaction back when a later delete fails, and propagates', async () => {
    // The first four indexed pairs succeed; the scan-job delete fails.
    state.failDeleteFor = 'address_scan_jobs';

    await expect(chainCacheService.clearChainCachedData(CHAIN)).rejects.toThrow(
      'delete address_scan_jobs failed',
    );

    expect(state.tx).toEqual(['begin@4', 'rollback@18']);
  });
});
