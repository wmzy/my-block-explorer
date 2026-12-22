import { useEffect, useState } from 'react';
import { getAddress } from 'viem';
import { fetchJson } from '@/util/fetchJson';
import { GWEI } from '@/util/units';
import { createTtlLruCache } from '@/util/ttlLruCache';
import { chunk } from '@/util/chunk';
import { errorMessage } from '@/util/errorHandler';
import { isRecord } from '@/util/isRecord';

export type UsdPriceSnapshot = { usd: number; fetchedAt: number };

const PRICE_TTL_MS = 60 * 1000;

const MAX_IDS_PER_REQUEST = 30;

const REQUEST_TIMEOUT_MS = 8_000;

const API_URL = 'https://coins.llama.fi/prices/current/';

const NATIVE_COINGECKO_IDS: Readonly<Record<number, string>> = {
  1: 'ethereum',
  10: 'ethereum',
  56: 'binancecoin',
  100: 'gnosis',
  137: 'polygon-ecosystem-token',
  250: 'fantom',
  8453: 'ethereum',
  42161: 'ethereum',
  42220: 'celo',
  43114: 'avalanche-2',
};

const LLAMA_CHAIN_SLUGS: Readonly<Record<number, string>> = {
  1: 'ethereum',
  10: 'optimism',
  56: 'bsc',
  100: 'xdai',
  137: 'polygon',
  250: 'fantom',
  8453: 'base',
  42161: 'arbitrum',
  42220: 'celo',
  43114: 'avax',
};

export function nativePriceId(chainId: number): string | null {
  if (!Number.isInteger(chainId) || chainId <= 0) return null;
  const id = NATIVE_COINGECKO_IDS[chainId];
  return id === undefined ? null : `coingecko:${id}`;
}

export function tokenPriceId(chainId: number, address: string): string | null {
  const slug = LLAMA_CHAIN_SLUGS[chainId];
  if (slug === undefined) return null;
  try {
    return `${slug}:${getAddress(address)}`;
  } catch {
    return null;
  }
}

const PRICE_CACHE_MAX_ENTRIES = 2_000;
const priceCache = createTtlLruCache<UsdPriceSnapshot | null>({
  ttlMs: PRICE_TTL_MS,
  maxEntries: PRICE_CACHE_MAX_ENTRIES,
});

const inflight = new Map<string, Promise<UsdPriceSnapshot | null>>();

export function resetPricesForTests(): void {
  priceCache.clear();
  inflight.clear();
  priceHistoryCache.clear();
  priceHistoryInflight.clear();
}

const validId = (id: string): boolean => id.length > 0 && !/[,/\s]/.test(id);

const readPrice = (coin: unknown): number | null => {
  if (!isRecord(coin)) return null;
  const price = coin.price;
  return typeof price === 'number' && Number.isFinite(price) && price > 0 ? price : null;
};

const runChunk = async (
  chunk: readonly string[],
): Promise<Map<string, UsdPriceSnapshot | null>> => {
  const settled = new Map<string, UsdPriceSnapshot | null>();
  let coins: Record<string, unknown> | null = null;

  try {
    const parsed: unknown = await fetchJson(`${API_URL}${chunk.join(',')}`, REQUEST_TIMEOUT_MS);
    if (isRecord(parsed) && isRecord(parsed.coins)) {
      coins = parsed.coins;
    }
  } catch (error) {
    console.warn(
      `[prices] DefiLlama price request failed (${chunk.length} ids):`,
      errorMessage(error),
    );
  }

  const fetchedAt = Date.now();
  for (const id of chunk) {
    const usd = coins === null ? null : readPrice(coins[id]);
    const snapshot: UsdPriceSnapshot | null = usd === null ? null : { usd, fetchedAt };
    settled.set(id, snapshot);
    priceCache.set(id, snapshot);
  }
  return settled;
};

const launchChunks = (ids: readonly string[]): Map<string, Promise<UsdPriceSnapshot | null>> => {
  const promises = new Map<string, Promise<UsdPriceSnapshot | null>>();
  const batches = chunk(ids, MAX_IDS_PER_REQUEST);

  for (const batch of batches) {
    const reservations: Array<{
      id: string;
      resolve: (snapshot: UsdPriceSnapshot | null) => void;
    }> = [];
    for (const id of batch) {
      let resolveId: (snapshot: UsdPriceSnapshot | null) => void = () => {};
      const promise = new Promise<UsdPriceSnapshot | null>(resolve => {
        resolveId = resolve;
      });
      promises.set(id, promise);
      inflight.set(id, promise);
      reservations.push({ id, resolve: resolveId });
    }

    const finish = (settled: Map<string, UsdPriceSnapshot | null>): void => {
      for (const { id, resolve } of reservations) {
        resolve(settled.get(id) ?? null);
      }
      for (const id of batch) {
        inflight.delete(id);
      }
    };

    void runChunk(batch)
      .then(finish)
      .catch(() => finish(new Map()));
  }

  return promises;
};

export async function fetchUsdPrices(
  ids: readonly string[],
): Promise<Map<string, UsdPriceSnapshot | null>> {
  const out = new Map<string, UsdPriceSnapshot | null>();

  const unique: string[] = [];
  for (const id of ids) {
    if (out.has(id) || !validId(id)) continue;
    out.set(id, null);
    unique.push(id);
  }

  const pending: Array<{ id: string; promise: Promise<UsdPriceSnapshot | null> }> = [];
  const toFetch: string[] = [];
  for (const id of unique) {
    const cached = priceCache.get(id);
    if (cached !== undefined) {
      out.set(id, cached);
      continue;
    }
    const existing = inflight.get(id);
    if (existing !== undefined) {
      pending.push({ id, promise: existing });
    } else {
      toFetch.push(id);
    }
  }

  for (const [id, promise] of launchChunks(toFetch)) {
    pending.push({ id, promise });
  }

  await Promise.all(
    pending.map(async ({ id, promise }) => {
      out.set(id, await promise);
    }),
  );
  return out;
}

// The one shared snapshot hook: null id means "never fetches" (unknown chain/token).
function useUsdPriceForId(id: string | null): UsdPriceSnapshot | null | undefined {
  const [snapshot, setSnapshot] = useState<UsdPriceSnapshot | null | undefined>(() =>
    id === null ? null : undefined,
  );

  useEffect(() => {
    if (id === null) {
      setSnapshot(null);
      return;
    }
    setSnapshot(undefined);
    let cancelled = false;
    void fetchUsdPrices([id]).then(fetched => {
      if (!cancelled) setSnapshot(fetched.get(id) ?? null);
    });
    return () => {
      cancelled = true;
    };
  }, [id]);

  return id === null ? null : snapshot;
}

export function useNativeUsdPrice(chainId: number): UsdPriceSnapshot | null | undefined {
  return useUsdPriceForId(nativePriceId(chainId));
}

export function useTokenUsdPrice(
  chainId: number,
  address: string,
): UsdPriceSnapshot | null | undefined {
  return useUsdPriceForId(tokenPriceId(chainId, address));
}

const EMPTY_PRICE_MAP = new Map<string, UsdPriceSnapshot>();

export function useTokenUsdPrices(
  chainId: number,
  addresses: readonly string[],
): Map<string, UsdPriceSnapshot> | undefined {
  const digest = `${chainId}|${[...addresses]
    .map(address => address.toLowerCase())
    .sort()
    .join(',')}`;

  const [prices, setPrices] = useState<Map<string, UsdPriceSnapshot> | undefined>(() =>
    digest.endsWith('|') ? EMPTY_PRICE_MAP : undefined,
  );

  useEffect(() => {
    if (digest.endsWith('|')) return;
    setPrices(undefined);
    let cancelled = false;
    const lowers = digest
      .slice(digest.indexOf('|') + 1)
      .split(',')
      .filter(entry => entry !== '');
    const requests = lowers
      .map(lower => ({ lower, id: tokenPriceId(chainId, lower) }))
      .filter((entry): entry is { lower: string; id: string } => entry.id !== null);
    void fetchUsdPrices(requests.map(entry => entry.id)).then(fetched => {
      if (cancelled) return;
      const usable = new Map<string, UsdPriceSnapshot>();
      for (const { lower, id } of requests) {
        const snapshot = fetched.get(id);
        if (snapshot !== null && snapshot !== undefined) {
          usable.set(lower, snapshot);
        }
      }
      setPrices(usable);
    });
    return () => {
      cancelled = true;
    };
  }, [digest, chainId]);

  return digest.endsWith('|') ? EMPTY_PRICE_MAP : prices;
}

export function nativeAmountToUsd(wei: bigint, price: UsdPriceSnapshot): number {
  return (Number(wei) / 1e18) * price.usd;
}

export function tokenAmountToUsd(
  amount: bigint,
  decimals: number,
  price: UsdPriceSnapshot,
): number {
  return (Number(amount) / 10 ** decimals) * price.usd;
}

export function gasTransferCostUsd(
  gasUnits: number,
  gweiPrice: number,
  price: UsdPriceSnapshot,
): number {
  return ((gasUnits * gweiPrice) / GWEI) * price.usd;
}

export type PricePoint = { timestamp: number; price: number };

export type PriceHistoryWindow = 7 | 30;

export type PriceHistoryExtent = { min: number; max: number };

type PriceHistoryReason =
  | 'unmapped chain or token'
  | 'request failed'
  | 'malformed response'
  | 'no usable points in the window';

export type PriceHistoryOk = {
  status: 'ok';
  points: PricePoint[];
  extent: PriceHistoryExtent;
  symbol: string | null;
  confidence: number | null;
  start: number;
  windowDays: PriceHistoryWindow;
};

type PriceHistoryOutcome =
  | PriceHistoryOk
  | {
    status: 'unavailable';
    reason: PriceHistoryReason;
  };

const PRICE_HISTORY_TTL_MS = 10 * 60 * 1000;

const SECONDS_PER_DAY = 86_400;

const CHART_API_URL = 'https://coins.llama.fi/chart/';

const PRICE_HISTORY_CACHE_MAX_ENTRIES = 200;
const priceHistoryCache = createTtlLruCache<PriceHistoryOutcome>({
  ttlMs: PRICE_HISTORY_TTL_MS,
  maxEntries: PRICE_HISTORY_CACHE_MAX_ENTRIES,
});

const priceHistoryInflight = new Map<string, Promise<PriceHistoryOutcome>>();

const historyKey = (
  chainId: number,
  tokenAddress: string | undefined,
  windowDays: PriceHistoryWindow,
): string => `${chainId}|${tokenAddress ?? ''}|${windowDays}`;

const normalizeWindow = (windowDays: number): PriceHistoryWindow => (windowDays === 7 ? 7 : 30);

export function priceHistoryUrl(
  coinId: string,
  windowDays: PriceHistoryWindow,
  nowEpochSeconds: number,
): string {
  const start = nowEpochSeconds - windowDays * SECONDS_PER_DAY;
  return `${CHART_API_URL}${coinId}?start=${start}&span=${windowDays}&period=1d&searchWidth=600`;
}

const readPoint = (entry: unknown, windowStart: number): PricePoint | null => {
  if (!isRecord(entry)) return null;
  const { timestamp, price } = entry;
  if (
    typeof timestamp !== 'number' ||
    !Number.isFinite(timestamp) ||
    timestamp < 0 ||
    timestamp < windowStart
  ) {
    return null;
  }
  if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) {
    return null;
  }
  return { timestamp, price };
};

export function shapePriceHistory(
  prices: unknown,
  windowStartEpochSeconds: number,
): { points: PricePoint[]; extent: PriceHistoryExtent | null } {
  if (!Array.isArray(prices)) return { points: [], extent: null };
  const byTimestamp = new Map<number, PricePoint>();
  for (const entry of prices) {
    const point = readPoint(entry, windowStartEpochSeconds);
    if (point !== null) byTimestamp.set(point.timestamp, point);
  }
  const points = [...byTimestamp.values()].sort((a, b) => a.timestamp - b.timestamp);
  let min = Infinity;
  let max = -Infinity;
  for (const { price } of points) {
    if (price < min) min = price;
    if (price > max) max = price;
  }
  return { points, extent: points.length > 0 ? { min, max } : null };
}

const readSymbol = (coin: Record<string, unknown>): string | null =>
  typeof coin.symbol === 'string' && coin.symbol.length > 0 ? coin.symbol : null;

const readConfidence = (coin: Record<string, unknown>): number | null => {
  const { confidence } = coin;
  return typeof confidence === 'number' &&
    Number.isFinite(confidence) &&
    confidence >= 0 &&
    confidence <= 1
    ? confidence
    : null;
};

const runHistoryRequest = async (
  coinId: string,
  windowDays: PriceHistoryWindow,
  nowEpochSeconds: number,
): Promise<PriceHistoryOutcome> => {
  const start = nowEpochSeconds - windowDays * SECONDS_PER_DAY;
  let parsed: unknown;
  try {
    parsed = await fetchJson(
      priceHistoryUrl(coinId, windowDays, nowEpochSeconds),
      REQUEST_TIMEOUT_MS,
    );
  } catch (error) {
    console.warn('[prices] DefiLlama chart request failed:', errorMessage(error));
    return { status: 'unavailable', reason: 'request failed' };
  }

  const coins = isRecord(parsed) && isRecord(parsed.coins) ? parsed.coins : null;
  const coin = coins !== null ? coins[coinId] : undefined;
  if (!isRecord(coin)) {
    return {
      status: 'unavailable',
      reason: coins === null ? 'malformed response' : 'no usable points in the window',
    };
  }
  if (!Array.isArray(coin.prices)) {
    return { status: 'unavailable', reason: 'malformed response' };
  }
  const { points, extent } = shapePriceHistory(coin.prices, start);
  if (extent === null) {
    return { status: 'unavailable', reason: 'no usable points in the window' };
  }
  return {
    status: 'ok',
    points,
    extent,
    symbol: readSymbol(coin),
    confidence: readConfidence(coin),
    start,
    windowDays,
  };
};

export async function fetchPriceHistory(
  chainId: number,
  tokenAddress?: string,
  windowDays: PriceHistoryWindow = 30,
): Promise<PriceHistoryOutcome> {
  const window = normalizeWindow(windowDays);
  const key = historyKey(chainId, tokenAddress, window);
  const nowMs = Date.now();

  const cached = priceHistoryCache.get(key);
  if (cached !== undefined) return cached;

  const existing = priceHistoryInflight.get(key);
  if (existing !== undefined) return existing;

  const coinId =
    tokenAddress === undefined ? nativePriceId(chainId) : tokenPriceId(chainId, tokenAddress);

  const settle = (outcome: PriceHistoryOutcome): PriceHistoryOutcome => {
    priceHistoryCache.set(key, outcome);
    priceHistoryInflight.delete(key);
    return outcome;
  };

  const launched: Promise<PriceHistoryOutcome> =
    coinId === null
      ? Promise.resolve<PriceHistoryOutcome>({
          status: 'unavailable',
          reason: 'unmapped chain or token',
        })
      : runHistoryRequest(coinId, window, Math.floor(nowMs / 1000));
  const tracked = launched.then(settle, () =>
    settle({ status: 'unavailable', reason: 'request failed' }),
  );
  priceHistoryInflight.set(key, tracked);
  return tracked;
}

const peekHistory = (key: string): PriceHistoryOutcome | undefined =>
  priceHistoryCache.get(key);

export function usePriceHistory(
  chainId: number,
  tokenAddress?: string,
  windowDays: PriceHistoryWindow = 30,
): PriceHistoryOutcome | undefined {
  const key = historyKey(chainId, tokenAddress, normalizeWindow(windowDays));
  const [outcome, setOutcome] = useState<PriceHistoryOutcome | undefined>(() => peekHistory(key));

  useEffect(() => {
    const cached = peekHistory(key);
    setOutcome(cached);
    if (cached !== undefined) return;
    let cancelled = false;
    void fetchPriceHistory(chainId, tokenAddress, windowDays).then(settled => {
      if (!cancelled) setOutcome(settled);
    });
    return () => {
      cancelled = true;
    };
  }, [key, chainId, tokenAddress, windowDays]);

  return outcome;
}
