import {
  createPublicClient,
  fallback,
  http,
  formatUnits,
  type PublicClient,
} from 'viem';
import { getChainInfo, getNativeDecimals } from '../config/chains';
import { planRpcTransport } from '../config/rpcTransport';
import { errorMessage } from './errorHandler';
import { get } from '../util/http';

const clientCache = new Map<number, PublicClient>();
const userRpcUrls = new Map<number, string>();
const customChainRpcUrls = new Map<number, string>();
let rpcConfigsLoaded = false;
let rpcConfigsPromise: Promise<void> | null = null;

type RpcConfigEntry = { chainId: number; url?: string | null; urlRedacted?: boolean };

const loadRpcConfigs = (): Promise<void> => {
  if (rpcConfigsLoaded) return Promise.resolve();
  if (rpcConfigsPromise) return rpcConfigsPromise;

  rpcConfigsPromise = get<{ configs?: RpcConfigEntry[] }>('/api/rpc-configs')
    .then(data => {
      (data.configs ?? []).forEach(cfg => {
        if (cfg.url && cfg.urlRedacted !== true) {
          setExplicitRpcUrl(cfg.chainId, cfg.url, 'user');
        }
      });
      rpcConfigsLoaded = true;
    })
    .catch((reason: unknown) => {
      const message = errorMessage(reason);
      const status =
        typeof (reason as { status?: unknown } | null)?.status === 'number'
          ? (reason as { status: number }).status
          : undefined;
      if (status === 0) {
        rpcConfigsLoaded = true;
        console.warn(
          `No backend for custom RPC configs: ${message}. Falling back to default RPC endpoints.`,
        );
        return;
      }
      rpcConfigsLoaded = false;
      console.warn(
        `Custom RPC configs unavailable${status ? ` (HTTP ${status})` : ''}: ${message}. Falling back to default RPC endpoints.`,
      );
    })
    .finally(() => {
      rpcConfigsPromise = null;
    });

  return rpcConfigsPromise;
};

export const invalidateRpcClients = (): void => {
  clientCache.clear();
  userRpcUrls.clear();
  customChainRpcUrls.clear();
  rpcConfigsLoaded = false;
};

function setExplicitRpcUrl(chainId: number, url: string, source: 'user' | 'custom'): void {
  if (source === 'user') userRpcUrls.set(chainId, url);
  else customChainRpcUrls.set(chainId, url);
}

export function resolveBrowserRpc(chainId: number): {
  explicitUrl: string | null;
  fallbackUrls: readonly string[];
} {
  const plan = planRpcTransport({
    chainId,
    userConfiguredUrl: userRpcUrls.get(chainId),
    customChainRpcUrl: customChainRpcUrls.get(chainId),
  });
  return plan.source === 'default'
    ? { explicitUrl: null, fallbackUrls: plan.fallbackUrls }
    : { explicitUrl: plan.primaryUrl, fallbackUrls: [] };
}

export const absorbCustomChainRpcUrls = (
  chains: ReadonlyArray<{
    chainId: number;
    rpcUrl?: string | null;
    urlRedacted?: boolean | null;
  }>,
): void => {
  for (const chain of chains) {
    if (chain.rpcUrl && chain.urlRedacted !== true) {
      setExplicitRpcUrl(chain.chainId, chain.rpcUrl, 'custom');
    }
  }
};

const buildClient = (chainId: number): PublicClient => {
  const chain = getChainInfo(chainId);
  if (!chain) {
    throw new Error(`Unsupported chain ID: ${chainId}`);
  }

  const routing = resolveBrowserRpc(chainId);
  const transport =
    routing.explicitUrl !== null
      ? http(routing.explicitUrl)
      : routing.fallbackUrls.length > 0
        ? fallback(
            [http(undefined), ...routing.fallbackUrls.map(url => http(url))],
            { rank: false },
          )
        : http(undefined);
  const client = createPublicClient({ chain, transport });
  clientCache.set(chainId, client);
  return client;
};

export const createRpcClient = async (chainId: number): Promise<PublicClient> => {
  await loadRpcConfigs();

  await import('../services/customChains').then(m => m.ensureCustomChainsLoaded());

  const cached = clientCache.get(chainId);
  if (cached) return cached;

  return buildClient(chainId);
};

export const getRealTimeAddressData = async (chainId: number, address: string) => {
  const client = await createRpcClient(chainId);

  const [balance, txCount, latestBlock] = await Promise.all([
    client.getBalance({ address: address as `0x${string}` }),
    client.getTransactionCount({ address: address as `0x${string}` }),
    client.getBlockNumber(),
  ]);

  return {
    balance: formatUnits(balance, getNativeDecimals(chainId)),
    balanceWei: balance.toString(),
    transactionCount: txCount,
    latestBlock: Number(latestBlock),
  };
};

export const getContractCode = async (chainId: number, address: string) => {
  const client = await createRpcClient(chainId);
  return await client.getCode({ address: address as `0x${string}` });
};
