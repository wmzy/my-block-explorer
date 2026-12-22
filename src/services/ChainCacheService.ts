import { count, eq } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import { db, sqlCountTotal } from '../database/init';
import {
  addressScanFindings,
  addressScanInternalTxs,
  addressScanJobs,
  contractEvents,
  contractSources,
  indexingRanges,
  storageLayouts,
} from '../database/schema';
import { clearBrowseCache } from './browseCache';
import { createLogger } from '../server/logger';

const logger = createLogger('chain-cache-service');

type ChainWriteHandle = Pick<typeof db, 'select' | 'delete'>;

const countAndDeleteChainTable = async (
  executor: ChainWriteHandle,
  table: PgTable & { chainId: PgColumn },
  chainId: number,
): Promise<number> => {
  const rows = await executor
    .select({ value: count() })
    .from(table)
    .where(eq(table.chainId, chainId));
  const cleared = sqlCountTotal(rows);
  await executor.delete(table).where(eq(table.chainId, chainId));
  return cleared;
};

type ClearedChainIndexedCounts = {
  events: number;
  ranges: number;
  scans: number;
  scanFindings: number;
  scanInternalTxs: number;
};

type ClearedChainCacheCounts = {
  contractSources: number;
  storageLayouts: number;
  blocks: number;
  transactions: number;
  indexed: ClearedChainIndexedCounts;
};

class ChainCacheService {
  async clearChainCachedData(chainId: number): Promise<ClearedChainCacheCounts> {
    try {
      const sourceCountRows = await db
        .select({ value: count() })
        .from(contractSources)
        .where(eq(contractSources.chainId, chainId));
      const contractSourcesCleared = sqlCountTotal(sourceCountRows);
      await db.delete(contractSources).where(eq(contractSources.chainId, chainId));

      const layoutCountRows = await db
        .select({ value: count() })
        .from(storageLayouts)
        .where(eq(storageLayouts.chainId, chainId));
      const storageLayoutsCleared = sqlCountTotal(layoutCountRows);
      await db.delete(storageLayouts).where(eq(storageLayouts.chainId, chainId));

      const { browseCache, ...indexed } = await db.transaction(async tx => {
        const browseCache = await clearBrowseCache(chainId, tx);
        const events = await countAndDeleteChainTable(tx, contractEvents, chainId);
        const scanFindings = await countAndDeleteChainTable(tx, addressScanFindings, chainId);
        const scanInternalTxs = await countAndDeleteChainTable(
          tx,
          addressScanInternalTxs,
          chainId,
        );
        const ranges = await countAndDeleteChainTable(tx, indexingRanges, chainId);
        const scans = await countAndDeleteChainTable(tx, addressScanJobs, chainId);
        return { browseCache, events, ranges, scans, scanFindings, scanInternalTxs };
      });

      logger.info(
        {
          chainId,
          contractSources: contractSourcesCleared,
          storageLayouts: storageLayoutsCleared,
          blocks: browseCache.blocks,
          transactions: browseCache.transactions,
          ...indexed,
        },
        'Cleared chain-scoped caches and index',
      );

      return {
        contractSources: contractSourcesCleared,
        storageLayouts: storageLayoutsCleared,
        blocks: browseCache.blocks,
        transactions: browseCache.transactions,
        indexed,
      };
    } catch (error) {
      logger.error({ err: error, chainId }, 'Failed to clear chain-scoped data');
      throw error;
    }
  }
}

export const chainCacheService = new ChainCacheService();
