import { and, count, desc, eq } from 'drizzle-orm';
import { db, sqlCountTotal } from '../../database/init';
import { addressScanInternalTxs, type AddressScanFindingRecord } from '../../database/schema';
import { rpcManager } from '../RpcManager';
import type { DiscoveredTransaction } from '../AddressService';
import { selectorOf } from '../../util/txDecode';
import { toIsoTimestamp } from '../../util/dbTime';
import { createTtlLruCache } from '../../util/ttlLruCache';
import { createLogger } from '../../server/logger';

const logger = createLogger('address-scan-service');

const hydratedTransactions = createTtlLruCache<DiscoveredTransaction>({
  ttlMs: Number.POSITIVE_INFINITY,
  maxEntries: 1000,
});

export const rememberHydratedTransactions = (txs: readonly DiscoveredTransaction[]): void => {
  for (const tx of txs) {
    hydratedTransactions.set(tx.hash.toLowerCase(), tx);
  }
};

export const clearHydratedTransactionCache = (): void => {
  hydratedTransactions.clear();
};

export const hydrateFindings = async (
  chainId: number,
  address: string,
  findings: readonly AddressScanFindingRecord[],
): Promise<DiscoveredTransaction[]> => {
  if (findings.length === 0) return [];
  const client = await rpcManager.getClient(chainId);
  const out: DiscoveredTransaction[] = [];
  let cacheMisses = 0;
  for (const finding of findings) {
    const key = finding.txHash.toLowerCase();
    const cached = hydratedTransactions.get(key);
    if (cached) {
      out.push(cached);
      continue;
    }
    cacheMisses++;
    const tx = await client.getTransaction({ hash: key as `0x${string}` });
    const block = await client.getBlock({ blockNumber: tx.blockNumber });
    const hydrated: DiscoveredTransaction = {
      hash: tx.hash,
      blockNumber: tx.blockNumber ?? BigInt(finding.blockNumber),
      fromAddress: tx.from,
      toAddress: tx.to ?? '',
      value: tx.value.toString(),
      timestamp: new Date(Number(block.timestamp) * 1000).toISOString(),
      selector: tx.to == null ? null : selectorOf(tx.input),
    };
    rememberHydratedTransactions([hydrated]);
    out.push(hydrated);
  }
  logger.debug(
    { chainId, address, findings: findings.length, cacheMisses },
    'Hydrated deep-scan findings',
  );
  return out;
};

type InternalTransactionDto = {
  transactionHash: `0x${string}`;
  blockNumber: number;
  from: string;
  to: string;
  value: string;
  callType: string;
  reverted: boolean;
  tracePath: string;
  timestamp: string;
};

type InternalTransactionsPage = {
  transactions: InternalTransactionDto[];
  total: number;
  offset: number;
  limit: number;
};

export const listInternalTransactions = async (
  chainId: number,
  address: string,
  pagination: { offset: number; limit: number },
): Promise<InternalTransactionsPage> => {
  const where = and(
    eq(addressScanInternalTxs.chainId, chainId),
    eq(addressScanInternalTxs.address, address.toLowerCase()),
  );
  const rows = await db
    .select()
    .from(addressScanInternalTxs)
    .where(where)
    .orderBy(
      desc(addressScanInternalTxs.blockNumber),
      desc(addressScanInternalTxs.transactionIndex),
    )
    .limit(pagination.limit)
    .offset(pagination.offset);
  const countRows = await db
    .select({ value: count() })
    .from(addressScanInternalTxs)
    .where(where);
  return {
    transactions: rows.map(row => ({
      transactionHash: row.txHash,
      blockNumber: Number(row.blockNumber),
      from: row.fromAddress,
      to: row.toAddress,
      value: row.value.toString(),
      callType: row.callType,
      reverted: row.reverted,
      tracePath: row.tracePath,
      timestamp: toIsoTimestamp(row.blockTimestamp) ?? new Date(0).toISOString(),
    })),
    total: sqlCountTotal(countRows),
    offset: pagination.offset,
    limit: pagination.limit,
  };
};
