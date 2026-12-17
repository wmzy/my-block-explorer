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

// The handle a chain-scoped write group runs on. DuckDB transactions are
// per-connection: a statement issued on the module-level `db` inside a
// db.transaction callback executes OUTSIDE the transaction.
type ChainWriteHandle = Pick<typeof db, 'select' | 'delete'>;

// Count immediately before the delete, on the handle the group runs on, so
// the reported number is the set of rows that existed at deletion time (the
// local DuckDB is single-writer, so no concurrent writer can skew the pair).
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

      // Indexed side, children first (no FKs, but the order keeps a failed
      // delete from leaving orphans whose parents are already gone). ONE
      // transaction: a failure part-way must not leave some indexed tables
      // cleared and others intact (e.g. scan jobs gone, their findings
      // kept), and the reported counts describe one consistent state. DB
      // statements only inside — never an RPC call (DuckDB single-writer).
      const { browseCache, ...indexed } = await db.transaction(async tx => {
        // The browse cache is chain-scoped too: after a dev-chain reset the
        // cached block/tx rows at those numbers/hashes describe the old chain.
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
