// Keyless public RPC endpoints appended as failover *behind* the chain's
// default endpoint, for the ten POPULAR_CHAINS only.
//
// Why: with no stored RPC config the explorer used exactly one viem default
// URL per chain. Public defaults rate-limit, time out or die entirely
// (viem's own defaults have changed across releases), and a single dead
// endpoint turns whole pages into "Request timeout". viem's fallback
// transport tries these in order per request, so a dead entry costs one
// failed attempt and the next one serves.
//
// An EXPLICIT endpoint choice (user RPC config or a registered custom
// chain) is never mixed with fallbacks: the operator picked that endpoint
// and silently serving another one would misreport where data came from.
//
// Every URL here was probed with a live `eth_chainId` call at the time of
// writing (2026-11-25) and carries no API key. Re-probe when adding an
// entry; a dead URL is not fatal (next transport serves) but it wastes a
// round trip on every cold request.
export const RPC_FALLBACKS: Readonly<Record<number, readonly string[]>> = {
  // Ethereum mainnet (viem default: ethereum.reth.rs)
  1: ['https://ethereum.publicnode.com', 'https://ethereum-rpc.publicnode.com'],
  // Polygon
  137: ['https://polygon-bor-rpc.publicnode.com'],
  // BNB Smart Chain
  56: ['https://bsc-dataseed.bnbchain.org', 'https://bsc-rpc.publicnode.com'],
  // Arbitrum One
  42161: ['https://arbitrum-one.publicnode.com'],
  // Base
  8453: ['https://base.publicnode.com'],
  // OP Mainnet
  10: ['https://optimism.publicnode.com'],
  // Avalanche C-Chain
  43114: ['https://avalanche-c-chain-rpc.publicnode.com'],
  // Fantom
  250: ['https://fantom.drpc.org', 'https://rpcapi.fantom.network'],
  // Celo
  42220: ['https://celo.publicnode.com'],
  // Gnosis
  100: ['https://gnosis.publicnode.com'],
};

export function rpcFallbackUrls(chainId: number): readonly string[] {
  return RPC_FALLBACKS[chainId] ?? [];
}

// The one precedence rule shared by the browser client and the backend
// manager: an explicit endpoint (user RPC config or registered custom
// chain) disables failover; otherwise the chain's keyless fallbacks apply.
export function rpcFailoverUrls(
  chainId: number,
  explicitUrl: string | null | undefined,
): readonly string[] {
  return explicitUrl ? [] : rpcFallbackUrls(chainId);
}
