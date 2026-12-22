import { createLogger } from '../server/logger';
import { redactUrlsInText } from '../util/redactUrlText';
import { blockService, type Block } from './BlockService';

const logger = createLogger('search-service');
import { transactionService, type Transaction } from './TransactionService';
import { addressService, type AddressInfo } from './AddressService';
import { detectSearchType, sanitizeInput } from '../util/validation';
import { addressVerdict, isAddressShape } from '../util/address';
import { toIsoTimestamp } from '../util/dbTime';
import { errorMessage } from '../util/errorHandler';
import { and, count, desc, eq, or, sql } from 'drizzle-orm';
import { db, contractSources, addressLabels, sqlCountTotal } from '../database/init';
import { KNOWN_TOKENS, knownTokensForChain } from '../config/knownTokens';
import type { CachedContractSummary, LocalContractHit } from '@/types/contractDirectory';

type SearchResultType = 'block' | 'transaction' | 'address' | 'ens' | 'unknown';

type SearchResult = {
  type: SearchResultType;
  query: string;
  chainId: number;
  found: boolean;
  data?: Block | Transaction | AddressInfo;
  suggestions?: string[];
  suggestionsChainId?: number;
  error?: string;
  degraded?: boolean;
  degradedReasons?: string[];
  message?: string;
};

type SearchServiceDeps = {
  blockService: typeof import('./BlockService').blockService;
  transactionService: typeof import('./TransactionService').transactionService;
  addressService: typeof import('./AddressService').addressService;
};

const canonicalAddressOrNull = (value: string): `0x${string}` | null => {
  const verdict = addressVerdict(value);
  return verdict.tier === 'valid' ? verdict.checksummed : null;
};

const createSearchService = (deps: SearchServiceDeps) => {
  const { blockService, transactionService, addressService } = deps;

  const getBlockSuggestions = async (chainId: number): Promise<string[]> => {
    try {
      const latestBlock = await blockService.getLatestBlock(chainId);
      const suggestions = ['Enter a valid block number or block hash'];

      if (latestBlock) {
        suggestions.push(`Latest block number: ${latestBlock.number.toString()}`);
        suggestions.push(`Latest block hash: ${latestBlock.hash}`);
      }

      return suggestions;
    } catch {
      return ['Enter a valid block number or block hash'];
    }
  };

  const getTransactionSuggestions = async (chainId: number): Promise<string[]> => {
    try {
      const { transactions: recentTxs } = await transactionService.getLatestTransactions(
        chainId,
        3,
      );
      const suggestions = ['Enter a valid transaction hash (0x-prefixed, 64 hex chars)'];

      if (recentTxs.length > 0) {
        suggestions.push('Recent transactions:');
        recentTxs.forEach(tx => {
          suggestions.push(`${tx.hash}`);
        });
      }

      return suggestions;
    } catch {
      return ['Enter a valid transaction hash (0x-prefixed, 64 hex chars)'];
    }
  };

  const searchBlock = async (chainId: number, query: string): Promise<SearchResult> => {
    try {
      let block: Block | null = null;

      if (/^\d+$/.test(query)) {
        const blockNumber = BigInt(query);
        block = await blockService.getBlockByNumber(chainId, blockNumber);
      } else if (/^0x[a-fA-F0-9]{64}$/.test(query)) {
        block = await blockService.getBlockByHash(chainId, query);
      }

      if (block) {
        return {
          type: 'block',
          query,
          chainId,
          found: true,
          data: block,
        };
      }

      return {
        type: 'block',
        query,
        chainId,
        found: false,
        suggestions: await getBlockSuggestions(chainId),
        suggestionsChainId: chainId,
      };
    } catch (error) {
      return {
        type: 'block',
        query,
        chainId,
        found: false,
        error: redactUrlsInText(errorMessage(error, 'Block search failed')),
        degraded: true,
        degradedReasons: ['block-lookup-failed'],
      };
    }
  };

  const searchTransaction = async (chainId: number, query: string): Promise<SearchResult> => {
    try {
      const transaction = await transactionService.getTransactionByHash(chainId, query);

      if (transaction) {
        return {
          type: 'transaction',
          query,
          chainId,
          found: true,
          data: transaction,
        };
      }

      if (/^0x[a-fA-F0-9]{64}$/.test(query)) {
        const block = await blockService.getBlockByHash(chainId, query);
        if (block) {
          return {
            type: 'block',
            query,
            chainId,
            found: true,
            data: block,
          };
        }
      }

      return {
        type: 'transaction',
        query,
        chainId,
        found: false,
        suggestions: await getTransactionSuggestions(chainId),
        suggestionsChainId: chainId,
      };
    } catch (error) {
      return {
        type: 'transaction',
        query,
        chainId,
        found: false,
        error: redactUrlsInText(errorMessage(error, 'Transaction search failed')),
        degraded: true,
        degradedReasons: ['transaction-lookup-failed'],
      };
    }
  };

  const searchAddress = async (chainId: number, query: string): Promise<SearchResult> => {
    try {
      const address = canonicalAddressOrNull(query);
      if (address === null) {
        const badChecksum = isAddressShape(query);
        return {
          type: 'address',
          query,
          chainId,
          found: false,
          error: badChecksum ? 'Invalid address checksum' : 'Invalid address format',
        };
      }

      const addressInfo = await addressService.getAddressInfo(chainId, address);

      return {
        type: 'address',
        query,
        chainId,
        found: true,
        data: addressInfo,
      };
    } catch (error) {
      return {
        type: 'address',
        query,
        chainId,
        found: false,
        error: redactUrlsInText(errorMessage(error, 'Address search failed')),
        degraded: true,
        degradedReasons: ['address-lookup-failed'],
      };
    }
  };

  const searchAll = async (chainId: number, query: string): Promise<SearchResult> => {
    const searches = [
      searchBlock(chainId, query),
      searchTransaction(chainId, query),
      searchAddress(chainId, query),
    ];

    const results = await Promise.allSettled(searches);

    for (const result of results) {
      if (result.status === 'fulfilled' && result.value.found) {
        return result.value;
      }
    }

    const degradedReasons = new Set<string>();
    const SUB_SEARCH_REASONS = [
      'block-lookup-failed',
      'transaction-lookup-failed',
      'address-lookup-failed',
    ] as const;
    results.forEach((result, index) => {
      if (result.status === 'rejected') {
        degradedReasons.add(SUB_SEARCH_REASONS[index] ?? 'search-failed');
        return;
      }
      for (const reason of result.value.degradedReasons ?? []) {
        degradedReasons.add(reason);
      }
    });

    const suggestions: string[] = [];
    const seen = new Set<string>();
    for (const result of results) {
      if (result.status !== 'fulfilled' || result.value.found) continue;
      for (const suggestion of result.value.suggestions ?? []) {
        if (suggestion.startsWith('Enter a valid') || seen.has(suggestion)) continue;
        seen.add(suggestion);
        suggestions.push(suggestion);
      }
    }
    suggestions.push(
      'Enter a valid block number, transaction hash, or address',
      'Block number: plain digits (e.g. 18000000)',
      'Transaction hash: 0x-prefixed 64-character hex string',
      'Address: 0x-prefixed 40-character hex string',
      'Block hash: 0x-prefixed 64-character hex string',
    );

    return {
      type: 'unknown',
      query,
      chainId,
      found: false,
      suggestions,
      suggestionsChainId: chainId,
      ...(degradedReasons.size > 0
        ? { degraded: true, degradedReasons: [...degradedReasons] }
        : {}),
    };
  };

  return {
    search: async (chainId: number, query: string): Promise<SearchResult> => {
      const trimmedQuery = query.trim();

      if (!trimmedQuery) {
        return {
          type: 'unknown',
          query,
          chainId,
          found: false,
          error: 'Empty search query',
        };
      }

      try {
        const sanitizedQuery = sanitizeInput(trimmedQuery);
        const searchType = detectSearchType(sanitizedQuery);

        switch (searchType) {
          case 'block':
            return await searchBlock(chainId, sanitizedQuery);
          case 'hash':
            return await searchTransaction(chainId, sanitizedQuery);
          case 'address':
            return await searchAddress(chainId, sanitizedQuery);
          case 'ens':
            return {
              type: 'ens',
              query: sanitizedQuery,
              chainId,
              found: false,
              suggestions: [
                'ENS names are resolved in the browser',
                'Try searching an address, transaction hash, or block number',
              ],
              message: 'ENS names are resolved in the browser',
            };
          default:
            return await searchAll(chainId, sanitizedQuery);
        }
      } catch (error) {
        logger.error({ err: error, query: trimmedQuery }, 'Search failed');
        return {
          type: 'unknown',
          query: trimmedQuery,
          chainId,
          found: false,
          error: redactUrlsInText(errorMessage(error, 'Search failed')),
          degraded: true,
          degradedReasons: ['search-failed'],
        };
      }
    },
  };
};

export { createSearchService };

export const searchService = createSearchService({
  blockService,
  transactionService,
  addressService,
});

export const CONTRACT_DIRECTORY_DEFAULT_LIMIT = 50;
export const CONTRACT_DIRECTORY_MAX_LIMIT = 100;
export const CONTRACT_DIRECTORY_MAX_OFFSET = 100_000;

const LOCAL_CONTRACT_SEARCH_LIMIT = 5;

const contractMatchFilter = (needle: string) => {
  const lowered = needle.toLowerCase();
  return or(
    sql`contains(lower(${contractSources.contractName}), ${lowered})`,
    sql`starts_with(lower(${contractSources.address}), ${lowered})`,
  );
};

export async function listCachedContracts(options: {
  chainId: number;
  q?: string;
  limit: number;
  offset: number;
}): Promise<{
  contracts: CachedContractSummary[];
  total: number;
  q: string | null;
  offset: number;
}> {
  const { chainId, limit, offset } = options;
  const q = options.q?.trim() ?? '';

  const filter =
    q !== ''
      ? and(eq(contractSources.chainId, chainId), contractMatchFilter(q))
      : eq(contractSources.chainId, chainId);

  const rows = await db
    .select({
      address: contractSources.address,
      contractName: contractSources.contractName,
      isVerified: contractSources.isVerified,
      verificationSource: contractSources.verificationSource,
      lastUpdated: contractSources.lastUpdated,
    })
    .from(contractSources)
    .where(filter)
    .orderBy(
      desc(contractSources.isVerified),
      desc(contractSources.lastUpdated),
      contractSources.address,
    )
    .limit(limit)
    .offset(offset);

  const countResult = await db.select({ value: count() }).from(contractSources).where(filter);

  return {
    contracts: rows.map(row => ({
      chainId,
      address: row.address,
      name: row.contractName ?? null,
      isVerified: row.isVerified ?? false,
      verificationSource: row.verificationSource ?? null,
      updatedAt: toIsoTimestamp(row.lastUpdated),
    })),
    total: sqlCountTotal(countResult),
    q: q !== '' ? q : null,
    offset,
  };
}

export async function searchLocalContractHits(
  query: string,
  chainId?: number,
  limit = LOCAL_CONTRACT_SEARCH_LIMIT,
): Promise<LocalContractHit[] | null> {
  const q = query.trim();
  if (q === '') return [];

  try {
    const rows = await db
      .select({
        chainId: contractSources.chainId,
        address: contractSources.address,
        contractName: contractSources.contractName,
        isVerified: contractSources.isVerified,
      })
      .from(contractSources)
      .where(
        chainId !== undefined
          ? and(eq(contractSources.chainId, chainId), contractMatchFilter(q))
          : contractMatchFilter(q),
      )
      .orderBy(
        desc(contractSources.isVerified),
        desc(contractSources.lastUpdated),
        contractSources.address,
      )
      .limit(limit);

    return rows.map(row => ({
      chainId: row.chainId,
      address: row.address,
      name: row.contractName ?? null,
      isVerified: row.isVerified ?? false,
    }));
  } catch (error) {
    logger.warn({ err: error, query: q }, 'Local contract cache lookup failed');
    return null;
  }
}

export const TOKEN_ENTITY_SEARCH_LIMIT = 5;

const TOKEN_ENTITY_LABEL_READ_LIMIT = 50;

type TokenEntityHitSource = 'known-token' | 'label';

type TokenEntityHit = {
  chainId: number;
  address: string;
  matchText: string;
  source: TokenEntityHitSource;
};

export type KnownTokenEntry = { chainId: number; address: string; symbol: string };
export type LabelEntry = { chainId: number; address: string; label: string };

export function matchTokenEntityHits(
  query: string,
  knownTokens: readonly KnownTokenEntry[],
  labels: readonly LabelEntry[],
  limit = TOKEN_ENTITY_SEARCH_LIMIT,
): TokenEntityHit[] {
  const needle = query.trim().toLowerCase();
  if (needle === '' || limit <= 0) return [];

  const hits: TokenEntityHit[] = [];
  const seen = new Set<string>();
  const claim = (chainId: number, address: string): boolean => {
    const key = `${chainId}:${address.toLowerCase()}`;
    if (seen.has(key)) return true;
    seen.add(key);
    return false;
  };

  for (const row of labels) {
    if (!row.label.toLowerCase().includes(needle)) continue;
    if (claim(row.chainId, row.address)) continue;
    hits.push({
      chainId: row.chainId,
      address: row.address,
      matchText: row.label,
      source: 'label',
    });
    if (hits.length >= limit) return hits;
  }
  for (const token of knownTokens) {
    if (!token.symbol.toLowerCase().includes(needle)) continue;
    if (claim(token.chainId, token.address)) continue;
    hits.push({
      chainId: token.chainId,
      address: token.address,
      matchText: token.symbol,
      source: 'known-token',
    });
    if (hits.length >= limit) return hits;
  }
  return hits;
}

const labelMatchFilter = (needle: string) => {
  const lowered = needle.toLowerCase();
  return sql`contains(lower(${addressLabels.label}), ${lowered})`;
};

export async function searchTokenEntityHits(
  query: string,
  chainId?: number,
  limit = TOKEN_ENTITY_SEARCH_LIMIT,
): Promise<TokenEntityHit[] | null> {
  const q = query.trim();
  if (q === '') return [];

  const knownEntries: KnownTokenEntry[] =
    chainId !== undefined
      ? knownTokensForChain(chainId).map(token => ({ chainId, ...token }))
      : Object.entries(KNOWN_TOKENS).flatMap(([id, list]) =>
          list.map(token => ({ chainId: Number(id), ...token })),
        );

  try {
    const labelRows = await db
      .select({
        chainId: addressLabels.chainId,
        address: addressLabels.address,
        label: addressLabels.label,
      })
      .from(addressLabels)
      .where(
        chainId !== undefined
          ? and(eq(addressLabels.chainId, chainId), labelMatchFilter(q))
          : labelMatchFilter(q),
      )
      .orderBy(addressLabels.chainId, addressLabels.address)
      .limit(TOKEN_ENTITY_LABEL_READ_LIMIT);

    return matchTokenEntityHits(
      q,
      knownEntries,
      labelRows.filter((row): row is typeof row & { label: string } => row.label !== null),
      limit,
    );
  } catch (error) {
    logger.warn({ err: error, query: q }, 'Address label lookup failed');
    return null;
  }
}
