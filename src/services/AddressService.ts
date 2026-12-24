import { db, indexedAddresses, addressIndexSources } from '../database/init';
import { eq, and } from 'drizzle-orm';
import { rpcManager } from './RpcManager';
import { contractSourceService } from './ContractSourceService';
import { metadataPackService } from './MetadataPackService';
import type { PhishingFlag } from '../types/metadata';
import type { Address, PublicClient } from 'viem';
import { selectorOf } from '../util/txDecode';
import { withOneRetry } from '../util/rpcReadRetry';
import { errorMessage } from '../util/errorHandler';
import { createTtlLruCache } from '../util/ttlLruCache';
import { codeVerdict } from '../util/address';
import { withTimeout } from '../util/withTimeout';
import { MAX_WINDOW_BLOCKS } from '../util/scanLadder';
import { createLogger } from '../server/logger';
import { indexedTxSourceFor, type IndexedTxSource } from '../config/indexedSources';
import { fetchIndexedTransactions } from './IndexedTxService';
import type { AddressTxFilters } from '@/types/addressTransactions';
import type { AddressContractSnapshot } from '@/types/address';

const logger = createLogger('address-service');

export type PersistentAddressData = AddressContractSnapshot<Date>;

export type AddressInfo = PersistentAddressData & {
  chainId: number;
  address: Address;
  lastQueried: Date;
  phishing?: PhishingFlag;
};

export type DiscoveredTransaction = {
  hash: string;
  blockNumber: bigint;
  fromAddress: string;
  toAddress: string;
  value: string;
  timestamp: string;
  selector?: string | null;
};

export type AddressTransactionsResult = {
  transactions: DiscoveredTransaction[];
  total: number;
  method: string;
  coverage: 'complete' | 'partial' | 'none';
  source?: { kind: 'indexer'; host: string };
  indexerFallback?: { host: string };
  reason?: 'no-outgoing-transactions' | 'zero-balance' | 'search-failed';
  searchWindowBlocks?: number;
  balancePoints?: DiscoveredBalancePoint[];
};

export type DiscoveredBalancePoint = {
  blockNumber: string;
  timestamp: string;
  cumulativeValue: string;
};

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

export const applyDiscoveredTxFilters = (
  transactions: readonly DiscoveredTransaction[],
  filters: AddressTxFilters<bigint> | undefined,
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

const DISCOVERY_LIMIT = 200;
const DISCOVERY_LOOKAHEAD = 15;
const discoveryBudgetFor = (offset: number, limit: number): number =>
  Math.min(offset + limit + DISCOVERY_LOOKAHEAD, DISCOVERY_LIMIT);
const PAGE_ONE_DISCOVERY_FLOOR = 50;
const canonicalDiscoveryBudget = (neededItems: number): number =>
  discoveryBudgetFor(Math.max(neededItems, PAGE_ONE_DISCOVERY_FLOOR), 0);
const TX_RESULT_TTL_MS = 60_000;
const TX_RESULT_MAX_ENTRIES = 20;

const getSearchRange = (txCount: number): bigint => {
  if (txCount > 100) return 200_000n;
  if (txCount > 10) return 600_000n;
  return 2_500_000n;
};

const resolveSearchWindow = (txCount: number, requested?: number): bigint => {
  if (requested === undefined) return getSearchRange(txCount);
  const clamped = Math.min(Math.max(Math.trunc(requested), 1), MAX_WINDOW_BLOCKS);
  return BigInt(clamped);
};

export const getBalanceAt = async (
  client: PublicClient,
  address: Address,
  blockNumber: bigint,
): Promise<bigint> => client.getBalance({ address, blockNumber });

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

// A configured external source that failed leaves a marker on the heuristic answer so
// the UI can say the external indexer failed and heuristic results are shown. With no
// failure the result object is returned untouched.
const withIndexerFallback = (
  result: AddressTransactionsResult,
  host: string | undefined,
): AddressTransactionsResult =>
  host === undefined ? result : { ...result, indexerFallback: { host } };

type TxSearchCacheEntry = {
  result: AddressTransactionsResult;
  budget: number;
};

type AddressServiceDeps = {
  db: typeof import('../database/init').db;
  indexedAddresses: typeof import('../database/init').indexedAddresses;
  rpcManager: typeof import('./RpcManager').rpcManager;
  contractSourceService: typeof import('./ContractSourceService').contractSourceService;
  now?: () => number;
  resolveIndexedSource?: (chainId: number) => Promise<IndexedTxSource | null>;
  lookupPhishing?: (address: string) => Promise<PhishingFlag | null>;
};

const createAddressService = (deps: AddressServiceDeps) => {
  const { db, indexedAddresses, rpcManager, contractSourceService } = deps;
  const lookupPhishing =
    deps.lookupPhishing ?? ((address: string) => metadataPackService.lookupPhishing(address));

  const attachSourceInfo = async (
    persistentData: PersistentAddressData,
    chainId: number,
    address: Address,
  ): Promise<void> => {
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
  };
  const now = deps.now ?? Date.now;

  // DB row first (a configured DB source wins over the env fallback), then the
  // INDEXER_TX_APIS env map. An unreadable DB (or a test double without one) degrades
  // to the env map instead of failing the address-history read.
  const resolveIndexedSource: (chainId: number) => Promise<IndexedTxSource | null> =
    deps.resolveIndexedSource ??
    (async chainId => {
      try {
        const rows = await db
          .select({ baseUrl: addressIndexSources.baseUrl, host: addressIndexSources.host })
          .from(addressIndexSources)
          .where(eq(addressIndexSources.chainId, chainId))
          .limit(1);
        if (rows.length > 0) return { baseUrl: rows[0].baseUrl, host: rows[0].host };
      } catch (error) {
        logger.warn(
          { err: error, chainId },
          'Index source table unreadable; falling back to INDEXER_TX_APIS',
        );
      }
      return indexedTxSourceFor(chainId);
    });

  const txSearchCache = createTtlLruCache<TxSearchCacheEntry>({
    ttlMs: TX_RESULT_TTL_MS,
    maxEntries: TX_RESULT_MAX_ENTRIES,
    now,
  });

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
        await attachSourceInfo(persistentData, chainId, address);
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

          await attachSourceInfo(persistentData, chainId, address);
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
        deepScanFindings?: readonly DiscoveredTransaction[];
        filters?: AddressTxFilters<bigint>;
      },
    ): Promise<AddressTransactionsResult> => {
      let requestedWindow: number | undefined;
      if (windowBlocks !== undefined) {
        requestedWindow = Math.min(Math.max(Math.trunc(windowBlocks), 1), MAX_WINDOW_BLOCKS);
      }
      const cacheKey = `${chainId}:${address.toLowerCase()}:${requestedWindow ?? 'default'}`;
      const neededItems = offset + limit + (options?.deepScanFindings?.length ?? 0);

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

        return {
          transactions: deduped,
          total: deduped.length,
          method: 'binary-search',
          coverage: 'partial',
          searchWindowBlocks: Number(searchRange),
        };
      };

      const indexedSource = await resolveIndexedSource(chainId);
      let indexerFallbackHost: string | undefined;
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
        indexerFallbackHost = indexedSource.host;
      }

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
        const cleanup = () => {
          if (inFlightSearches.get(cacheKey) === entry) inFlightSearches.delete(cacheKey);
        };
        void promise.then(cleanup, cleanup);
        return promise;
      };

      try {
        const { result, budget } = await runSharedSearch(neededItems);
        const served = withIndexerFallback(result, indexerFallbackHost);
        writeTxSearchCache(cacheKey, served, budget);
        return shapeServedPage(served);
      } catch (error) {
        logger.error({ err: error }, `Binary search failed for ${address}`);
        return withIndexerFallback(
          {
            transactions: [],
            total: 0,
            method: 'fallback',
            coverage: 'none',
            reason: 'search-failed',
            ...(options?.includeBalancePoints ? { balancePoints: [] } : {}),
          },
          indexerFallbackHost,
        );
      }
    },

    clearTransactionsCache: (): void => {
      txSearchCache.clear();
      inFlightSearches.clear();
    },

    getAddressInfo: async (chainId: number, address: Address): Promise<AddressInfo> => {
      const persistentData = await service.getPersistentAddressData(chainId, address);
      let phishing: PhishingFlag | null = null;
      try {
        phishing = await lookupPhishing(address);
      } catch (error) {
        logger.warn({ err: error, address }, 'Failed to look up phishing flag');
      }

      return {
        chainId,
        address,
        ...persistentData,
        ...(phishing ? { phishing } : {}),
        lastQueried: new Date(),
      };
    },
  };

  return service;
};

export { createAddressService };

export const addressService = createAddressService({
  db,
  indexedAddresses,
  rpcManager,
  contractSourceService,
});
