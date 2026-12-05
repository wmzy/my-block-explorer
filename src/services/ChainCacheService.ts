// Chain-scoped data clearing for dev-chain resets (PM-review P0):
// anvil/hardhat `reset` keeps the chain id but rewinds the head, so every
// row this explorer holds for that id may now describe a chain that no
// longer exists at those heights. This service drops the chain's cache AND
// its locally built index for ONE chain and reports honest, counted numbers
// per family — never a fabricated count.
//
// Scope: contract sources, storage layouts, the browse cache (blocks,
// transactions) and the indexed-event/deep-scan side (events, ranges,
// scan jobs, findings, internal txs). Labels, watches, custom chains and
// RPC configs are user-owned configuration, not chain data, and stay.
//
// An in-flight walk for the chain is not aborted by the delete: its cursor
// row is gone, so its status-guarded checkpoint writes become no-ops, but a
// batch it already fetched can still land. The reset gesture is expected
// when the explorer is idle; the startup reconciliation cleans stranded
// rows on the next boot regardless.
import { count, eq } from 'drizzle-orm';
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

/** Indexed rows built up for this chain, exactly as counted before delete. */
export type ClearedChainIndexedCounts = {
  events: number;
  ranges: number;
  scans: number;
  scanFindings: number;
  scanInternalTxs: number;
};

/** Rows removed per family, exactly as counted before each delete. */
export type ClearedChainCacheCounts = {
  contractSources: number;
  storageLayouts: number;
  blocks: number;
  transactions: number;
  indexed: ClearedChainIndexedCounts;
};

export class ChainCacheService {
  /**
   * Delete this chain's cached and indexed rows. Each table is counted
   * immediately before its delete, so the reported number is the set of
   * rows that existed at deletion time (the local DuckDB is single-writer,
   * so no concurrent writer can skew the pair). The cache rows refetch on
   * demand; the index rows rebuild only by re-indexing/re-scanning, which
   * is exactly what a reset chain needs.
   */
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

      // The browse cache is chain-scoped too: after a dev-chain reset the
      // cached block/tx rows at those numbers/hashes describe the old chain.
      const browseCache = await clearBrowseCache(chainId);

      // Indexed side, children first (no FKs, but the order keeps a failed
      // delete from leaving orphans whose parents are already gone).
      const eventCountRows = await db
        .select({ value: count() })
        .from(contractEvents)
        .where(eq(contractEvents.chainId, chainId));
      const eventsCleared = sqlCountTotal(eventCountRows);
      await db.delete(contractEvents).where(eq(contractEvents.chainId, chainId));

      const findingCountRows = await db
        .select({ value: count() })
        .from(addressScanFindings)
        .where(eq(addressScanFindings.chainId, chainId));
      const scanFindingsCleared = sqlCountTotal(findingCountRows);
      await db.delete(addressScanFindings).where(eq(addressScanFindings.chainId, chainId));

      const internalTxCountRows = await db
        .select({ value: count() })
        .from(addressScanInternalTxs)
        .where(eq(addressScanInternalTxs.chainId, chainId));
      const scanInternalTxsCleared = sqlCountTotal(internalTxCountRows);
      await db.delete(addressScanInternalTxs).where(eq(addressScanInternalTxs.chainId, chainId));

      const rangeCountRows = await db
        .select({ value: count() })
        .from(indexingRanges)
        .where(eq(indexingRanges.chainId, chainId));
      const rangesCleared = sqlCountTotal(rangeCountRows);
      await db.delete(indexingRanges).where(eq(indexingRanges.chainId, chainId));

      const scanCountRows = await db
        .select({ value: count() })
        .from(addressScanJobs)
        .where(eq(addressScanJobs.chainId, chainId));
      const scansCleared = sqlCountTotal(scanCountRows);
      await db.delete(addressScanJobs).where(eq(addressScanJobs.chainId, chainId));

      logger.info(
        {
          chainId,
          contractSources: contractSourcesCleared,
          storageLayouts: storageLayoutsCleared,
          blocks: browseCache.blocks,
          transactions: browseCache.transactions,
          events: eventsCleared,
          ranges: rangesCleared,
          scans: scansCleared,
          scanFindings: scanFindingsCleared,
          scanInternalTxs: scanInternalTxsCleared,
        },
        'Cleared chain-scoped caches and index',
      );

      return {
        contractSources: contractSourcesCleared,
        storageLayouts: storageLayoutsCleared,
        blocks: browseCache.blocks,
        transactions: browseCache.transactions,
        indexed: {
          events: eventsCleared,
          ranges: rangesCleared,
          scans: scansCleared,
          scanFindings: scanFindingsCleared,
          scanInternalTxs: scanInternalTxsCleared,
        },
      };
    } catch (error) {
      logger.error({ err: error, chainId }, 'Failed to clear chain-scoped data');
      throw error;
    }
  }
}

export const chainCacheService = new ChainCacheService();
