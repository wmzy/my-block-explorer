export const RPC_FALLBACKS: Readonly<Record<number, readonly string[]>> = {
  1: ['https://ethereum.publicnode.com', 'https://ethereum-rpc.publicnode.com'],
  137: ['https://polygon-bor-rpc.publicnode.com'],
  56: ['https://bsc-dataseed.bnbchain.org', 'https://bsc-rpc.publicnode.com'],
  42161: ['https://arbitrum-one.publicnode.com'],
  8453: ['https://base.publicnode.com'],
  10: ['https://optimism.publicnode.com'],
  43114: ['https://avalanche-c-chain-rpc.publicnode.com'],
  250: ['https://fantom.drpc.org', 'https://rpcapi.fantom.network'],
  42220: ['https://celo.publicnode.com'],
  100: ['https://gnosis.publicnode.com'],
};

export function rpcFallbackUrls(chainId: number): readonly string[] {
  return RPC_FALLBACKS[chainId] ?? [];
}

export function rpcFailoverUrls(
  chainId: number,
  explicitUrl: string | null | undefined,
): readonly string[] {
  return explicitUrl ? [] : rpcFallbackUrls(chainId);
}
