/**
 * The deep-scan walk's failure close-out, against a real in-memory DuckDB:
 * a rejection AFTER the compare-and-set flip to 'running' (an RPC client
 * that cannot be obtained, a baseline balance read that fails) must close
 * the row as 'error' with the message — never leave it 'running' forever.
 * The loop's own promise settles resolved: shutdown awaits it.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/database/drizzle', async () => {
  const { createDuckDBAdapter } = await import('@/database/duckdb-postgres-adapter');
  const { drizzle } = await import('drizzle-orm/postgres-js');
  const schema = await import('@/database/schema');
  const db = drizzle(createDuckDBAdapter('duckdb://:memory:'), {
    schema,
    casing: 'snake_case',
  });
  return { db, ...schema };
});
vi.mock('@/database/init', async importOriginal => {
  const actual = await importOriginal<typeof import('@/database/init')>();
  const mocked = await import('@/database/drizzle');
  return { ...actual, ...mocked };
});
vi.mock('@/services/ContractSourceService', () => ({ contractSourceService: {} }));

const mocks = vi.hoisted(() => ({
  client: {},
  getClientImpl: undefined as undefined | (() => Promise<unknown>),
}));

vi.mock('@/services/RpcManager', () => ({
  rpcManager: {
    getClient: () => (mocks.getClientImpl ?? (async () => mocks.client))(),
  },
}));

import { and, eq } from 'drizzle-orm';
import { db } from '@/database/drizzle';
import { addressScanJobs } from '@/database/schema';
import { createOrReplaceScanJob } from '@/services/AddressScanService';
import type { PublicClient } from 'viem';

let addressCounter = 0;
const uniqueAddress = (): `0x${string}` => {
  addressCounter += 1;
  return `0x${addressCounter.toString(16).padStart(40, '0')}`;
};

const buildClient = (spec: {
  balances: (blockNumber: bigint) => bigint;
  head?: bigint;
}): PublicClient =>
  ({
    getBlockNumber: vi.fn(async () => spec.head ?? 1000n),
    getBalance: vi.fn(async ({ blockNumber }: { blockNumber: bigint }) =>
      spec.balances(blockNumber),
    ),
    getBlock: vi.fn(async ({ blockNumber }: { blockNumber: bigint }) => ({
      number: blockNumber,
      timestamp: 1_700_000_000n,
      transactions: [],
    })),
    getCode: vi.fn(async () => '0x'),
    getTransactionCount: vi.fn(async () => 1),
    request: vi.fn(),
  }) as unknown as PublicClient;

const getJob = async (chainId: number, address: string) => {
  const rows = await db
    .select()
    .from(addressScanJobs)
    .where(and(eq(addressScanJobs.chainId, chainId), eq(addressScanJobs.address, address)));
  return rows[0] ?? null;
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getClientImpl = undefined;
});

describe('scan walk failure close-out', () => {
  it('closes the row as error when the walk cannot obtain an RPC client', async () => {
    const address = uniqueAddress();
    const client = buildClient({ balances: () => 0n });
    mocks.client = client;
    const getClient = vi
      .fn()
      // Call 1: createOrReplaceScanJob resolves the bounds.
      .mockResolvedValueOnce(client)
      // Call 2: the walk's own client.
      .mockRejectedValue(new Error('RPC unavailable'));
    mocks.getClientImpl = () => getClient();

    const created = await createOrReplaceScanJob(41, address, {
      fromBlock: 0,
      toBlock: 100,
      force: false,
      includeTraces: false,
    });
    expect(created.ok).toBe(true);
    if (!created.ok || created.result.outcome !== 'created') throw new Error('not created');
    expect(created.result.job.status).toBe('pending');
    expect(created.result.started).not.toBeNull();

    // Resolves (not rejects): the loop records the failure and exits.
    await created.result.started;

    const row = await getJob(41, address);
    expect(row?.status).toBe('error');
    expect(row?.errorMessage).toBe('RPC unavailable');
  });

  it('closes the row as error when the baseline balance read rejects', async () => {
    const address = uniqueAddress();
    mocks.client = buildClient({
      balances: () => {
        throw new Error('baseline read rejected');
      },
    });

    // fromBlock > 0 so the walk reads a real baseline before the loop
    // (a genesis anchor short-circuits to balance 0 by definition).
    const created = await createOrReplaceScanJob(42, address, {
      fromBlock: 10,
      toBlock: 110,
      force: false,
      includeTraces: false,
    });
    expect(created.ok).toBe(true);
    if (!created.ok || created.result.outcome !== 'created') throw new Error('not created');

    await created.result.started;

    const row = await getJob(42, address);
    expect(row?.status).toBe('error');
    expect(row?.errorMessage).toBe('baseline read rejected');
    // It never flipped to 'complete': the failure is not disguised as a
    // successful walk.
    expect(row?.status).not.toBe('complete');
  });
});
