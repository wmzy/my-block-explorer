import type { IndexSourceCatalogEntry } from '@/config/indexSourceCatalog';
import { del, get, post } from '@/util/http';
import { bindQueryFn, createQueryCache, createQueryHook } from '@/util/useQuery';

// Per-chain address-history index source configuration (REST: /api/index-sources). Only the
// source CONFIGURATION is listed here — external indexed history is never persisted or cached
// client-side; address pages keep asking the backend live and fall back to the RPC heuristic.

export type ConfiguredIndexSource = {
  chainId: number;
  host: string;
  baseUrl: string;
  /** True when `baseUrl` was withheld from this reader (shown as `https://host/…`). */
  urlRedacted?: boolean;
  origin: 'db' | 'env';
  updatedAt?: string;
};

export type IndexSourceListResponse = {
  sources: ConfiguredIndexSource[];
  catalog: IndexSourceCatalogEntry[];
};

export function fetchIndexSources(): Promise<IndexSourceListResponse> {
  return get<IndexSourceListResponse>('/api/index-sources');
}

/** Probes the endpoint, then stores it as the chain's source. Rejects with the probe failure. */
export function addIndexSource(
  chainId: number,
  url: string,
  address?: string,
): Promise<{ success: boolean; action?: string }> {
  return post<{ success: boolean; action?: string }>('/api/index-sources', {
    chainId,
    url,
    ...(address ? { address } : {}),
  });
}

export function removeIndexSource(chainId: number): Promise<{ success: boolean }> {
  return del<{ success: boolean }>(`/api/index-sources/${chainId}`);
}

const indexSourcesCache = createQueryCache<IndexSourceListResponse, []>('index-sources');

const queryIndexSources = bindQueryFn(fetchIndexSources, indexSourcesCache);

const useIndexSourcesQuery = createQueryHook({ queryFn: queryIndexSources });

export function useIndexSources() {
  return useIndexSourcesQuery([]);
}
