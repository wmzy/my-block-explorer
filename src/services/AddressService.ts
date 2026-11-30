import { db, indexedAddresses } from '../database/init';
import { eq, and } from 'drizzle-orm';
import { rpcManager } from './RpcManager';
import { contractSourceService } from './ContractSourceService';
import type { Address, PublicClient } from 'viem';
import { selectorOf } from '../utils/txDecode';
import { withOneRetry } from '../utils/rpcReadRetry';
import { errorMessage } from '../utils/errorHandler';
import { createTtlLruCache } from '../utils/ttlLruCache';
import { codeVerdict } from '../utils/address';
import { withTimeout } from '../utils/withTimeout';
import { MAX_WINDOW_BLOCKS } from '../utils/scanLadder';
import { createLogger } from '../server/logger';
import { indexedTxSourceFor } from '../config/indexedSources';
import { fetchIndexedTransactions } from './IndexedTxService';

const logger = createLogger('address-service');

/**
 * Persistent address data types (data that never or rarely changes)
 */
export type PersistentAddressData = {
  isContract: boolean;
  contractCreationTx?: string;
  contractCreationBlock?: number;
  contractCreator?: string;
  contractName?: string;
  verificationStatus?: 'verified' | 'unverified' | 'partial';
  sourceCodeAvailable?: boolean;
  compilerVersion?: string;
  isProxy?: boolean;
  proxyType?: string;
  implementationAddress?: string;
  firstSeenBlock?: number;
  firstSeenTimestamp?: Date;
};

/**
 * Address info type (return type of getAddressInfo)
 *
 * Balance and transaction count are deliberately absent: this payload is
 * the persistent/indexer channel only. Live values come from the realtime
 * RPC channel (services/addressRealTime.ts) — the API previously
 * hard-coded balance '0' / transactionCount 0 here, which no consumer
 * could trust.
 */
export type AddressInfo = PersistentAddressData & {
  chainId: number;
  address: Address;
  lastQueried: Date;
};

export type DiscoveredTransaction = {
  hash: string;
  blockNumber: bigint;
  fromAddress: string;
  toAddress: string;
  value: string;
  timestamp: string;
  // Additive row field (PM-review P2, 2026-09-26): the calldata's 4-byte
  // function selector — '0x' + 8 lowercase hex — or null when the row
  // carries no selector at all (plain value transfer, contract creation
  // whose input is init code, or calldata without a valid 4-byte hex
  // prefix). Optional because rows discovered before this field (legacy
  // cached payloads) carry no key: undefined honestly reads "not
  // carried", and the method filter excludes such rows rather than
  // guessing a match (the logStandard precedent).
  selector?: string | null;
};

// Coverage semantics for getAddressTransactions: discovery is a heuristic
// (binary search over native-balance changes within a capped window), so
// callers need to know how complete any result is.
// - 'complete': reserved for an authoritative indexer channel — the
//   heuristic never emits it
// - 'partial': the heuristic ran, or the nonce shows no outgoing txs while
//   incoming activity stays undetectable; only native-token transfers
//   inside the searched window are visible
// - 'none': nothing could be discovered (zero balance or search failure)
export type AddressTransactionsResult = {
  transactions: DiscoveredTransaction[];
  // Count of DISCOVERED (deduped) transactions — never the RPC nonce,
  // which counts outgoing transactions only.
  total: number;
  method: string;
  coverage: 'complete' | 'partial' | 'none';
  /**
   * Provenance when an opt-in indexed source answered (INDEXER_TX_APIS).
   * Absent for the default RPC heuristic/deep-scan paths.
   */
  source?: { kind: 'indexer'; host: string };
  reason?: 'no-outgoing-transactions' | 'zero-balance' | 'search-failed';
  searchWindowBlocks?: number;
  // Additive opt-in payload (?balanceHistory=1): per-block cumulative
  // discovered-delta points computed from the FULL cached discovery list
  // (never just the served page). Absent unless requested — existing
  // consumers see a byte-identical shape.
  balancePoints?: DiscoveredBalancePoint[];
};

// One step of the discovered balance series. Numeric fields are decimal
// strings so BigInt exactness survives JSON. Timestamps are ISO-8601 UTC
// (the block scan records new Date(blockTimestamp * 1000).toISOString()).
export type DiscoveredBalancePoint = {
  blockNumber: string;
  timestamp: string;
  // Running sum of signed native-value deltas (wei) from the oldest
  // discovered transaction up to and including this one. The leading
  // anchor point carries '0' — the discovered change BEFORE the oldest
  // discovered transaction. The address's ABSOLUTE balance at that point
  // is unknown from this scan (older activity may be undiscovered).
  cumulativeValue: string;
};

/**
 * Cumulative discovered-balance series for one address, computed from a
 * discovered transaction list. Pure: any input ordering is normalized to
 * newest→oldest (stable for same-block entries — intra-block order is
 * discovery order, not consensus index order), then walked oldest→newest
 * accumulating signed native-value deltas (+incoming, −outgoing;
 * self-transfers net 0). The result is chronological (oldest first) and
 * starts with the explicit 0 anchor at the oldest discovered transaction.
 * Token transfers are excluded by construction: discovery scans raw
 * native-value transactions only.
 */
export function computeDiscoveredBalancePoints(
  transactions: readonly DiscoveredTransaction[],
  address: string,
): DiscoveredBalancePoint[] {
  if (transactions.length === 0) return [];
  const lowerAddr = address.toLowerCase();
  const sorted = [...transactions].sort((a, b) =>
    a.blockNumber > b.blockNumber ? -1 : a.blockNumber < b.blockNumber ? 1 : 0,
  );
  const oldest = sorted[sorted.length - 1];
  const points: DiscoveredBalancePoint[] = [
    {
      blockNumber: String(oldest.blockNumber),
      timestamp: oldest.timestamp,
      cumulativeValue: '0',
    },
  ];
  let cumulative = 0n;
  for (let i = sorted.length - 1; i >= 0; i--) {
    const tx = sorted[i];
    let delta = 0n;
    if (tx.fromAddress.toLowerCase() === lowerAddr) delta -= BigInt(tx.value);
    if (tx.toAddress.toLowerCase() === lowerAddr) delta += BigInt(tx.value);
    cumulative += delta;
    points.push({
      blockNumber: String(tx.blockNumber),
      timestamp: tx.timestamp,
      cumulativeValue: cumulative.toString(),
    });
  }
  return points;
}

/**
 * Union of the heuristic discovery list with persisted deep-scan findings:
 * dedup by tx hash (heuristic entry wins — it carries data from the same
 * live scan), sorted by blockNumber descending (stable for same-block
 * entries). Pure: any input ordering is normalized. This is the merge the
 * transactions endpoint applies when a deep-scan job has persisted
 * findings, so `total` is the merged count.
 */
export function mergeDiscoveredTransactions(
  heuristic: readonly DiscoveredTransaction[],
  findings: readonly DiscoveredTransaction[],
): DiscoveredTransaction[] {
  if (findings.length === 0) return [...heuristic];
  const seen = new Set(heuristic.map(tx => tx.hash.toLowerCase()));
  const merged = [...heuristic];
  for (const tx of findings) {
    if (!seen.has(tx.hash.toLowerCase())) {
      seen.add(tx.hash.toLowerCase());
      merged.push(tx);
    }
  }
  merged.sort((a, b) =>
    a.blockNumber > b.blockNumber ? -1 : a.blockNumber < b.blockNumber ? 1 : 0,
  );
  return merged;
}

// Server-side filters for the transactions endpoint (?fromAddress /
// ?toAddress / ?minValue / ?maxValue / ?method). Applied AFTER discovery,
// over the SAME cached discovered list for the current window — a filter
// never triggers a new scan and never widens coverage; it can only narrow
// what the window already discovered. Value bounds are BigInt (wei), never
// Number, so comparisons stay exact past 2^53. The method filter is a
// lowercase selector compared for exact equality: rows without that
// selector — plain transfers and creations (null) and legacy rows that
// carry no selector key at all (undefined) — are excluded, never guessed
// into a match.
export type AddressTxFilters = {
  fromAddress?: string;
  toAddress?: string;
  minValue?: bigint;
  maxValue?: bigint;
  method?: string;
};

// Pure filter application over a discovered list — the unit the
// transactions endpoint applies between the (cached) canonical list and
// request-time pagination. Address matching lowercases both ends
// (mirroring scanBlockForAddressTransactions); value bounds are
// inclusive. A toAddress filter can never match a contract creation's
// null `to` (stored as '') — creation txs stay out of to-filtered views,
// which is the honest reading of the filter. The method filter requires
// the row to carry the exact selector: creation/transfer rows (null) and
// legacy selector-less rows (undefined) never match.
export const applyDiscoveredTxFilters = (
  transactions: readonly DiscoveredTransaction[],
  filters: AddressTxFilters | undefined,
): DiscoveredTransaction[] => {
  if (filters === undefined) return [...transactions];
  const { fromAddress, toAddress, minValue, maxValue, method } = filters;
  if (
    fromAddress === undefined &&
    toAddress === undefined &&
    minValue === undefined &&
    maxValue === undefined &&
    method === undefined
  ) {
    return [...transactions];
  }
  const from = fromAddress?.toLowerCase();
  const to = toAddress?.toLowerCase();
  const methodSelector = method?.toLowerCase();
  return transactions.filter(tx => {
    if (from !== undefined && tx.fromAddress.toLowerCase() !== from) return false;
    if (to !== undefined && tx.toAddress.toLowerCase() !== to) return false;
    if (minValue !== undefined || maxValue !== undefined) {
      const value = BigInt(tx.value);
      if (minValue !== undefined && value < minValue) return false;
      if (maxValue !== undefined && value > maxValue) return false;
    }
    if (methodSelector !== undefined && tx.selector?.toLowerCase() !== methodSelector) {
      return false;
    }
    return true;
  });
};

const SCAN_THRESHOLD = 64n;
const MAX_RPC_CALLS = 200;
const BATCH_CONCURRENCY = 8;
const TX_SEARCH_TIMEOUT_MS = 30_000;

// Discovery budget. Pages are sliced from one canonical result list per
// (chain, address, window), so the discovered list must not depend on
// which page happened to be requested first — the old offset+limit budget
// made consecutive pages disagree.
const DISCOVERY_LIMIT = 200;
// Per-request discovery budget: the slice being served plus a lookahead
// (so hasNext stays honest without an immediate re-search), bounded by the
// hard limit. A flat-200 first page regularly blew the 30s search timeout
// on slow public RPCs for active addresses; paging deeper escalates the
// budget monotonically and replaces the cached list with the wider one.
const DISCOVERY_LOOKAHEAD = 15;
const discoveryBudgetFor = (offset: number, limit: number): number =>
  Math.min(offset + limit + DISCOVERY_LOOKAHEAD, DISCOVERY_LIMIT);
// First-page floor: the address page asks for the tx list (limit=10) and
// the balance history (limit=50) at the same time. Both need the SAME
// canonical discovery; a floor of 50 makes their budgets identical so the
// single-flight below collapses them into one search instead of two
// parallel ~200-call walks against the same (usually fragile) RPC.
const PAGE_ONE_DISCOVERY_FLOOR = 50;
const canonicalDiscoveryBudget = (neededItems: number): number =>
  discoveryBudgetFor(Math.max(neededItems, PAGE_ONE_DISCOVERY_FLOOR), 0);
// Hard clamp for an explicit search-window override (?window=), the
// scanLadder MAX_WINDOW_BLOCKS canonical the route reader and the
// transfer/approval scans share. The txCount-tiered defaults in
// getSearchRange stay far below it.
//
// Deterministic pagination: each request used to re-run the capped search
// (per-block failures silently swallowed), so consecutive pages could
// disagree. A short-lived canonical result per (chain, address, window)
// makes paging stable; the TTL bounds staleness, the LRU bound memory.
const TX_RESULT_TTL_MS = 60_000;
const TX_RESULT_MAX_ENTRIES = 20;

const getSearchRange = (txCount: number): bigint => {
  if (txCount > 100) return 200_000n;
  if (txCount > 10) return 600_000n;
  return 2_500_000n;
};

// Effective search window: the txCount-tiered default unless the caller
// widens it explicitly (?window=). Explicit values clamp to 1..MAX.
const resolveSearchWindow = (txCount: number, requested?: number): bigint => {
  if (requested === undefined) return getSearchRange(txCount);
  const clamped = Math.min(Math.max(Math.trunc(requested), 1), MAX_WINDOW_BLOCKS);
  return BigInt(clamped);
};

// Balance at a block boundary — the shared primitive of BOTH discovery
// paths: the heuristic binary search above and the deep-scan forward walk
// (services/AddressScanService.ts) verify "segment contains no
// balance-changing tx" through equality of two boundary reads.
export const getBalanceAt = async (
  client: PublicClient,
  address: Address,
  blockNumber: bigint,
): Promise<bigint> => client.getBalance({ address, blockNumber });

// Extract the transactions of one already-fetched block that involve the
// target address (lowercase compare on both ends). Shared by the
// heuristic's scanBlocksForAddress and the deep-scan walk's per-change
// block scan so the two paths can never disagree on what counts as a hit.
export const scanBlockForAddressTransactions = (
  block: {
    number?: bigint | null;
    timestamp: bigint;
    transactions: readonly (
      | string
      | {
        hash: string;
        from: string;
        to?: string | null;
        value: bigint;
        // viem's full transaction shape carries the calldata; optional so
        // hand-built test blocks (and legacy fixtures) keep compiling.
        input?: string | null;
      }
    )[];
  },
  address: Address,
): DiscoveredTransaction[] => {
  const lowerAddr = address.toLowerCase();
  const results: DiscoveredTransaction[] = [];
  for (const tx of block.transactions) {
    if (typeof tx === 'string') continue;
    const from = tx.from?.toLowerCase();
    const to = tx.to?.toLowerCase();
    if (from === lowerAddr || to === lowerAddr) {
      // Method selector: a contract creation (null `to`) runs init code,
      // not a method call — its first 4 bytes are never a selector; a
      // plain transfer ('0x'/absent input) has none. Everything else
      // yields the validated 4-byte prefix (lowercase), null when the
      // input carries no valid selector.
      const selector = tx.to == null || tx.to === '' ? null : selectorOf(tx.input ?? undefined);
      results.push({
        hash: tx.hash,
        blockNumber: block.number ?? 0n,
        fromAddress: tx.from,
        toAddress: tx.to ?? '',
        value: tx.value.toString(),
        timestamp: new Date(Number(block.timestamp) * 1000).toISOString(),
        selector,
      });
    }
  }
  return results;
};

/**
 * Scan a contiguous range of blocks and extract transactions involving the target address.
 * Fetches blocks in parallel batches to reduce latency.
 *
 * A block read that FAILS is never data. The old
 * `.catch(() => null)` plus the `!block?.transactions` skip turned one
 * transient getBlock failure into "this block is empty": every
 * transaction of that block vanished from the discovered set, the cursor
 * paged past the hole for good, and the short list was cached for 60s —
 * all under the same `coverage: 'partial'` a healthy search carries.
 * Reads are now retried once (utils/rpcReadRetry) and a failure that
 * survives the retry propagates: `getAddressTransactions` already maps a
 * thrown search to its honest `coverage:'none' / reason:'search-failed'`
 * verdict instead of serving a plausible shorter list.
 *
 * A null/undefined block with no error IS data — viem folds a '0x' empty
 * block into undefined — so it is kept and consumes no retry.
 */
const scanBlocksForAddress = async (
  client: PublicClient,
  address: Address,
  fromBlock: bigint,
  toBlock: bigint,
  limit: number,
  rpcCallCount: { value: number },
): Promise<DiscoveredTransaction[]> => {
  const results: DiscoveredTransaction[] = [];

  const blockNumbers: bigint[] = [];
  for (let b = toBlock; b >= fromBlock && blockNumbers.length < 256; b--) {
    blockNumbers.push(b);
  }

  for (let i = 0; i < blockNumbers.length; i += BATCH_CONCURRENCY) {
    if (results.length >= limit || rpcCallCount.value >= MAX_RPC_CALLS) break;

    const batch = blockNumbers.slice(i, i + BATCH_CONCURRENCY);
    const blocks = await Promise.all(
      batch.map(async bn => {
        rpcCallCount.value++;
        return withOneRetry(
          () => client.getBlock({ blockNumber: bn, includeTransactions: true }),
          // The retry is charged only when it is actually issued, so a
          // healthy walk's call accounting is unchanged — and a failure
          // that survives the retry cannot stop the walk by exhausting
          // the counter, which would report a broken window as "exhausted"
          // instead of the honest search-failed verdict.
          () => {
            rpcCallCount.value++;
          },
        );
      }),
    );

    for (const block of blocks) {
      if (!block?.transactions || results.length >= limit) continue;
      const remaining = limit - results.length;
      results.push(...scanBlockForAddressTransactions(block, address).slice(0, remaining));
    }
  }

  return results;
};

/**
 * Binary-search for blocks where the native-token balance of `address` changed.
 * When a range is narrow enough (<=SCAN_THRESHOLD), do a linear scan.
 */
const binarySearchBalanceChanges = async (
  client: PublicClient,
  address: Address,
  lo: bigint,
  hi: bigint,
  limit: number,
  rpcCallCount: { value: number },
): Promise<DiscoveredTransaction[]> => {
  if (rpcCallCount.value >= MAX_RPC_CALLS || limit <= 0 || lo >= hi) return [];

  if (hi - lo <= SCAN_THRESHOLD) {
    return scanBlocksForAddress(client, address, lo, hi, limit, rpcCallCount);
  }

  rpcCallCount.value += 3;
  const [balLo, balHi, balMid] = await Promise.all([
    getBalanceAt(client, address, lo),
    getBalanceAt(client, address, hi),
    getBalanceAt(client, address, (lo + hi) / 2n),
  ]);

  const mid = (lo + hi) / 2n;
  const leftChanged = balLo !== balMid;
  const rightChanged = balMid !== balHi;

  if (!leftChanged && !rightChanged) return [];

  // Search the right half first (more recent blocks)
  const results: DiscoveredTransaction[] = [];

  if (rightChanged) {
    const rightResults = await binarySearchBalanceChanges(
      client,
      address,
      mid,
      hi,
      limit - results.length,
      rpcCallCount,
    );
    results.push(...rightResults);
  }

  if (leftChanged && results.length < limit) {
    const leftResults = await binarySearchBalanceChanges(
      client,
      address,
      lo,
      mid,
      limit - results.length,
      rpcCallCount,
    );
    results.push(...leftResults);
  }

  return results;
};

// Cached canonical search result. `transactions` holds the FULL deduped
// discovery list (not a page); request-time pagination slices into it.
// `budget` is the discovery limit the list was produced under — a deeper
// page may need a wider search than the cached entry covers.
type TxSearchCacheEntry = {
  result: AddressTransactionsResult;
  budget: number;
};

type AddressServiceDeps = {
  db: typeof import('../database/init').db;
  indexedAddresses: typeof import('../database/init').indexedAddresses;
  rpcManager: typeof import('./RpcManager').rpcManager;
  contractSourceService: typeof import('./ContractSourceService').contractSourceService;
  // Deterministic clock injection for the tx-search cache TTL (tests).
  now?: () => number;
};

const createAddressService = (deps: AddressServiceDeps) => {
  const { db, indexedAddresses, rpcManager, contractSourceService } = deps;
  const now = deps.now ?? Date.now;

  // Deterministic response cache (utils/ttlLruCache): one canonical
  // search per (chain, address, window) for ~60s, bounded to 20 entries.
  // The hit-validity predicate on top (budget vs requested slice) stays
  // local — it is this service's contract, not the cache's.
  const txSearchCache = createTtlLruCache<TxSearchCacheEntry>({
    ttlMs: TX_RESULT_TTL_MS,
    maxEntries: TX_RESULT_MAX_ENTRIES,
    now,
  });

  // Single-flight per canonical key: concurrent callers (tx list + balance
  // history on first paint) share one walk. A caller that needs more than
  // the in-flight budget starts a larger walk and replaces the entry; the
  // smaller waiter keeps the promise it already holds.
  type SharedSearch = {
    budget: number;
    promise: Promise<{ result: AddressTransactionsResult; budget: number }>;
  };
  const inFlightSearches = new Map<string, SharedSearch>();

  const readTxSearchCache = (
    key: string,
    neededItems: number,
  ): AddressTransactionsResult | null => {
    const entry = txSearchCache.get(key);
    if (!entry) return null;
    // A list shorter than its discovery budget means the search exhausted
    // the window — nothing more to find, any page is servable. Otherwise
    // the budget must cover the requested slice.
    if (entry.result.transactions.length < entry.budget || entry.budget >= neededItems) {
      return entry.result;
    }
    return null;
  };

  const writeTxSearchCache = (
    key: string,
    result: AddressTransactionsResult,
    budget: number,
  ): void => {
    txSearchCache.set(key, { result, budget });
  };

  const getPersistentDataFromDB = async (
    chainId: number,
    address: Address,
  ): Promise<PersistentAddressData | null> => {
    try {
      const result = await db
        .select({
          type: indexedAddresses.type,
          firstSeen: indexedAddresses.firstSeen,
          indexedAt: indexedAddresses.indexedAt,
        })
        .from(indexedAddresses)
        .where(and(eq(indexedAddresses.chainId, chainId), eq(indexedAddresses.address, address)))
        .limit(1);

      if (result.length === 0) {
        return null;
      }

      const row = result[0];
      const isContract = row.type === 'contract';

      const persistentData: PersistentAddressData = {
        isContract,
        firstSeenBlock: row.firstSeen ?? undefined,
        firstSeenTimestamp: row.indexedAt ?? undefined,
      };

      if (isContract) {
        try {
          const sourceInfo = await contractSourceService.getContractSource(chainId, address);
          if (sourceInfo) {
            persistentData.contractName = sourceInfo.name;
            persistentData.verificationStatus = sourceInfo.verificationStatus;
            persistentData.sourceCodeAvailable = sourceInfo.sourceCode.length > 0;
            persistentData.compilerVersion = sourceInfo.compilerVersion;
            persistentData.isProxy = sourceInfo.isProxy;
            persistentData.proxyType = sourceInfo.proxyType;
            persistentData.implementationAddress = sourceInfo.implementationAddress;
          }
        } catch (error) {
          logger.warn({ err: error, address }, 'Failed to get contract source from cache');
        }
      }

      return persistentData;
    } catch (error) {
      logger.warn({ err: error }, 'Failed to get persistent data from DB');
      return null;
    }
  };

  const savePersistentDataToDB = async (
    chainId: number,
    address: Address,
    persistentData: PersistentAddressData,
  ): Promise<void> => {
    try {
      await db
        .insert(indexedAddresses)
        .values({
          chainId,
          address,
          type: persistentData.isContract ? 'contract' : 'EOA',
          firstSeen: persistentData.firstSeenBlock ?? null,
          indexedAt: persistentData.firstSeenTimestamp ?? new Date(),
        })
        .onConflictDoUpdate({
          target: [indexedAddresses.chainId, indexedAddresses.address],
          set: {
            type: persistentData.isContract ? 'contract' : 'EOA',
            firstSeen: persistentData.firstSeenBlock ?? null,
            indexedAt: persistentData.firstSeenTimestamp ?? new Date(),
          },
        });
    } catch (error) {
      logger.warn({ err: error }, 'Failed to save persistent data to DB');
    }
  };

  const service = {
    getPersistentAddressData: async (
      chainId: number,
      address: Address,
    ): Promise<PersistentAddressData> => {
      try {
        const cached = await getPersistentDataFromDB(chainId, address);
        if (cached) {
          logger.debug({ address }, 'Using cached persistent data');
          return cached;
        }

        logger.debug({ address }, 'Fetching persistent data');

        const client = await rpcManager.getClient(chainId);

        let code: string | undefined;
        try {
          code = await client.getCode({ address });
        } catch (error) {
          logger.warn({ err: error, address }, 'Failed to get contract code');
          throw new Error(
            `Failed to determine contract status for ${address}: ${errorMessage(error)}`,
            { cause: error },
          );
        }
        const isContract = codeVerdict(code) !== 'eoa';
        logger.debug(
          { address, isContract, codeLength: code?.length ?? 0 },
          'Contract code check',
        );

        const persistentData: PersistentAddressData = { isContract };

        if (isContract) {
          try {
            const creationInfo = await contractSourceService.getContractCreationInfo(
              chainId,
              address,
            );
            if (creationInfo) {
              persistentData.contractCreationTx = creationInfo.txHash;
              persistentData.contractCreationBlock = creationInfo.blockNumber;
              persistentData.contractCreator = creationInfo.creator;
            }
          } catch (error) {
            logger.warn({ err: error, address }, 'Failed to get contract creation info');
          }

          try {
            const sourceInfo = await contractSourceService.getContractSource(chainId, address);
            if (sourceInfo) {
              persistentData.contractName = sourceInfo.name;
              persistentData.verificationStatus = sourceInfo.verificationStatus;
              persistentData.sourceCodeAvailable = sourceInfo.sourceCode.length > 0;
              persistentData.compilerVersion = sourceInfo.compilerVersion;
              persistentData.isProxy = sourceInfo.isProxy;
              persistentData.proxyType = sourceInfo.proxyType;
              persistentData.implementationAddress = sourceInfo.implementationAddress;
            }
          } catch (error) {
            logger.warn({ err: error, address }, 'Failed to get contract source');
          }
        }

        persistentData.firstSeenTimestamp = new Date();

        await savePersistentDataToDB(chainId, address, persistentData);
        logger.debug({ address }, 'Cached persistent data to DB');

        return persistentData;
      } catch (error) {
        logger.error({ err: error, address }, 'Failed to get persistent data');
        throw error;
      }
    },

    getAddressTransactions: async (
      chainId: number,
      address: Address,
      limit = 20,
      offset = 0,
      windowBlocks?: number,
      options?: {
        includeBalancePoints?: boolean;
        // Persisted deep-scan findings for this address (hydrated
        // DiscoveredTransaction envelopes from AddressScanService). When
        // present, the served page slices the heuristic ∪ findings union
        // and `total` is the merged count — the additive deep-scan
        // contract of the transactions endpoint.
        deepScanFindings?: readonly DiscoveredTransaction[];
        // Narrowing filters applied over the (cached) discovered list.
        // Deliberately NOT part of the cache key: filtering reuses the
        // SAME canonical discovery for the window — no new scan, no
        // coverage change; `total` reports the FILTERED count.
        filters?: AddressTxFilters;
      },
    ): Promise<AddressTransactionsResult> => {
      // An explicit window is clamped into [1, MAX]; undefined stays
      // undefined so the txCount-tiered default range applies.
      let requestedWindow: number | undefined;
      if (windowBlocks !== undefined) {
        requestedWindow = Math.min(Math.max(Math.trunc(windowBlocks), 1), MAX_WINDOW_BLOCKS);
      }
      // Distinct windows are distinct searches; the txCount-tiered default
      // gets its own key so an explicit window never aliases it.
      const cacheKey = `${chainId}:${address.toLowerCase()}:${requestedWindow ?? 'default'}`;
      // Findings merge into the page, so the cached heuristic list may
      // need to cover deeper than the naked slice (injected findings push
      // heuristic items down the merged order).
      const neededItems = offset + limit + (options?.deepScanFindings?.length ?? 0);

      // Shape the served page from a heuristic base (cached or fresh):
      // merge findings, floor the coverage verdict, then filter + slice.
      // - balancePoints are computed from the served (filtered) FULL list
      //   on demand, so a chart request always agrees with the list
      //   served from the same cache entry (the merge, when present,
      //   applies to both).
      // - Honesty floor: a heuristic 'none' verdict ('zero-balance',
      //   'search-failed') is false when persisted deep-scan findings are
      //   served — the honest verdict for a non-empty merged list is
      //   'partial' (the route lifts it to 'complete' only for a finished
      //   genesis-anchored walk).
      // - Filters narrow the merged list BEFORE pagination: `total` and
      //   the served slice describe the FILTERED view of the same
      //   discovery, while the canonical cache entry stays UNFILTERED (a
      //   different filter reuses it); balancePoints follow the served
      //   set for coherence.
      const shapeServedPage = (base: AddressTransactionsResult): AddressTransactionsResult => {
        const mergedFull = options?.deepScanFindings
          ? mergeDiscoveredTransactions(base.transactions, options.deepScanFindings)
          : base.transactions;
        const coverageFloor =
          options?.deepScanFindings && mergedFull.length > 0 && base.coverage === 'none'
            ? 'partial'
            : base.coverage;
        const filteredFull = applyDiscoveredTxFilters(mergedFull, options?.filters);
        return {
          ...base,
          coverage: coverageFloor,
          transactions: filteredFull.slice(offset, offset + limit),
          total: filteredFull.length,
          ...(options?.includeBalancePoints
            ? { balancePoints: computeDiscoveredBalancePoints(filteredFull, address) }
            : {}),
        };
      };

      const cached = readTxSearchCache(cacheKey, neededItems);
      if (cached) {
        logger.info(`Serving cached tx search for ${address} on chain ${chainId}`);
        return shapeServedPage(cached);
      }

      const doSearch = async (budget: number): Promise<AddressTransactionsResult> => {
        const client = await rpcManager.getClient(chainId);
        const [txCount, latestBlock, currentBalance] = await Promise.all([
          client.getTransactionCount({ address }),
          client.getBlockNumber(),
          client.getBalance({ address }),
        ]);

        if (txCount === 0) {
          // The nonce counts OUTGOING transactions only. An address that
          // never sent anything may still have received transfers, which
          // this heuristic cannot detect — so never claim complete here.
          return {
            transactions: [],
            total: 0,
            method: 'binary-search',
            coverage: 'partial',
            reason: 'no-outgoing-transactions',
          };
        }

        if (currentBalance === 0n) {
          logger.info(
            `Skipping binary search for ${address}: balance is 0, ` +
            `algorithm relies on balance changes`,
          );
          return {
            transactions: [],
            total: 0,
            method: 'binary-search-skipped',
            coverage: 'none',
            reason: 'zero-balance',
          };
        }

        const searchRange = resolveSearchWindow(txCount, requestedWindow);
        const lo = latestBlock > searchRange ? latestBlock - searchRange : 0n;
        const rpcCallCount = { value: 3 };

        logger.info(
          `Binary search for ${address} on chain ${chainId}: ` +
          `txCount=${txCount}, range=[${lo}..${latestBlock}], ` +
          `window=${searchRange}, discoveryLimit=${budget}`,
        );

        const allTxs = await binarySearchBalanceChanges(
          client,
          address,
          lo,
          latestBlock,
          budget,
          rpcCallCount,
        );

        allTxs.sort((a, b) => {
          if (b.blockNumber > a.blockNumber) return 1;
          if (b.blockNumber < a.blockNumber) return -1;
          return 0;
        });

        const deduped = allTxs.filter((tx, i, arr) => i === 0 || tx.hash !== arr[i - 1].hash);

        logger.info(
          `Binary search complete: found ${deduped.length} txs, ` +
          `rpcCalls=${rpcCallCount.value}`,
        );

        // total reports what discovery actually found. The nonce counts
        // outgoing txs only and must never masquerade as the list length.
        return {
          transactions: deduped,
          total: deduped.length,
          method: 'binary-search',
          // A successful search is still partial: the algorithm only sees
          // native-token balance changes within the searched window.
          coverage: 'partial',
          searchWindowBlocks: Number(searchRange),
        };
      };

      // Opt-in indexed source: when configured for this chain, try it
      // first. A successful answer carries provenance and still reports
      // 'partial' coverage (a third-party indexer is not provably
      // complete); a failure of ANY kind falls through to the RPC
      // heuristic below — no new failure mode.
      const indexedSource = indexedTxSourceFor(chainId);
      if (indexedSource !== null) {
        const indexedBudget = canonicalDiscoveryBudget(neededItems);
        const indexed = await fetchIndexedTransactions(indexedSource, address, indexedBudget);
        if (indexed !== null) {
          const result: AddressTransactionsResult = {
            transactions: indexed.transactions,
            total: indexed.total,
            method: 'indexed',
            coverage: 'partial',
            source: { kind: 'indexer', host: indexedSource.host },
          };
          writeTxSearchCache(cacheKey, result, indexedBudget);
          return shapeServedPage(result);
        }
        logger.warn(
          { chainId, address, host: indexedSource.host },
          'Indexed source failed or answered outside the contract; falling back to the RPC heuristic',
        );
      }

      // Shares one discovery walk with every concurrent caller for this
      // cache key. The promise rejects on timeout; each waiter maps that
      // to its own honest failure result (and nothing is cached).
      const runSharedSearch = (
        needed: number,
      ): Promise<{ result: AddressTransactionsResult; budget: number }> => {
        const existing = inFlightSearches.get(cacheKey);
        if (existing !== undefined && existing.budget >= needed) return existing.promise;

        const budget = canonicalDiscoveryBudget(needed);
        const promise = (async () => {
          const result = await withTimeout(
            doSearch(budget),
            TX_SEARCH_TIMEOUT_MS,
            'Address transaction search',
          );
          return { result, budget };
        })();
        const entry: SharedSearch = { budget, promise };
        inFlightSearches.set(cacheKey, entry);
        // Only the entry that is still current clears itself: a larger walk
        // started meanwhile must keep its own registration. Both arms are
        // handled so the cleanup never becomes an unhandled rejection.
        const cleanup = () => {
          if (inFlightSearches.get(cacheKey) === entry) inFlightSearches.delete(cacheKey);
        };
        void promise.then(cleanup, cleanup);
        return promise;
      };

      try {
        const { result, budget } = await runSharedSearch(neededItems);
        // Cache the canonical full-list result; failures stay uncached so
        // the next request retries instead of memorizing the error.
        writeTxSearchCache(cacheKey, result, budget);
        // The merge is applied at read time (the cache stays heuristic
        // only) so persisted findings surface even on heuristic-skip
        // paths like zero-balance.
        return shapeServedPage(result);
      } catch (error) {
        logger.error({ err: error }, `Binary search failed for ${address}`);
        return {
          transactions: [],
          total: 0,
          method: 'fallback',
          coverage: 'none',
          reason: 'search-failed',
          // Shape consistency: a failed search discovered nothing, so the
          // series is empty rather than absent.
          ...(options?.includeBalancePoints ? { balancePoints: [] } : {}),
        };
      }
    },

    clearTransactionsCache: (): void => {
      txSearchCache.clear();
      inFlightSearches.clear();
    },

    getAddressInfo: async (chainId: number, address: Address): Promise<AddressInfo> => {
      const persistentData = await service.getPersistentAddressData(chainId, address);

      return {
        chainId,
        address,
        ...persistentData,
        lastQueried: new Date(),
      };
    },
  };

  return service;
};

export type AddressService = ReturnType<typeof createAddressService>;
export { createAddressService };

export const addressService = createAddressService({
  db,
  indexedAddresses,
  rpcManager,
  contractSourceService,
});
