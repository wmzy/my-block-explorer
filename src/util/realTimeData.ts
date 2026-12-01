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
// Explicit endpoints are stored by SOURCE, never by arrival order: the
// shared planner (config/rpcTransport) applies the precedence rule
// (user config > custom chain > default) for the browser, backend and MCP
// alike. Before this, each layer encoded its own priority.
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
        // A redacted URL ('https://host/…') is uncallable — setting it
        // would poison the client. Only trust full URLs.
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
      // The zero-backend mode (apiBase === '' rejects with status 0) is a
      // STABLE state — DiscoveryGate renders the app degraded, so a first
      // call before the backend answers is the normal case. Latch that one
      // and let the discovery reconnect re-probe, instead of re-requesting
      // from every page forever.
      if (status === 0) {
        rpcConfigsLoaded = true;
        console.warn(
          `No backend for custom RPC configs: ${message}. Falling back to default RPC endpoints.`,
        );
        return;
      }
      // A real backend answered and the fetch failed (403, 5xx, network).
      // Do NOT latch that: the user is then driven onto viem's public
      // defaults for the rest of the session — exactly the rate-limited
      // endpoints they configured around. Leave the latch open so the next
      // client request tries again.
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

/**
 * Notify that user RPC configs have changed so clients are recreated.
 */
export const invalidateRpcClients = (): void => {
  clientCache.clear();
  userRpcUrls.clear();
  customChainRpcUrls.clear();
  rpcConfigsLoaded = false;
};

// User config wins over a custom-chain registration for the same id
// (planner rule 1); storing them separately keeps the rule true whichever
// fetch lands last.
function setExplicitRpcUrl(chainId: number, url: string, source: 'user' | 'custom'): void {
  if (source === 'user') userRpcUrls.set(chainId, url);
  else customChainRpcUrls.set(chainId, url);
}

/**
 * The endpoint decision for a chain, exposed for tests and diagnostics:
 * an explicit URL (user config or custom-chain registration) disables
 * failover by design — the operator chose that endpoint.
 */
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

// Custom-chain registrations must serve THEIR rpcUrl: viem ships a
// placeholder default for dev-chain ids (anvil 31337 → 127.0.0.1:8545)
// that would silently shadow a real registration on another port.
// Redacted URLs are skipped — they are uncallable. The runtime registry
// (name/symbol) is filled by services/customChains; this wires the RPC
// layer only. Idempotent; called whenever the chain list is (re)fetched.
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
  // No explicit choice: the chain's default endpoint first, then the
  // keyless fallbacks (config/rpcFallbacks.ts). rank:false keeps the order
  // deterministic and avoids a probing round at client build time.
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

/**
 * Get or create a cached viem PublicClient for the given chain.
 * Awaits user RPC config loading on first call, then returns cached clients.
 */
export const createRpcClient = async (chainId: number): Promise<PublicClient> => {
  await loadRpcConfigs();

  // Custom-chain registrations (anvil/hardhat/private chains) load once
  // per session BEFORE the first client build: a viem-shadowed id (anvil
  // 31337 has a placeholder default RPC) must serve the registered URL,
  // and no view-level gate runs for such ids. Dynamic import — the
  // service statically imports this module (invalidateRpcClients).
  await import('../services/customChains').then(m => m.ensureCustomChainsLoaded());

  const cached = clientCache.get(chainId);
  if (cached) return cached;

  return buildClient(chainId);
};

/**
 * Get real-time data for an address
 */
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

/**
 * Get contract code (when needed)
 */
export const getContractCode = async (chainId: number, address: string) => {
  const client = await createRpcClient(chainId);
  return await client.getCode({ address: address as `0x${string}` });
};
