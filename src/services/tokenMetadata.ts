import { useCallback, useEffect, useState } from 'react';
import { parseAbi, type Address, type ContractFunctionParameters } from 'viem';

import { createRpcClient } from '@/util/realTimeData';
import { MULTICALL3_ADDRESS, readMulticallBigint, readMulticallValue } from '@/util/multicall';
import { createTtlLruCache } from '@/util/ttlLruCache';

export type TokenMetadata = { symbol: string | null; decimals: number | null };

type TokenMetadataRequest = { address: string; includeDecimals: boolean };

const CACHE_TTL_MS = 60 * 60 * 1000;

const symbolAbi = parseAbi(['function symbol() view returns (string)']);
const decimalsAbi = parseAbi(['function decimals() view returns (uint8)']);
const nameAbi = parseAbi(['function name() view returns (string)']);
const totalSupplyAbi = parseAbi(['function totalSupply() view returns (uint256)']);

const NULL_METADATA: TokenMetadata = { symbol: null, decimals: null };

const TOKEN_METADATA_CACHE_MAX_ENTRIES = 2_000;
const metadataCache = createTtlLruCache<TokenMetadata>({
  ttlMs: CACHE_TTL_MS,
  maxEntries: TOKEN_METADATA_CACHE_MAX_ENTRIES,
});

const inflight = new Map<string, Promise<TokenMetadata>>();

const cacheKey = (chainId: number, addressLower: string, includeDecimals: boolean): string =>
  `${chainId}:${addressLower}:${includeDecimals ? 1 : 0}`;

export function resetTokenMetadataCacheForTests(): void {
  metadataCache.clear();
  inflight.clear();
  overviewCache.clear();
  overviewInflight.clear();
}

const runTokenBatch = async (
  chainId: number,
  tokens: readonly { lower: string; includeDecimals: boolean }[],
): Promise<Map<string, TokenMetadata>> => {
  const contracts: ContractFunctionParameters[] = [];
  const slots: Array<{ lower: string; field: 'symbol' | 'decimals' }> = [];

  for (const token of tokens) {
    contracts.push({
      address: token.lower as Address,
      abi: symbolAbi,
      functionName: 'symbol',
    });
    slots.push({ lower: token.lower, field: 'symbol' });
    if (token.includeDecimals) {
      contracts.push({
        address: token.lower as Address,
        abi: decimalsAbi,
        functionName: 'decimals',
      });
      slots.push({ lower: token.lower, field: 'decimals' });
    }
  }

  let outcomes: readonly unknown[];
  try {
    const client = await createRpcClient(chainId);
    outcomes = await client.multicall({
      contracts,
      allowFailure: true,
      multicallAddress: MULTICALL3_ADDRESS,
    });
  } catch {
    return new Map(tokens.map(token => [token.lower, { ...NULL_METADATA }]));
  }

  const symbols = new Map<string, string | null>();
  const decimals = new Map<string, number | null>();
  slots.forEach((slot, index) => {
    const value = readMulticallValue(outcomes[index]);
    if (slot.field === 'symbol' && typeof value === 'string') {
      symbols.set(slot.lower, value);
    } else if (slot.field === 'decimals' && typeof value === 'number') {
      decimals.set(slot.lower, value);
    }
  });

  const resolved = new Map<string, TokenMetadata>();
  for (const token of tokens) {
    const metadata: TokenMetadata = {
      symbol: symbols.get(token.lower) ?? null,
      decimals: token.includeDecimals ? (decimals.get(token.lower) ?? null) : null,
    };
    resolved.set(token.lower, metadata);
    metadataCache.set(cacheKey(chainId, token.lower, token.includeDecimals), metadata);
  }
  return resolved;
};

const launchTokenBatch = (
  chainId: number,
  tokens: readonly { lower: string; includeDecimals: boolean }[],
): Map<string, Promise<TokenMetadata>> => {
  const promises = new Map<string, Promise<TokenMetadata>>();
  const reservations: Array<{
    lower: string;
    resolve: (metadata: TokenMetadata) => void;
  }> = [];

  for (const token of tokens) {
    let resolveToken: (metadata: TokenMetadata) => void = () => {};
    const promise = new Promise<TokenMetadata>(resolve => {
      resolveToken = resolve;
    });
    promises.set(token.lower, promise);
    inflight.set(cacheKey(chainId, token.lower, token.includeDecimals), promise);
    reservations.push({ lower: token.lower, resolve: resolveToken });
  }

  const finish = (resolved: Map<string, TokenMetadata>): void => {
    for (const { lower, resolve } of reservations) {
      resolve(resolved.get(lower) ?? NULL_METADATA);
    }
    for (const token of tokens) {
      inflight.delete(cacheKey(chainId, token.lower, token.includeDecimals));
    }
  };

  void runTokenBatch(chainId, tokens)
    .then(finish)
    .catch(() => finish(new Map(tokens.map(token => [token.lower, NULL_METADATA]))));

  return promises;
};

export async function fetchTokenMetadata(
  chainId: number,
  requests: readonly TokenMetadataRequest[],
): Promise<Map<string, TokenMetadata>> {
  const out = new Map<string, TokenMetadata>();
  if (requests.length === 0 || !(chainId > 0)) return out;

  const uncached = new Map<string, TokenMetadataRequest>();
  for (const request of requests) {
    const lower = request.address.toLowerCase();
    if (out.has(lower) || uncached.has(lower)) continue;
    const cached = metadataCache.get(cacheKey(chainId, lower, request.includeDecimals));
    if (cached !== undefined) {
      out.set(lower, cached);
    } else {
      uncached.set(lower, request);
    }
  }

  const pending: Array<{ lower: string; promise: Promise<TokenMetadata> }> = [];
  const toBatch: Array<{ lower: string; includeDecimals: boolean }> = [];
  for (const [lower, request] of uncached) {
    const existing = inflight.get(cacheKey(chainId, lower, request.includeDecimals));
    if (existing !== undefined) {
      pending.push({ lower, promise: existing });
    } else {
      toBatch.push({ lower, includeDecimals: request.includeDecimals });
    }
  }

  if (toBatch.length > 0) {
    for (const [lower, promise] of launchTokenBatch(chainId, toBatch)) {
      pending.push({ lower, promise });
    }
  }

  await Promise.all(
    pending.map(async ({ lower, promise }) => {
      out.set(lower, await promise);
    }),
  );
  return out;
}

const tokenListKey = (
  tokens: ReadonlyArray<{ address: string; kind: 'erc20' | 'erc721' | 'erc1155' }>,
): string =>
  [...tokens]
    .map(token => `${token.address.toLowerCase()}:${token.kind === 'erc20' ? 1 : 0}`)
    .sort()
    .join('|');

const requestsFromKey = (key: string): TokenMetadataRequest[] =>
  key
    .split('|')
    .filter(entry => entry !== '')
    .map(entry => {
      const separator = entry.lastIndexOf(':');
      return {
        address: entry.slice(0, separator),
        includeDecimals: entry.slice(separator + 1) === '1',
      };
    });

const EMPTY_TOKEN_METADATA_MAP = new Map<string, TokenMetadata>();

export function useTokenMetadata(
  chainId: number,
  tokens: ReadonlyArray<{ address: string; kind: 'erc20' | 'erc721' | 'erc1155' }>,
): Map<string, TokenMetadata> | undefined {
  const key = tokenListKey(tokens);

  const [metadata, setMetadata] = useState<Map<string, TokenMetadata> | undefined>(() =>
    key === '' ? EMPTY_TOKEN_METADATA_MAP : undefined,
  );

  useEffect(() => {
    if (key === '') return;
    setMetadata(undefined);
    let cancelled = false;
    void fetchTokenMetadata(chainId, requestsFromKey(key)).then(fetched => {
      if (!cancelled) setMetadata(fetched);
    });
    return () => {
      cancelled = true;
    };
  }, [chainId, key]);

  return key === '' ? EMPTY_TOKEN_METADATA_MAP : metadata;
}

export type TokenOverviewReads = {
  name: string | null;
  symbol: string | null;
  decimals: number | null;
  totalSupply: bigint | null;
};

const TOKEN_OVERVIEW_CACHE_MAX_ENTRIES = 1_000;
const overviewCache = createTtlLruCache<TokenOverviewReads>({
  ttlMs: CACHE_TTL_MS,
  maxEntries: TOKEN_OVERVIEW_CACHE_MAX_ENTRIES,
});

const overviewInflight = new Map<string, Promise<TokenOverviewReads | undefined>>();

const overviewCacheKey = (chainId: number, addressLower: string): string =>
  `${chainId}:${addressLower}`;

export async function fetchTokenOverview(
  chainId: number,
  address: string,
): Promise<TokenOverviewReads | undefined> {
  const lower = address.toLowerCase();
  if (lower === '' || !(chainId > 0)) return undefined;

  const key = overviewCacheKey(chainId, lower);
  const cached = overviewCache.get(key);
  if (cached !== undefined) return cached;

  const existing = overviewInflight.get(key);
  if (existing !== undefined) return existing;

  const contracts: ContractFunctionParameters[] = [
    { address: lower as Address, abi: nameAbi, functionName: 'name' },
    { address: lower as Address, abi: symbolAbi, functionName: 'symbol' },
    { address: lower as Address, abi: decimalsAbi, functionName: 'decimals' },
    { address: lower as Address, abi: totalSupplyAbi, functionName: 'totalSupply' },
  ];

  const promise = (async (): Promise<TokenOverviewReads | undefined> => {
    try {
      const client = await createRpcClient(chainId);
      const outcomes: readonly unknown[] = await client.multicall({
        contracts,
        allowFailure: true,
        multicallAddress: MULTICALL3_ADDRESS,
      });
      const name = readMulticallValue(outcomes[0]);
      const symbol = readMulticallValue(outcomes[1]);
      const decimals = readMulticallValue(outcomes[2]);
      const reads: TokenOverviewReads = {
        name: typeof name === 'string' ? name : null,
        symbol: typeof symbol === 'string' ? symbol : null,
        decimals: typeof decimals === 'number' ? decimals : null,
        totalSupply: readMulticallBigint(outcomes[3]),
      };
      overviewCache.set(key, reads);
      return reads;
    } catch {
      return undefined;
    } finally {
      overviewInflight.delete(key);
    }
  })();

  overviewInflight.set(key, promise);
  return promise;
}

export function useTokenOverview(
  chainId: number,
  token: string,
  enabled: boolean,
): TokenOverviewReads | undefined {
  const active = enabled && token !== '' && chainId > 0;
  const [reads, setReads] = useState<TokenOverviewReads | undefined>(undefined);

  useEffect(() => {
    if (!active) return;
    setReads(undefined);
    let cancelled = false;
    void fetchTokenOverview(chainId, token).then(resolved => {
      if (!cancelled) setReads(resolved);
    });
    return () => {
      cancelled = true;
    };
  }, [active, chainId, token]);

  return active ? reads : undefined;
}

type TokenOverviewProbe = {
  reads: TokenOverviewReads | undefined;
  settled: boolean;
};

const UNSETTLED_PROBE: TokenOverviewProbe = { reads: undefined, settled: false };

type TokenOverviewProbeHandle = TokenOverviewProbe & { retry: () => void };
const INACTIVE_PROBE: TokenOverviewProbeHandle = { ...UNSETTLED_PROBE, retry: () => undefined };

export function useTokenOverviewProbe(
  chainId: number,
  token: string,
  enabled: boolean,
): TokenOverviewProbeHandle {
  const active = enabled && token !== '' && chainId > 0;
  const [probe, setProbe] = useState<TokenOverviewProbe>(UNSETTLED_PROBE);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt(current => current + 1), []);

  useEffect(() => {
    if (!active) return;
    setProbe(UNSETTLED_PROBE);
    let cancelled = false;
    void fetchTokenOverview(chainId, token).then(resolved => {
      if (!cancelled) setProbe({ reads: resolved, settled: true });
    });
    return () => {
      cancelled = true;
    };
  }, [active, chainId, token, attempt]);

  return active ? { ...probe, retry } : INACTIVE_PROBE;
}
