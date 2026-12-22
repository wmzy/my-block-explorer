export const TX_HASH = '0x5c504ed432cb51138bcf09aa5e8a410dd4a1e204ef84bfed1be16dfba1b22060';
export const VITALIK = '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045';

export const needsChainResponse = {
  found: false,
  needsChain: true,
  type: 'transaction',
  query: TX_HASH,
  scope: 'popular',
  supportedChains: [
    { chainId: 1, name: 'Ethereum', symbol: 'ETH' },
    { chainId: 137, name: 'Polygon', symbol: 'MATIC' },
  ],
};
