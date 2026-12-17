// Invariant 9 on block reads: a FAILED lookup is not "block not found".
// viem's BlockNotFoundError (provider answered null) is the only null;
// every other failure rejects so callers report a degraded read instead of
// answering "no such block" for a block that exists.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BlockNotFoundError } from 'viem';

const mockGetClient = vi.hoisted(() => vi.fn());

vi.mock('@/services/RpcManager', () => ({
  rpcManager: { getClient: mockGetClient },
}));

// Best-effort cache prune must not hit the fake db's insert path.
vi.mock('@/services/browseCache', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/browseCache')>();
  return { ...actual, maybePruneBrowseCache: vi.fn(async () => undefined) };
});

const dbState = vi.hoisted(() => ({ inserted: [] as Array<Record<string, unknown>> }));

vi.mock('@/database/init', async importOriginal => {
  const actual = await importOriginal<typeof import('@/database/init')>();
  const chain = () => {
    const node: Record<string, unknown> = {};
    for (const method of ['from', 'where', 'orderBy', 'limit', 'offset', 'groupBy']) {
      node[method] = () => node;
    }
    node.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
      Promise.resolve([]).then(resolve, reject);
    return node;
  };
  return {
    ...actual,
    db: {
      select: () => chain(),
      insert: () => ({
        values: (values: Record<string, unknown>) => {
          dbState.inserted.push(values);
          return { onConflictDoUpdate: async () => undefined };
        },
      }),
      delete: () => ({ where: async () => undefined }),
      update: () => ({ set: () => ({ where: async () => undefined }) }),
    },
  };
});

import { createBlockService, type BlockService } from '@/services/BlockService';
import { db as mockedDb, blocks as mockedBlocks } from '@/database/init';
import { createSearchService } from '@/services/SearchService';
import searchRoutes from '@/routes/search';

const CHAIN_ID = 1;
const BLOCK_NUMBER = 42n;
/** 0x + 32 repeated hex bytes, typed like viem's hashes (no cast — the lint rule flags it). */
const hashOf = (byte: string): `0x${string}` => `0x${byte.repeat(32)}`;
const BLOCK_HASH = hashOf('cd');

const makeService = (getBlock: (args: unknown) => Promise<unknown>): BlockService => {
  mockGetClient.mockResolvedValue({ getBlock });
  return createBlockService({
    db: mockedDb as never,
    blocks: mockedBlocks as never,
    rpcManager: { getClient: mockGetClient } as never,
    blockCache: { get: () => undefined, set: () => undefined } as never,
    // Identity wrappers: the assertions are about this service's answer,
    // not the retry policy (no retries → no 1s delays in the test).
    createRetryableRpcCall: ((fn: unknown) => fn) as never,
    createRetryableDbCall: ((fn: unknown) => fn) as never,
    logError: vi.fn(),
  } as never);
};

beforeEach(() => {
  vi.clearAllMocks();
  dbState.inserted = [];
});

describe('BlockService read failures', () => {
  it('rejects when the RPC read fails instead of answering "not found"', async () => {
    const service = makeService(async () => {
      throw new Error('rpc down');
    });

    await expect(service.getBlockByNumber(CHAIN_ID, BLOCK_NUMBER)).rejects.toThrow(
      'Failed to fetch block 42',
    );
    await expect(service.getBlockByHash(CHAIN_ID, BLOCK_HASH)).rejects.toThrow(
      `Failed to fetch block ${BLOCK_HASH}`,
    );
  });

  it('answers null for a block the provider says does not exist', async () => {
    const notFoundByNumber = makeService(async () => {
      throw new BlockNotFoundError({ blockNumber: BLOCK_NUMBER });
    });
    expect(await notFoundByNumber.getBlockByNumber(CHAIN_ID, BLOCK_NUMBER)).toBeNull();

    const notFoundByHash = makeService(async () => {
      throw new BlockNotFoundError({ blockHash: BLOCK_HASH });
    });
    expect(await notFoundByHash.getBlockByHash(CHAIN_ID, BLOCK_HASH)).toBeNull();

    // Name-based fallback (duplicate viem copies): the message alone is
    // enough, and it stays block-specific.
    const duplicateViemCopy = makeService(async () => {
      throw new Error('Block at number 42 could not be found.');
    });
    expect(await duplicateViemCopy.getBlockByNumber(CHAIN_ID, BLOCK_NUMBER)).toBeNull();
  });

  it('does not launder a provider-side "not found" error for a pruned node into a missing block', async () => {
    // A pruned/unavailable node answers "header not found" for a block that
    // exists on-chain: that is a failed read, not a missing block.
    const service = makeService(async () => {
      throw new Error('header not found');
    });

    await expect(service.getBlockByNumber(CHAIN_ID, BLOCK_NUMBER)).rejects.toThrow(
      'Failed to fetch block 42',
    );
  });
});

describe('search answer for a failed block read', () => {
  it('reports degraded (block-lookup-failed), never a plain not-found', async () => {
    const failingBlockService = makeService(async () => {
      throw new Error('rpc down');
    });
    const service = createSearchService({
      blockService: failingBlockService,
      transactionService: {} as never,
      addressService: {} as never,
    });

    await expect(service.search(CHAIN_ID, '42')).resolves.toMatchObject({
      type: 'block',
      query: '42',
      found: false,
      degraded: true,
      degradedReasons: ['block-lookup-failed'],
      error: 'Failed to fetch block 42',
    });
  });

  it('the search route answers 200 with the degraded flags (no 503 surface exists)', async () => {
    // The route consumes the singleton searchService, so the singleton
    // blockService (real retry wrapper, mocked db + RPC client) must reject.
    mockGetClient.mockResolvedValue({
      getBlock: async () => {
        throw new Error('rpc down');
      },
    });

    const res = await searchRoutes.request('/search?q=42&chainId=1');

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({
      chainId: 1,
      type: 'block',
      found: false,
      error: 'Failed to fetch block 42',
      degraded: true,
      degradedReasons: ['block-lookup-failed'],
    });
  });
});
