/**
 * Multi-statement DB write groups run in ONE db.transaction, against a
 * REAL in-memory DuckDB (the adapter's begin → BEGIN/COMMIT/ROLLBACK on a
 * dedicated connection). A DDL rename makes one late statement of a group
 * fail; the statements that already ran inside the group must be rolled
 * back — not left half-applied.
 *
 * Groups covered:
 *  - AddressScanService.deleteScanJob (findings + internal txs + job row)
 *  - AddressScanService.createOrReplaceScanJob force-replace group
 *  - ChainCacheService.clearChainCachedData's indexed side
 */

import { describe, it, expect, vi } from 'vitest';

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

const mocks = vi.hoisted(() => ({ client: {} }));

/** 0x + 32 repeated hex bytes, typed like viem’s hashes (no cast — the lint rule flags it). */
const hashOf = (byte: string): `0x${string}` => `0x${byte.repeat(32)}`;

vi.mock('@/services/RpcManager', () => ({
  rpcManager: { getClient: async () => mocks.client },
}));

import { and, eq, sql } from 'drizzle-orm';
import { db } from '@/database/drizzle';
import {
  addressScanFindings,
  addressScanInternalTxs,
  addressScanJobs,
  contractEvents,
} from '@/database/schema';
import { createOrReplaceScanJob, deleteScanJob } from '@/services/AddressScanService';
import { chainCacheService } from '@/services/ChainCacheService';
import type { PublicClient } from 'viem';

let addressCounter = 0;
const uniqueAddress = (): `0x${string}` => {
  addressCounter += 1;
  return `0x${(0xa0 + addressCounter).toString(16).padStart(40, '0')}`;
};

const zeroClient = (): PublicClient =>
  ({
    getBlockNumber: vi.fn(async () => 1000n),
    getBalance: vi.fn(async () => 0n),
    getBlock: vi.fn(async ({ blockNumber }: { blockNumber: bigint }) => ({
      number: blockNumber,
      timestamp: 1_700_000_000n,
      transactions: [],
    })),
    getCode: vi.fn(async () => '0x'),
    getTransactionCount: vi.fn(async () => 1),
    request: vi.fn(),
  }) as unknown as PublicClient;

// Hide one table behind a rename: the NEXT statement against it fails with
// a real DuckDB catalog error, the transaction body rejects, and the
// adapter must ROLLBACK everything the group already executed.
const withHiddenTable = async <T>(
  table: string,
  hidden: string,
  body: () => Promise<T>,
): Promise<T> => {
  await db.execute(sql.raw(`ALTER TABLE ${table} RENAME TO ${hidden}`));
  try {
    return await body();
  } finally {
    await db.execute(sql.raw(`ALTER TABLE ${hidden} RENAME TO ${table}`));
  }
};

const getJob = async (chainId: number, address: string) => {
  const rows = await db
    .select()
    .from(addressScanJobs)
    .where(and(eq(addressScanJobs.chainId, chainId), eq(addressScanJobs.address, address)));
  return rows[0] ?? null;
};

const getFindings = async (chainId: number, address: string) =>
  db
    .select()
    .from(addressScanFindings)
    .where(and(eq(addressScanFindings.chainId, chainId), eq(addressScanFindings.address, address)));

const getInternalTxs = async (chainId: number, address: string) =>
  db
    .select()
    .from(addressScanInternalTxs)
    .where(
      and(eq(addressScanInternalTxs.chainId, chainId), eq(addressScanInternalTxs.address, address)),
    );

const seedFinding = async (chainId: number, address: string, txHash: `0x${string}`) => {
  await db.insert(addressScanFindings).values({ chainId, address, txHash, blockNumber: 3n });
};

const seedInternalTx = async (
  chainId: number,
  address: `0x${string}`,
  txHash: `0x${string}`,
) => {
  await db.insert(addressScanInternalTxs).values({
    chainId,
    address,
    txHash,
    tracePath: '0',
    blockNumber: 3n,
    transactionIndex: 0,
    fromAddress: address,
    toAddress: address,
    value: 1n,
    callType: 'call',
    reverted: false,
    blockTimestamp: new Date('2026-01-01T00:00:00.000Z'),
  });
};

const seedJob = async (chainId: number, address: string, toBlock: bigint) => {
  await db.insert(addressScanJobs).values({
    chainId,
    address,
    fromBlock: 0n,
    toBlock,
    cursorBlock: toBlock,
    status: 'complete',
    txsFound: 1,
    updatedAt: new Date(),
  });
};

describe('AddressScanService.deleteScanJob — one transaction', () => {
  it('rolls the findings/internal-tx deletes back when the job delete fails', async () => {
    const chainId = 61;
    const address = uniqueAddress();
    const txHash = hashOf('11');
    await seedJob(chainId, address, 100n);
    await seedFinding(chainId, address, txHash);
    await seedInternalTx(chainId, address, txHash);
    mocks.client = zeroClient();

    await withHiddenTable('address_scan_jobs', 'address_scan_jobs_hidden', async () => {
      await expect(deleteScanJob(chainId, address)).rejects.toThrow(/address_scan_jobs/);
    });

    // The two deletes that already ran inside the group are undone.
    expect(await getFindings(chainId, address)).toHaveLength(1);
    expect(await getInternalTxs(chainId, address)).toHaveLength(1);
    // And the row itself is intact (after the rename-back).
    expect((await getJob(chainId, address))?.status).toBe('complete');

    // Not poisoned: the same delete succeeds once the table is back.
    await deleteScanJob(chainId, address);
    expect(await getFindings(chainId, address)).toHaveLength(0);
    expect(await getInternalTxs(chainId, address)).toHaveLength(0);
    expect(await getJob(chainId, address)).toBeNull();
  });
});

describe('AddressScanService.createOrReplaceScanJob — force-replace is one transaction', () => {
  it('rolls the findings reset back when the reset group fails, leaving the old job untouched', async () => {
    const chainId = 62;
    const address = uniqueAddress();
    const txHash = hashOf('22');
    await seedJob(chainId, address, 100n);
    await seedFinding(chainId, address, txHash);
    await seedInternalTx(chainId, address, txHash);
    mocks.client = zeroClient();

    await withHiddenTable('address_scan_internal_txs', 'address_scan_internal_txs_hidden', async () => {
      // force-replace: delete findings → delete internal txs (fails) → upsert.
      await expect(
        createOrReplaceScanJob(chainId, address, {
          fromBlock: 0,
          toBlock: 200,
          force: true,
          includeTraces: false,
        }),
      ).rejects.toThrow(/address_scan_internal_txs/);
    });

    // The findings delete rolled back and the old row was never rewritten.
    expect(await getFindings(chainId, address)).toHaveLength(1);
    expect(await getInternalTxs(chainId, address)).toHaveLength(1);
    const job = await getJob(chainId, address);
    expect(job?.toBlock).toBe(100n);
    expect(job?.status).toBe('complete');

    // With every table back, the same replace goes through and resets.
    const replaced = await createOrReplaceScanJob(chainId, address, {
      fromBlock: 0,
      toBlock: 200,
      force: true,
      includeTraces: false,
    });
    expect(replaced.ok).toBe(true);
    if (!replaced.ok || replaced.result.outcome !== 'created') throw new Error('not created');
    expect(replaced.result.job.toBlock).toBe(200n);
    expect(await getFindings(chainId, address)).toHaveLength(0);
    await replaced.result.started;
  });
});

describe('ChainCacheService.clearChainCachedData — indexed side is one transaction', () => {
  it('rolls the indexed-side deletes back when a later pair fails, then clears on retry', async () => {
    const chainId = 7070;
    const address = uniqueAddress();
    const txHash = hashOf('33');
    await seedJob(chainId, address, 50n);
    await seedFinding(chainId, address, txHash);
    await db.insert(contractEvents).values({
      chainId,
      contractAddress: address,
      blockNumber: 5n,
      transactionHash: txHash,
      logIndex: 0,
    });

    const findEvent = async () =>
      db.select().from(contractEvents).where(eq(contractEvents.chainId, chainId));

    await withHiddenTable('address_scan_jobs', 'address_scan_jobs_hidden', async () => {
      // Pairs for events → findings → internal txs → ranges run, then the
      // scan-job count fails.
      await expect(chainCacheService.clearChainCachedData(chainId)).rejects.toThrow(
        /address_scan_jobs/,
      );
    });

    // Everything the transaction already deleted is restored.
    expect(await findEvent()).toHaveLength(1);
    expect(await getFindings(chainId, address)).toHaveLength(1);
    expect(await getJob(chainId, address)).not.toBeNull();

    const cleared = await chainCacheService.clearChainCachedData(chainId);
    expect(cleared.indexed).toEqual({
      events: 1,
      ranges: 0,
      scans: 1,
      scanFindings: 1,
      scanInternalTxs: 0,
    });
    expect(await findEvent()).toHaveLength(0);
    expect(await getFindings(chainId, address)).toHaveLength(0);
    expect(await getJob(chainId, address)).toBeNull();
  });
});
