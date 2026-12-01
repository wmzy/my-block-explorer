// ONE endpoint-precedence rule for every RPC consumer. Three layers used
// to encode it separately (browser util/realTimeData, backend RpcManager,
// MCP RpcGateway); this module is the shared decision they now call.
//
// Rules (AGENTS.md invariant 8):
//  1. A user RPC config always wins.
//  2. Otherwise a registered custom-chain RPC URL wins (viem ships
//     placeholder defaults for dev ids — anvil 31337 — that must not
//     shadow the registration).
//  3. An explicit endpoint (1 or 2) is never mixed with failovers.
//  4. Only the DEFAULT path gets the chain's keyless fallback list.
import { getDefaultRpcUrl } from './chains';
import { rpcFallbackUrls } from './rpcFallbacks';

export type RpcPlanSource = 'user-config' | 'custom-chain' | 'default';

export type RpcTransportPlan = {
  /** The endpoint to use; for 'default' this is the chain's default URL. */
  readonly primaryUrl: string;
  /** Ordered failovers — empty whenever an explicit endpoint was chosen. */
  readonly fallbackUrls: readonly string[];
  readonly source: RpcPlanSource;
};

/**
 * Pure precedence planner. Inputs are the already-resolved candidates
 * (redacted URLs must be filtered by the caller — they are uncallable).
 */
export function planRpcTransport(input: {
  chainId: number;
  userConfiguredUrl?: string | null;
  customChainRpcUrl?: string | null;
}): RpcTransportPlan {
  if (input.userConfiguredUrl) {
    return { primaryUrl: input.userConfiguredUrl, fallbackUrls: [], source: 'user-config' };
  }
  if (input.customChainRpcUrl) {
    return { primaryUrl: input.customChainRpcUrl, fallbackUrls: [], source: 'custom-chain' };
  }
  return {
    primaryUrl: getDefaultRpcUrl(input.chainId),
    fallbackUrls: rpcFallbackUrls(input.chainId),
    source: 'default',
  };
}
