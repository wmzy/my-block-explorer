import {
  hashArgs,
  useArgsStatus,
  useCache,
  useInjectable,
  useLoading,
  usePolling,
  useRefresh,
  useResultSelect,
  useRun,
  type AsyncFunc,
  type CacheProvider,
} from 'react-toolroom/async';

import { DEFAULT_STALE_TIME } from '@/util/loaderCache';
import { getCache, type QueryFn } from '@/util/useQuery';

export type PolledQueryResult<T> = {
  data: T | undefined;
  loading: boolean;
  fetching: boolean;
  error: Error | undefined;
  failureCount: number;
  stale: boolean;
  dataUpdatedAt: number | undefined;
  refetch: () => void | Promise<unknown>;
};

const identity = <T>(r: T) => r;

export const POLL_DISABLED_INTERVAL = 2_147_483_000;

export function useConditionalPolling<AF extends AsyncFunc>(
  injectableFn: AF,
  active: boolean,
  intervalMs: number,
  args: Parameters<AF>,
): void {
  usePolling(injectableFn, active ? intervalMs : POLL_DISABLED_INTERVAL, { args });
}

// The shared composition behind the hook-style queries: cache-backed state, the
// run call and a refetch. Polling stays with the caller, which needs the injectable.
export function useQueryComposition<T, K extends unknown[]>(
  queryFn: QueryFn<T, K>,
  staleTime: number,
  args: K,
) {
  const provider = getCache(queryFn) as unknown as CacheProvider<
    T,
    [...K, signal?: AbortSignal]
  >;
  const runArgs = args as unknown as [...K, signal?: AbortSignal];

  const injectable = useInjectable(queryFn, { name: queryFn.name || 'query' });
  const stale = useCache(injectable, provider, staleTime);
  const data = useResultSelect(injectable, identity);
  const fetching = useLoading(injectable);
  const status = useArgsStatus(injectable, runArgs);
  const loading = status.loading && status.data === undefined;

  useRun(injectable, runArgs, { signal: true, hash: hashArgs });

  const refetch = useRefresh(injectable, runArgs, provider);

  const result: PolledQueryResult<T> = {
    data,
    loading,
    fetching,
    error: status.error,
    failureCount: status.failureCount,
    stale,
    dataUpdatedAt: status.dataUpdatedAt,
    refetch,
  };
  return { injectable, result };
}

export function createPolledQueryHook<T, K extends unknown[]>(config: {
  queryFn: QueryFn<T, K>;
  interval: number;
  staleTime?: number;
}): (args: K) => PolledQueryResult<T> {
  const { queryFn, interval, staleTime = DEFAULT_STALE_TIME } = config;

  return (args: K): PolledQueryResult<T> => {
    const { injectable, result } = useQueryComposition(queryFn, staleTime, args);
    usePolling(injectable, interval, {
      args: args as unknown as [...K, signal?: AbortSignal],
    });
    return result;
  };
}
