import { api, get, withSignal } from '@/util/http';

export type SupportedChainRef = { chainId: number; name: string; symbol: string };

export type SearchResult = {
  found: boolean;
  type: string;
  query?: string;
  chainId?: number;
  searchedChainId?: number;
  needsChain?: boolean;
  scope?: string;
  supportedChains?: SupportedChainRef[];
  suggestions?: string[];
  suggestionsChainId?: number | null;
  error?: string | null;
  degraded?: boolean | null;
  degradedReasons?: string[] | null;
  localContracts?: Array<{
    chainId: number;
    address: string;
    name: string | null;
    isVerified: boolean;
  }>;
  tokenHits?: Array<{
    chainId: number;
    address: string;
    matchText: string;
    source: 'known-token' | 'label';
  }>;
  message?: string | null;
  data?: unknown;
};

export function fetchSearch(
  query: string,
  chainId?: number,
  signal?: AbortSignal,
): Promise<SearchResult | undefined> {
  if (query.length === 0) return Promise.resolve(undefined);
  return get<SearchResult>('/api/search', { q: query, chainId }, withSignal(api, signal));
}

export function fetchChainSearch(
  chainId: number,
  query: string,
  signal?: AbortSignal,
): Promise<SearchResult | undefined> {
  if (!(chainId > 0) || query.length === 0) return Promise.resolve(undefined);
  return get<SearchResult>(`/api/chains/${chainId}/search`, { q: query }, withSignal(api, signal));
}
