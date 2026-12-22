import { useRef } from 'react';

import {
  createMemoryCacheProvider,
  hashArgs,
  useArgsStatus,
  useCache,
  useFocusRevalidate,
  useInjectable,
  useLoading,
  useReconnectRevalidate,
  useRefresh,
  useResultSelect,
  useRun,
  type BoundMutation,
  type CacheProvider,
  type MutationSpec,
  type PersistOptions,
} from 'react-toolroom/async';

import { DEFAULT_STALE_TIME, resetRefreshSeen } from './loaderCache';

const DEFAULT_CACHE_TIME = 5 * 60_000;

const identity = <T>(r: T) => r;

export type EntityCache<T, K extends unknown[]> = CacheProvider<T, K> & {
  mutation<Args extends unknown[], Resp>(
    spec: (...args: Args) => MutationSpec<T, K, Args, Resp>,
  ): BoundMutation<Args, Resp>;
};

type CacheRegistryEntry = {
  name: string;
  cache: { clear(): void };
};

export const allCaches: CacheRegistryEntry[] = [];

export function createQueryCache<T, K extends unknown[]>(
  name: string,
  cacheTime = DEFAULT_CACHE_TIME,
  opts: { persist?: PersistOptions } = {},
): EntityCache<T, K> {
  const provider = createMemoryCacheProvider<T, K>({
    cacheTime,
    hash: hashArgs,
    persist: opts.persist,
  });
  const rawClear = provider.clear.bind(provider);
  provider.clear = () => {
    rawClear();
    resetRefreshSeen(provider);
  };
  const cache = provider as EntityCache<T, K>;

  allCaches.push({ name, cache });
  return cache;
}

export const clearAllCaches = () => {
  for (const { cache } of allCaches) cache.clear();
};

const BASELINE_CACHES = allCaches.slice();

export const resetAllCaches = () => {
  clearAllCaches();
  allCaches.length = 0;
  for (const entry of BASELINE_CACHES) allCaches.push(entry);
};

declare const bound: unique symbol;

export type QueryFn<T, K extends unknown[]> = ((
  ...args: [...K, signal?: AbortSignal]
) => Promise<T>) & {
  [bound]: true;
};

const boundCaches = new WeakMap<object, unknown>();

export function bindQueryFn<T, K extends unknown[]>(
  fetch: (...args: [...K, signal?: AbortSignal]) => Promise<T>,
  cache: EntityCache<T, K>,
): QueryFn<T, K> {
  if (import.meta.env.DEV) {
    const existing = boundCaches.get(fetch);
    if (existing && existing !== cache) {
      throw new Error(
        '[bindQueryFn] service function rebound to a different cache — one fetch pairs with exactly one cache (rebinding the same cache is idempotent); check the declaration site',
      );
    }
  }
  boundCaches.set(fetch, cache);
  return fetch as QueryFn<T, K>;
}

export function getCache<T, K extends unknown[]>(queryFn: QueryFn<T, K>): EntityCache<T, K> {
  const cache = boundCaches.get(queryFn);
  if (!cache) {
    throw new Error(
      '[getCache] queryFn is not bound to a cache — service functions must be paired via bindQueryFn(fetch, cache) first',
    );
  }
  return cache as EntityCache<T, K>;
}

type QueryResult<T> = {
  data: T;
  loading: boolean;
  fetching: boolean;
  error: Error | undefined;
  failureCount: number;
  stale: boolean;
  placeholder: boolean;
  dataUpdatedAt: number | undefined;
  refetch: () => void | Promise<unknown>;
};

type QueryHookConfig<T, K extends unknown[]> = {
  queryFn: QueryFn<T, K>;
  staleTime?: number;
  initData?: T;
  keepPrevious?: boolean;
};

type SceneData<C, T> = T | (C extends { initData: unknown } ? never : undefined);

export function createQueryHook<T, K extends unknown[], C extends QueryHookConfig<T, K>>(
  config: C & { queryFn: QueryFn<T, K> },
): (args: K) => QueryResult<SceneData<C, T>> {
  const { queryFn, staleTime = DEFAULT_STALE_TIME, initData, keepPrevious } = config;
  const cache = getCache(queryFn);

  return (args: K): QueryResult<SceneData<C, T>> => {
    const runArgs = args as unknown as [...K, signal?: AbortSignal];
    const provider = cache as unknown as CacheProvider<T, [...K, signal?: AbortSignal]>;

    const injectable = useInjectable(queryFn, { name: queryFn.name || 'query' });

    const stale = useCache(injectable, provider, staleTime);

    const revalidate = { args: runArgs, cacheProvider: provider, staleTime };
    useFocusRevalidate(injectable, revalidate);
    useReconnectRevalidate(injectable, revalidate);

    const storeData = useResultSelect(injectable, identity, initData);
    const fetching = useLoading(injectable);

    const argsStatus = useArgsStatus(injectable, runArgs);
    let loading = argsStatus.loading && argsStatus.data === undefined;
    const error = argsStatus.error;
    const failureCount = argsStatus.failureCount;
    const dataUpdatedAt = argsStatus.dataUpdatedAt;

    useRun(injectable, runArgs, { signal: true, hash: hashArgs });

    const refetch = useRefresh(injectable, runArgs, provider);

    let data = storeData;
    let placeholder = false;
    const keptRef = useRef<{ hash: string; data: T | undefined } | undefined>(undefined);
    if (keepPrevious) {
      if (argsStatus.data !== undefined) {
        keptRef.current = { hash: hashArgs(args), data: argsStatus.data };
      } else if (keptRef.current && keptRef.current.hash !== hashArgs(args)) {
        if (argsStatus.error) {
          data = undefined;
        } else if (argsStatus.loading) {
          data = keptRef.current.data;
          placeholder = true;
          loading = false;
        }
      }
    }

    const result: QueryResult<T | undefined> = {
      data,
      loading,
      fetching,
      error,
      failureCount,
      stale,
      refetch,
      dataUpdatedAt,
      placeholder,
    };
    return result as QueryResult<SceneData<C, T>>;
  };
}

export function ownResult<T extends { chainId: number }>(
  data: T | undefined,
  args: { chainId: number } & { [K in keyof T]?: T[K] },
): T | undefined {
  if (data === undefined) return undefined;
  for (const key of Object.keys(args) as (keyof T)[]) {
    if (data[key] !== args[key]) return undefined;
  }
  return data;
}
