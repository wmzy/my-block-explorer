import { and, eq, lte, or, sql } from 'drizzle-orm';
import { db } from '../../database/init';
import { contractEvents } from '../../database/schema';
import { rpcManager } from '../RpcManager';
import { TransactionReceiptNotFoundError } from 'viem';
import { createLogger } from '../../server/logger';

const logger = createLogger('event-indexing-service');

export const REORG_RECONCILE_ROW_CAP = 500;

type ReorgReconciliationResult = {
  inspected: number;
  deleted: number;
  promoted: number;
};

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

const unfinalizedPredicate = sql`coalesce(${contractEvents.isFinalized}, false) = false`;

export const reconcileReorgedEvents = async (
  chainId: number,
  contractAddress: `0x${string}`,
): Promise<ReorgReconciliationResult> => {
  const finalizedBlockNumber = await fetchFinalizedBlockNumber(chainId);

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
        vanished.push(
          ...rows.map(r => ({ transactionHash: r.transactionHash, logIndex: r.logIndex })),
        );
      } else {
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
