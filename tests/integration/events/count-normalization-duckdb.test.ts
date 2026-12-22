import { describe, it, expect, beforeEach, vi } from 'vitest';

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

vi.mock('@/services/RpcManager', () => ({
  rpcManager: {
    getClient: async () => ({ getBlockNumber: async () => 5000n }),
  },
}));

import { eq } from 'drizzle-orm';
import { db } from '@/database/drizzle';
import { contractEvents } from '@/database/schema';
import { getEventStatistics, getIndexingStatus } from '@/services/EventIndexingService';

const CHAIN_ID = 1;
const ADDRESS = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

let txCounter = 0;
const nextTxHash = (): `0x${string}` => `0x${txCounter.toString(16).padStart(64, '0')}`;

const insertEvent = async (eventName: string): Promise<void> => {
  txCounter += 1;
  await db.insert(contractEvents).values({
    chainId: CHAIN_ID,
    contractAddress: ADDRESS,
    blockNumber: 1000n,
    transactionHash: nextTxHash(),
    logIndex: 0,
    eventName,
    eventSignature: '0x1111',
    decodedArgs: '{}',
    topic0: '0x1111',
  });
};

beforeEach(async () => {
  await db.delete(contractEvents).where(eq(contractEvents.chainId, CHAIN_ID));
  txCounter = 0;
});

describe('event statistics counts are numbers (real DuckDB driver)', () => {
  it('getEventStatistics returns numeric totalEvents and eventsByType counts', async () => {
    await insertEvent('Transfer');
    await insertEvent('Transfer');
    await insertEvent('Approval');

    const stats = await getEventStatistics(CHAIN_ID, ADDRESS);

    expect(stats.totalEvents).toBe(3);
    expect(typeof stats.totalEvents).toBe('number');
    expect(stats.eventsByType).toEqual({ Transfer: 2, Approval: 1 });
    expect(typeof stats.eventsByType.Transfer).toBe('number');
    expect(typeof stats.eventsByType.Approval).toBe('number');
  });

  it('getIndexingStatus returns a numeric totalEventsIndexed', async () => {
    await insertEvent('Transfer');
    await insertEvent('Transfer');

    const status = await getIndexingStatus(CHAIN_ID, ADDRESS);

    expect(status.totalEventsIndexed).toBe(2);
    expect(typeof status.totalEventsIndexed).toBe('number');
  });
});
