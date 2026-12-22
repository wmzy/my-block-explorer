import { api, get, post, withSignal } from '@/util/http';
import { ApiError } from '@/util/apiError';
import { createQueryCache } from '@/util/useQuery';
import { registerCustomChain, type CustomChain } from '@/config/customChains';
import { invalidateRpcClients, absorbCustomChainRpcUrls } from '@/util/realTimeData';

type CustomChainView = {
  chainId: number;
  name: string;
  symbol: string;
  decimals: number;
  rpcUrl: string;
  urlRedacted: boolean;
};

type CustomChainsResponse = { chains?: unknown };

const parseCustomChainRow = (row: unknown): CustomChainView | null => {
  if (typeof row !== 'object' || row === null) return null;
  const { chainId, name, symbol, decimals, rpcUrl, urlRedacted } = row as Record<string, unknown>;
  if (typeof chainId !== 'number' || !Number.isInteger(chainId) || chainId <= 0) {
    return null;
  }
  if (typeof name !== 'string' || typeof symbol !== 'string' || typeof rpcUrl !== 'string') {
    return null;
  }
  return {
    chainId,
    name,
    symbol,
    decimals: typeof decimals === 'number' && Number.isInteger(decimals) ? decimals : 18,
    rpcUrl,
    urlRedacted: urlRedacted === true,
  };
};

const toRegistryEntry = (view: CustomChainView): CustomChain => ({
  chainId: view.chainId,
  name: view.name,
  symbol: view.symbol,
  decimals: view.decimals,
  rpcUrl: view.rpcUrl,
});

export async function fetchCustomChains(signal?: AbortSignal): Promise<CustomChainView[]> {
  const body = await get<CustomChainsResponse>(
    '/api/chains/custom',
    undefined,
    withSignal(api, signal),
  );

  const rows = Array.isArray(body.chains) ? body.chains : [];
  const views = rows
    .map(parseCustomChainRow)
    .filter((view): view is CustomChainView => view !== null);

  for (const view of views) {
    registerCustomChain(toRegistryEntry(view));
  }
  absorbCustomChainRpcUrls(views);
  return views;
}

const customChainsCache = createQueryCache<CustomChainView[], []>('custom-chains');

function invalidateCustomChainsCache(): void {
  customChainsCache.clear();
}

let registryLoaded: Promise<void> | null = null;

const isStableOfflineFailure = (error: unknown): boolean =>
  (error as { status?: unknown } | null)?.status === 0;

export function ensureCustomChainsLoaded(): Promise<void> {
  registryLoaded ??= fetchCustomChains()
    .then(() => undefined)
    .catch((error: unknown) => {
      if (!isStableOfflineFailure(error)) {
        registryLoaded = null;
      }
    });
  return registryLoaded;
}

export async function addCustomChain(input: {
  rpcUrl: string;
  name?: string;
  symbol?: string;
  decimals?: number;
}): Promise<CustomChain> {
  const created = await post<unknown>('/api/chains/custom', input);

  const view = parseCustomChainRow(created);
  if (!view) {
    throw new ApiError('The backend registered the chain but returned a malformed body.', 0);
  }

  const entry = toRegistryEntry(view);
  registerCustomChain(entry);
  invalidateCustomChainsCache();
  invalidateRpcClients();
  absorbCustomChainRpcUrls([{ chainId: view.chainId, rpcUrl: input.rpcUrl }]);
  return entry;
}

export function resetCustomChainsServiceForTests(): void {
  registryLoaded = null;
  customChainsCache.clear();
}
