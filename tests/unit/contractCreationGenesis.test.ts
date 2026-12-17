// Genesis-block (block 0) contract creation lookups: block 0 is a FOUND
// creation block, never a falsy "not found". Regression for the
// `if (!creationBlock)` check that filed every genesis-allocated contract
// under a cached `creation_block_not_found` failure (and probed block -1
// during verification).
import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockGetClient = vi.hoisted(() => vi.fn());

vi.mock('@/services/RpcManager', () => ({
  rpcManager: { getClient: mockGetClient },
}));

// Faked drizzle client with the real schema exports kept (eq/and need real
// columns). Only the few statements getContractCreationInfo issues are
// modelled: select().from().where().limit() and insert().values().
const dbState = vi.hoisted(() => ({
  rows: [] as Array<Record<string, unknown>>,
  inserted: [] as Array<Record<string, unknown>>,
}));

vi.mock('@/database/init', async importOriginal => {
  const actual = await importOriginal<typeof import('@/database/init')>();
  const chain = () => {
    const node: Record<string, unknown> = {};
    for (const method of ['from', 'where', 'limit']) node[method] = () => node;
    node.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
      Promise.resolve(dbState.rows).then(resolve, reject);
    return node;
  };
  return {
    ...actual,
    db: {
      select: () => chain(),
      insert: () => ({
        values: async (values: Record<string, unknown>) => {
          dbState.inserted.push(values);
        },
      }),
      delete: () => ({ where: async () => undefined }),
    },
  };
});

const mockLogger = vi.hoisted(() => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
}));

vi.mock('@/server/logger', async importOriginal => {
  const actual = await importOriginal<typeof import('@/server/logger')>();
  return { ...actual, createLogger: () => mockLogger };
});

import { ContractSourceService } from '@/services/ContractSourceService';
import type { Address } from 'viem';

const CHAIN_ID = 1;
const CONTRACT = '0x1111111111111111111111111111111111111111' as Address;
const CREATOR = '0x2222222222222222222222222222222222222222' as Address;
/** 0x + 32 repeated hex bytes, typed like viem's hashes (no cast — the lint rule flags it). */
const hashOf = (byte: string): `0x${string}` => `0x${byte.repeat(32)}`;
const TX_HASH = hashOf('ab');
const GENESIS_CODE = '0x6080604052348015600f57600080fd5b50';
const GENESIS_TIMESTAMP = 1_700_000_000n;

type GetCodeArgs = { address: string; blockNumber?: bigint };

const makeClient = (options: { genesisTransactions?: boolean } = {}) => ({
  // Present at EVERY block, genesis included: the binary search must
  // converge on block 0.
  getCode: vi.fn(async (_args: GetCodeArgs) => GENESIS_CODE),
  getBlockNumber: vi.fn(async () => 1000n),
  getBlock: vi.fn(async () => ({
    number: 0n,
    timestamp: GENESIS_TIMESTAMP,
    transactions:
      options.genesisTransactions === false
        ? []
        : [{ hash: TX_HASH, from: CREATOR, to: null, gasPrice: 1_000_000_000n }],
  })),
  getTransactionReceipt: vi.fn(async () => ({
    contractAddress: CONTRACT,
    gasUsed: 53_000n,
    logs: [],
  })),
});

beforeEach(() => {
  vi.clearAllMocks();
  dbState.rows = [];
  dbState.inserted = [];
});

describe('genesis-block contract creation lookup', () => {
  it('reports block 0 as the creation block and caches the found info', async () => {
    const client = makeClient();
    mockGetClient.mockResolvedValue(client);

    const info = await new ContractSourceService().getContractCreationInfo(CHAIN_ID, CONTRACT);

    expect(info).toEqual({
      txHash: TX_HASH,
      blockNumber: 0,
      creator: CREATOR,
      timestamp: Number(GENESIS_TIMESTAMP),
      gasUsed: 53_000n,
      gasPrice: 1_000_000_000n,
    });
    // Cached as a FOUND row — never a `creation_block_not_found` failure.
    expect(dbState.inserted).toHaveLength(1);
    expect(dbState.inserted[0]).toMatchObject({
      chainId: CHAIN_ID,
      address: CONTRACT,
      creationTxHash: TX_HASH,
      creationBlockNumber: 0n,
      creationMethod: 'binary_search',
    });
    expect(client.getBlock).toHaveBeenCalledWith({ blockNumber: 0n, includeTransactions: true });
    // Block 0 has no predecessor: the previous-block probe must never send
    // an invalid negative block tag to the provider.
    for (const [args] of client.getCode.mock.calls) {
      if (args.blockNumber !== undefined) {
        expect(args.blockNumber >= 0n).toBe(true);
      }
    }
  });

  it('caches creation_transaction_not_found (not creation_block_not_found) for a genesis predeploy', async () => {
    // A genesis-allocated contract exists at block 0 with no transaction in
    // block 0 creating it: the block WAS found, only the tx search is empty.
    const client = makeClient({ genesisTransactions: false });
    mockGetClient.mockResolvedValue(client);

    const info = await new ContractSourceService().getContractCreationInfo(CHAIN_ID, CONTRACT);

    expect(info).toBeNull();
    expect(dbState.inserted).toHaveLength(1);
    expect(dbState.inserted[0]).toMatchObject({
      creationTxHash: null,
      creationMethod: 'creation_transaction_not_found',
    });
  });
});
