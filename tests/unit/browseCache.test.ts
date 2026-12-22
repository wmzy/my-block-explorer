import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => {
  const state = {
    selectResults: [] as unknown[][],
    selectError: null as unknown,
    offsets: [] as number[],
    delete: vi.fn(() => ({ where: async () => undefined })),
  };
  const chain = (rows: unknown[]): Record<string, unknown> => {
    const node: Record<string, unknown> = {};
    for (const method of ['from', 'where', 'orderBy', 'limit']) node[method] = () => node;
    node.offset = (value: number) => {
      state.offsets.push(value);
      return node;
    };
    node.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
      state.selectError === null
        ? Promise.resolve(rows).then(resolve, reject)
        : Promise.reject(state.selectError).then(resolve, reject);
    return node;
  };
  const db = {
    select: () => chain(state.selectResults.shift() ?? []),
    delete: state.delete,
  };
  return { state, db };
});

vi.mock('@/database/init', async importOriginal => {
  const actual = await importOriginal<typeof import('@/database/init')>();
  return { ...actual, db: h.db };
});

import * as browseCache from '@/services/browseCache';

const PRUNE_EVERY_WRITES = 128;
const pruneNow = (chainId: number) => {
  for (let i = 0; i < PRUNE_EVERY_WRITES; i += 1) browseCache.maybePruneBrowseCache(chainId);
};

beforeEach(() => {
  h.state.selectResults = [];
  h.state.selectError = null;
  h.state.offsets = [];
  h.state.delete.mockClear();
});

describe('browse-cache retention', () => {
  it('prunes a chain once per 128 cache writes, not on every write', async () => {
    for (let i = 0; i < PRUNE_EVERY_WRITES - 1; i += 1) browseCache.maybePruneBrowseCache(1);
    expect(h.state.offsets).toEqual([]);

    browseCache.maybePruneBrowseCache(1);
    await vi.waitFor(() => expect(h.state.offsets).toHaveLength(2));
    expect(h.state.offsets).toEqual([
      browseCache.MAX_CACHED_BLOCKS_PER_CHAIN,
      browseCache.MAX_CACHED_TRANSACTIONS_PER_CHAIN,
    ]);
  });

  it('deletes nothing while the chain sits under both caps', async () => {
    h.state.selectResults = [[], []];
    pruneNow(2);

    await vi.waitFor(() => expect(h.state.offsets).toHaveLength(2));
    expect(h.state.delete).not.toHaveBeenCalled();
  });

  it('deletes the rows older than the cap cutoff once it is exceeded', async () => {
    h.state.selectResults = [[{ number: 100n }], [{ blockNumber: 50n }]];
    pruneNow(3);

    await vi.waitFor(() => expect(h.state.delete).toHaveBeenCalledTimes(2));
  });

  it('leaves pending transactions (null block number) alone', async () => {
    h.state.selectResults = [[], [{ blockNumber: null }]];
    pruneNow(4);

    await vi.waitFor(() => expect(h.state.offsets).toHaveLength(2));
    expect(h.state.delete).not.toHaveBeenCalled();
  });

  it('keeps the write counter per chain', async () => {
    for (let i = 0; i < PRUNE_EVERY_WRITES - 1; i += 1) browseCache.maybePruneBrowseCache(5);
    browseCache.maybePruneBrowseCache(6);
    expect(h.state.offsets).toEqual([]);

    browseCache.maybePruneBrowseCache(5);
    await vi.waitFor(() => expect(h.state.offsets).toHaveLength(2));
  });

  it('reports the pre-delete counts when clearing a chain', async () => {
    h.state.selectResults = [[{ value: 3 }], [{ value: 7 }]];

    await expect(browseCache.clearBrowseCache(7)).resolves.toEqual({
      blocks: 3,
      transactions: 7,
    });
    expect(h.state.delete).toHaveBeenCalledTimes(2);
  });

  it('never lets a failed prune reach the write that triggered it', async () => {
    h.state.selectError = new Error('Failed query: database is locked');

    expect(() => pruneNow(8)).not.toThrow();
    await new Promise(resolve => setTimeout(resolve, 0));
  });
});
