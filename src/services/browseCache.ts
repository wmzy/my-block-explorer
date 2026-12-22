import { and, count, desc, eq, lt } from 'drizzle-orm';
import { db, sqlCountTotal } from '../database/init';
import { blocks, transactions } from '../database/schema';
import { createLogger } from '../server/logger';

const logger = createLogger('browse-cache');

type BrowseCacheExecutor = Pick<typeof db, 'select' | 'delete'>;

export const MAX_CACHED_BLOCKS_PER_CHAIN = 20_000;
export const MAX_CACHED_TRANSACTIONS_PER_CHAIN = 50_000;

const PRUNE_EVERY_WRITES = 128;

const writesSincePrune = new Map<number, number>();

const pruneChain = async (chainId: number): Promise<void> => {
  const blockCutoffRows = await db
    .select({ number: blocks.number })
    .from(blocks)
    .where(eq(blocks.chainId, chainId))
    .orderBy(desc(blocks.number))
    .limit(1)
    .offset(MAX_CACHED_BLOCKS_PER_CHAIN);
  const blockCutoff = blockCutoffRows[0]?.number;
  if (blockCutoff !== undefined) {
    await db
      .delete(blocks)
      .where(and(eq(blocks.chainId, chainId), lt(blocks.number, blockCutoff)));
  }

  const txCutoffRows = await db
    .select({ blockNumber: transactions.blockNumber })
    .from(transactions)
    .where(eq(transactions.chainId, chainId))
    .orderBy(desc(transactions.blockNumber))
    .limit(1)
    .offset(MAX_CACHED_TRANSACTIONS_PER_CHAIN);
  const txCutoff = txCutoffRows[0]?.blockNumber;
  if (txCutoff !== undefined && txCutoff !== null) {
    await db
      .delete(transactions)
      .where(
        and(eq(transactions.chainId, chainId), lt(transactions.blockNumber, txCutoff)),
      );
  }
};

export function maybePruneBrowseCache(chainId: number): void {
  const next = (writesSincePrune.get(chainId) ?? 0) + 1;
  if (next < PRUNE_EVERY_WRITES) {
    writesSincePrune.set(chainId, next);
    return;
  }
  writesSincePrune.set(chainId, 0);
  void pruneChain(chainId).catch(error => {
    logger.warn({ err: error, chainId }, 'Browse-cache prune failed');
  });
}

async function browseCacheCounts(
  chainId: number,
  executor: BrowseCacheExecutor = db,
): Promise<{ blocks: number; transactions: number }> {
  const blockRows = await executor
    .select({ value: count() })
    .from(blocks)
    .where(eq(blocks.chainId, chainId));
  const txRows = await executor
    .select({ value: count() })
    .from(transactions)
    .where(eq(transactions.chainId, chainId));
  return { blocks: sqlCountTotal(blockRows), transactions: sqlCountTotal(txRows) };
}

type ClearedBrowseCacheCounts = { blocks: number; transactions: number };

export async function clearBrowseCache(
  chainId: number,
  executor: BrowseCacheExecutor = db,
): Promise<ClearedBrowseCacheCounts> {
  const before = await browseCacheCounts(chainId, executor);
  await executor.delete(blocks).where(eq(blocks.chainId, chainId));
  await executor.delete(transactions).where(eq(transactions.chainId, chainId));
  writesSincePrune.delete(chainId);
  return before;
}
