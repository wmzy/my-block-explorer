import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockGetClient = vi.hoisted(() => vi.fn());

vi.mock('@/services/RpcManager', () => ({
  rpcManager: { getClient: mockGetClient },
}));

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
const hashOf = (byte: string): `0x${string}` => `0x${byte.repeat(32)}`;
const TX_HASH = hashOf('ab');
const GENESIS_CODE = '0x6080604052348015600f57600080fd5b50';
const GENESIS_TIMESTAMP = 1_700_000_000n;

type GetCodeArgs = { address: string; blockNumber?: bigint };

const makeClient = (options: { genesisTransactions?: boolean } = {}) => ({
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
    expect(dbState.inserted).toHaveLength(1);
    expect(dbState.inserted[0]).toMatchObject({
      chainId: CHAIN_ID,
      address: CONTRACT,
      creationTxHash: TX_HASH,
      creationBlockNumber: 0n,
      creationMethod: 'binary_search',
    });
    expect(client.getBlock).toHaveBeenCalledWith({ blockNumber: 0n, includeTransactions: true });
    for (const [args] of client.getCode.mock.calls) {
      if (args.blockNumber !== undefined) {
        expect(args.blockNumber >= 0n).toBe(true);
      }
    }
  });

  it('caches creation_transaction_not_found (not creation_block_not_found) for a genesis predeploy', async () => {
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
