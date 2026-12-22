export type MockChain = {
  id: number;
  name: string;
  /** nativeCurrency.symbol in getChainInfo; defaults to 'ETH'. */
  symbol?: string;
  /** false: named by getChainName, but without info and unsupported (default true). */
  supported?: boolean;
};

// Factory for the `@/config/chains` vi.mock of page tests: the chain table
// drives the registry lookups, `extra` carries the exports the table cannot
// derive (getChainSymbol, getChainType, ...). vi.mock factories are hoisted
// above imports, so the factory must load this module dynamically:
//
//   vi.mock('@/config/chains', async () =>
//     (await import('./helpers/chainsConfigMock')).createChainsConfigMock([...], {...}),
//   );
export const createChainsConfigMock = (
  chains: MockChain[],
  extra: Record<string, unknown> = {},
) => {
  const known = (chainId: number) => chains.find(chain => chain.id === chainId);
  const hasInfo = (chainId: number) => {
    const chain = known(chainId);
    return chain !== undefined && chain.supported !== false;
  };
  return {
    // Lazy full-registry loader consumed by UnsupportedChainState; the
    // factory mock must model every export the view imports.
    ensureBuiltInChainsLoaded: () => Promise.resolve(),
    getChainInfo: (chainId: number) => {
      const chain = known(chainId);
      return chain && hasInfo(chainId)
        ? { id: chain.id, name: chain.name, nativeCurrency: { symbol: chain.symbol ?? 'ETH' } }
        : null;
    },
    getChainName: (chainId: number) => known(chainId)?.name ?? 'Unknown',
    // Consumed by the Landing helpers behind UnsupportedChainState.
    isChainSupported: hasInfo,
    // In-card recovery links rendered by UnsupportedChainState.
    POPULAR_CHAINS: [
      { id: 1, name: 'Ethereum' },
      { id: 137, name: 'Polygon' },
    ],
    getSortedChains: () => [{ id: 1, name: 'Ethereum' }],
    ...extra,
  };
};
