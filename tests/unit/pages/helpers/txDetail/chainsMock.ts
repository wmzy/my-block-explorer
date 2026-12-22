// `@/config/chains` table behind the tx-detail page suites: mainnet is the
// one supported chain, and a suite passes only what its view reads
// differently — the name lookup, the quick-link list, extra exports.
export type TxDetailChainsMockOptions = {
  getChainName?: (chainId: number) => string;
  getChainInfo?: (
    chainId: number,
  ) => { id: number; name: string; nativeCurrency?: { symbol: string } } | null;
  popularChains?: { id: number; name: string }[];
  extra?: Record<string, unknown>;
};

export const createTxDetailChainsMock = ({
  getChainName = chainId => (chainId === 1 ? 'Ethereum' : `Chain ${chainId}`),
  getChainInfo = chainId => {
    if (chainId === 1) return { id: 1, name: 'Ethereum', nativeCurrency: { symbol: 'ETH' } };
    return null;
  },
  popularChains = [
    { id: 1, name: 'Ethereum' },
    { id: 137, name: 'Polygon' },
  ],
  extra = {},
}: TxDetailChainsMockOptions = {}) => ({
  ...extra,
  getChainInfo,
  getChainName,
  getChainSymbol: () => 'ETH',
  getNativeDecimals: () => 18,
  // Consumed by the Landing helpers behind UnsupportedChainState.
  isChainSupported: (chainId: number) => chainId === 1,
  getSortedChains: () => [{ id: 1, name: 'Ethereum' }],
  // Quick re-check links in the not-found card (current chain filtered out).
  POPULAR_CHAINS: popularChains,
});
