import {
  createPublicClient,
  fallback,
  http,
  formatUnits,
  type PublicClient,
} from 'viem';
import { getChainInfo, getNativeDecimals } from '../config/chains';
import { rpcFailoverUrls } from '../config/rpcFallbacks';
import { errorMessage } from './errorHandler';
import { get } from '../util/http';

const clientCache = new Map<number, PublicClient>();
// One routing slot per chain with an explicit precedence: a user RPC
// config (priority 2) always beats a custom-chain registration URL
// (priority 1), whichever fetch lands last. The backend's RpcManager
// applies the same rule — before this, the browser let the last writer win
// and the two halves of the app could serve different endpoints for one
// chain.
const RPC_PRIORITY_USER_CONFIG = 2;
const RPC_PRIORITY_CUSTOM_CHAIN = 1;
const explicitRpcUrls = new Map<number, { url: string; priority: number }>();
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
          setExplicitRpcUrl(cfg.chainId, cfg.url, RPC_PRIORITY_USER_CONFIG);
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
  explicitRpcUrls.clear();
  rpcConfigsLoaded = false;
};

// Priority-aware write: a custom-chain registration never overwrites the
// user's RPC override, and re-absorbing the same chain is idempotent.
function setExplicitRpcUrl(chainId: number, url: string, priority: number): void {
  const current = explicitRpcUrls.get(chainId);
  if (current !== undefined && current.priority > priority) return;
  explicitRpcUrls.set(chainId, { url, priority });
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
  const explicit = explicitRpcUrls.get(chainId);
  return explicit === undefined
    ? { explicitUrl: null, fallbackUrls: rpcFailoverUrls(chainId, null) }
    : { explicitUrl: explicit.url, fallbackUrls: [] };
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
      setExplicitRpcUrl(chain.chainId, chain.rpcUrl, RPC_PRIORITY_CUSTOM_CHAIN);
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
