import { and, count, desc, eq } from 'drizzle-orm';
import { db, sqlCountTotal } from '../../database/init';
import { addressScanInternalTxs, type AddressScanFindingRecord } from '../../database/schema';
import { rpcManager } from '../RpcManager';
// Reuses the heuristic discovery's own primitives — never a reimplementation.
import type { DiscoveredTransaction } from '../AddressService';
import { selectorOf } from '../../util/txDecode';
// DuckDB datetime rows reach the DTO layer as naive-UTC strings on raw
// read paths — dbTime is the one offset-aware parser.
import { toIsoTimestamp } from '../../util/dbTime';
// The same TTL+LRU core the other scan services use for their response
// caches; here with a never-expiring TTL (envelopes are immutable).
import { createTtlLruCache } from '../../util/ttlLruCache';
import { createLogger } from '../../server/logger';

const logger = createLogger('address-scan-service');

// ============================================
// Findings hydration (read path)
// ============================================

// Transaction envelopes are immutable, so a hydrated finding serves
// forever — the infinite TTL never expires (`now() > Infinity` is false)
// and the LRU only bounds memory. The walk pre-populates this cache as it
// scans change blocks; read-time misses fill via RPC once.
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

/**
 * Hydrate persisted finding rows (hash + block number only, per the
 * pinned storage contract) into full DiscoveredTransaction envelopes via
 * immutable RPC data, serving from the LRU where possible. Throws on
 * provider failure — callers degrade gracefully rather than serve
 * fabricated fields.
 */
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
      // Same selector derivation as scanBlockForAddressTransactions: a
      // creation's input is init code, never a selector (viem types tx.to
      // as 0x-string | null — null is the creation case).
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

// ============================================
// Internal transactions (read path)
// ============================================

/** One recorded internal call — the pinned GET internal-transactions row. */
export type InternalTransactionDto = {
  transactionHash: `0x${string}`;
  blockNumber: number;
  from: string;
  to: string;
  /** Exact wei, decimal string (bigint-exact across JSON). */
  value: string;
  /** call/callcode/delegatecall/staticcall, lowercase. */
  callType: string;
  reverted: boolean;
  /** Depth-joined child-index path from the traced root ('0', '0.1', ...). */
  tracePath: string;
  /** ISO-8601 UTC. */
  timestamp: string;
};

export type InternalTransactionsPage = {
  transactions: InternalTransactionDto[];
  total: number;
  offset: number;
  limit: number;
};

/**
 * Recorded internal transactions for the address, newest-first
 * (blockNumber desc, then transactionIndex desc — both stored on the
 * row for exactly this ordering). An unknown address, or one whose walk
 * never opted into tracing, is NOT an error: empty list, total 0.
 */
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
      // Naive-UTC string → ISO via dbTime (never machine-local); epoch
      // only keeps the mapping total — the column is notNull.
      timestamp: toIsoTimestamp(row.blockTimestamp) ?? new Date(0).toISOString(),
    })),
    total: sqlCountTotal(countRows),
    offset: pagination.offset,
    limit: pagination.limit,
  };
};
