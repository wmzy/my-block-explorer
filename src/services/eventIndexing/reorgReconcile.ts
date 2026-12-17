import { and, eq, lte, or, sql } from 'drizzle-orm';
import { db } from '../../database/init';
import { contractEvents } from '../../database/schema';
import { rpcManager } from '../RpcManager';
import { TransactionReceiptNotFoundError } from 'viem';
// Relative path on purpose: vite.config.ts bundles the api-app backend graph
// with esbuild, which does not resolve the '@/' alias for runtime imports.
import { createLogger } from '../../server/logger';

const logger = createLogger('event-indexing-service');

// ============================================
// Reorg reconciliation
// ============================================

// Cap on rows verified per pass: a large unfinalized backlog must not stall
// the indexing job loop (or startup) behind unbounded receipt fetches. Later
// passes drain the remainder oldest-first.
export const REORG_RECONCILE_ROW_CAP = 500;

export type ReorgReconciliationResult = {
  // Rows picked up this pass (bounded by REORG_RECONCILE_ROW_CAP)
  inspected: number;
  // Rows whose log no longer exists on chain (reorged out) and was deleted
  deleted: number;
  // Rows whose log was receipt-verified and promoted to isFinalized = true
  promoted: number;
};

// Current finalized head. Falls back to latest - 64 (two finality epochs)
// when a node does not serve the 'finalized' tag — the same estimate the
// indexing loop uses. Receipt verification, not the head estimate, is
// authoritative for promotion, so an approximate head only changes which
// rows get checked.
export const fetchFinalizedBlockNumber = async (chainId: number): Promise<bigint> => {
  const client = await rpcManager.getClient(chainId);
  try {
    const block = await client.getBlock({ blockTag: 'finalized' });
    return block.number;
  } catch {
    const latestBlock = await client.getBlockNumber();
    return latestBlock - 64n;
  }
};

// Unfinalized predicate shared by the reconciliation queries: the adapter
// rewrites drizzle's column DEFAULT to NULL on insert, so rows written
// without an explicit value carry NULL — treat them as not-yet-finalized.
const unfinalizedPredicate = sql`coalesce(${contractEvents.isFinalized}, false) = false`;

/**
 * Reconcile a contract's unfinalized rows that sit at or below the current
 * finalized head. Rows indexed before their blocks finalized can be orphaned
 * by a reorg: for each row, verify the transaction receipt still exists and
 * still carries that log (txHash + logIndex). Vanished rows are deleted and
 * logged with their tx hashes; verified rows are promoted to
 * isFinalized = true. A receipt fetch that fails without a definitive
 * not-found answer (e.g. transport error) leaves its rows untouched for a
 * later pass — transient RPC noise must never delete good rows.
 */
export const reconcileReorgedEvents = async (
  chainId: number,
  contractAddress: `0x${string}`,
): Promise<ReorgReconciliationResult> => {
  const finalizedBlockNumber = await fetchFinalizedBlockNumber(chainId);

  // Oldest first so a backlog drains in order and the cap bounds RPC work.
  const pending = await db
    .select()
    .from(contractEvents)
    .where(
      and(
        eq(contractEvents.chainId, chainId),
        eq(contractEvents.contractAddress, contractAddress),
        unfinalizedPredicate,
        lte(contractEvents.blockNumber, finalizedBlockNumber),
      ),
    )
    .orderBy(contractEvents.blockNumber)
    .limit(REORG_RECONCILE_ROW_CAP);

  if (pending.length === 0) return { inspected: 0, deleted: 0, promoted: 0 };

  const client = await rpcManager.getClient(chainId);

  // One receipt covers every row of a transaction; group before fetching.
  const rowsByTxHash = new Map<`0x${string}`, typeof pending>();
  for (const row of pending) {
    const rows = rowsByTxHash.get(row.transactionHash);
    if (rows) rows.push(row);
    else rowsByTxHash.set(row.transactionHash, [row]);
  }

  const vanished: Array<{ transactionHash: `0x${string}`; logIndex: number }> = [];
  const survived: Array<{ transactionHash: `0x${string}`; logIndex: number }> = [];

  for (const [txHash, rows] of rowsByTxHash) {
    let logIndexes: Set<number>;
    try {
      const receipt = await client.getTransactionReceipt({ hash: txHash });
      logIndexes = new Set(receipt.logs.map(log => log.logIndex));
    } catch (err) {
      if (err instanceof TransactionReceiptNotFoundError) {
        // The node answered: the transaction no longer exists. Every row of
        // it was reorged out.
        vanished.push(
          ...rows.map(r => ({ transactionHash: r.transactionHash, logIndex: r.logIndex })),
        );
      } else {
        // Inconclusive: leave the rows unfinalized for a later pass.
        logger.warn(
          { chainId, contractAddress, txHash, err },
          'Receipt fetch failed during reorg reconciliation; rows left unfinalized',
        );
      }
      continue;
    }
    for (const row of rows) {
      if (logIndexes.has(row.logIndex)) {
        survived.push({ transactionHash: row.transactionHash, logIndex: row.logIndex });
      } else {
        vanished.push({ transactionHash: row.transactionHash, logIndex: row.logIndex });
      }
    }
  }

  const rowKey = (r: { transactionHash: `0x${string}`; logIndex: number }) =>
    and(
      eq(contractEvents.transactionHash, r.transactionHash),
      eq(contractEvents.logIndex, r.logIndex),
    );

  if (vanished.length > 0) {
    await db
      .delete(contractEvents)
      .where(and(eq(contractEvents.chainId, chainId), or(...vanished.map(rowKey))));
    logger.warn(
      {
        chainId,
        contractAddress,
        deleted: vanished.length,
        transactionHashes: vanished.map(r => r.transactionHash),
      },
      'Reorg reconciliation deleted events whose logs vanished from finalized blocks',
    );
  }

  if (survived.length > 0) {
    await db
      .update(contractEvents)
      .set({ isFinalized: true })
      .where(and(eq(contractEvents.chainId, chainId), or(...survived.map(rowKey))));
  }

  return { inspected: pending.length, deleted: vanished.length, promoted: survived.length };
};

/**
 * Sweep every contract that has unfinalized rows through
 * reconcileReorgedEvents. Per-contract failures are logged and skipped so one
 * unreachable chain cannot block the rest.
 */
export const reconcileAllReorgedEvents = async (): Promise<void> => {
  const pairs = await db
    .select({
      chainId: contractEvents.chainId,
      contractAddress: contractEvents.contractAddress,
    })
    .from(contractEvents)
    .where(unfinalizedPredicate)
    .groupBy(contractEvents.chainId, contractEvents.contractAddress);

  for (const { chainId, contractAddress } of pairs) {
    try {
      await reconcileReorgedEvents(chainId, contractAddress);
    } catch (err) {
      logger.warn({ err, chainId, contractAddress }, 'Reorg reconciliation pass failed');
    }
  }
};
