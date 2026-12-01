// Adapter column-type contract, through the REAL DuckDB adapter and
// drizzle (the same path production reads/writes use). The adapter is the
// riskiest hand-written component in the repo: it converts driver value
// objects and date shapes on the way out, and stringifies bigints on the
// way in. These assertions pin the round-trip for every column family the
// schema actually uses.
import { describe, it, expect } from 'vitest';
import { eq } from 'drizzle-orm';

import { db } from '@/database/init';
import {
  addressLabels,
  blocks,
  providerLimitsByKind,
  storageLayouts,
} from '@/database/schema';

const CHAIN = 900_001;
const ADDRESS = '0x1111111111111111111111111111111111111111';
const BLOCK_HASH: `0x${string}` = `0x${'ab'.repeat(32)}`;

const cleanup = async () => {
  await db.delete(addressLabels).where(eq(addressLabels.chainId, CHAIN));
  await db.delete(storageLayouts).where(eq(storageLayouts.chainId, CHAIN));
  await db.delete(providerLimitsByKind).where(eq(providerLimitsByKind.chainId, CHAIN));
  await db.delete(blocks).where(eq(blocks.chainId, CHAIN));
};

describe('DuckDB adapter column-type round-trip', () => {
  it('preserves bignum / integer / varchar / text / boolean / datetime / seconds-timestamp', async () => {
    await cleanup();
    try {
      await db.insert(providerLimitsByKind).values({
        chainId: CHAIN,
        kind: 'getLogs',
        maxSpan: 12_345n,
        updatedAt: new Date('2026-01-01T00:00:00Z'),
      });
      await db.insert(addressLabels).values({
        chainId: CHAIN,
        address: ADDRESS,
        label: 'contract-note',
        note: null,
        source: 'user',
        createdAt: new Date('2026-01-01T00:00:00Z'),
        updatedAt: new Date('2026-01-01T00:00:00Z'),
      });
      await db.insert(storageLayouts).values({
        chainId: CHAIN,
        address: ADDRESS,
        layout: '{"storage":[]}',
        source: 'evmole',
        isProxy: true,
        createdAt: new Date('2026-01-01T00:00:00Z'),
        updatedAt: new Date('2026-01-01T00:00:00Z'),
      });
      await db.insert(blocks).values({
        chainId: CHAIN,
        number: 42n,
        hash: BLOCK_HASH,
        timestamp: 1_759_324_823,
        transactionCount: 0,
        gasUsed: 0n,
        indexedAt: new Date('2026-01-01T00:00:00Z'),
      });

      const [limit] = await db
        .select()
        .from(providerLimitsByKind)
        .where(eq(providerLimitsByKind.chainId, CHAIN));
      expect(typeof limit.maxSpan).toBe('bigint');
      expect(limit.maxSpan).toBe(12_345n);
      expect(limit.kind).toBe('getLogs');

      const [label] = await db.select().from(addressLabels).where(eq(addressLabels.chainId, CHAIN));
      expect(typeof label.chainId).toBe('number');
      expect(label.label).toBe('contract-note');
      expect(label.note).toBeNull();
      expect(label.source).toBe('user');
      expect(label.createdAt).toBeInstanceOf(Date);
      expect(label.createdAt?.getUTCFullYear()).toBeGreaterThan(2020);

      const [layout] = await db.select().from(storageLayouts).where(eq(storageLayouts.chainId, CHAIN));
      expect(layout.isProxy).toBe(true);
      expect(layout.createdAt).toBeInstanceOf(Date);

      // TIMESTAMP_S column contract: JS data is a SECONDS NUMBER. The
      // adapter normalizes the driver's timestamp object to a UTC Date and
      // `timestamp()`'s fromDriver turns it back into seconds — a local-time
      // misparse or a millisecond mixup moves this value by hours/years.
      const [block] = await db.select().from(blocks).where(eq(blocks.chainId, CHAIN));
      expect(block.number).toBe(42n);
      expect(typeof block.timestamp).toBe('number');
      expect(block.timestamp).toBe(1_759_324_823);
      // 0 is a VALUE on a bignum column, never "absent".
      expect(block.gasUsed).toBe(0n);
    } finally {
      await cleanup();
    }
  });
});
