// Built-in directory of keyless public address-history index sources, shipped with the
// package. Only the directory and its manifest entries ship here — no explorer data is
// bundled (decision 5, docs/adr/0010-catalog-only-distribution.md). A user opts in per
// chain from the address page; every endpoint must speak the Etherscan-compatible
// `module=account&action=txlist` contract and is probed before it is enabled.
//
// Hosts are public instances documented by their operators at the time of writing
// (2026-12-24). They may rate-limit, change URLs, or retire without notice — the probe
// and the fallback path exist precisely because of that.

export type IndexSourceCatalogEntry = {
  chainId: number;
  name: string;
  baseUrl: string;
  host: string;
  notes: string;
};

const BLOCKSCOUT_NOTES = 'Keyless public Blockscout instance — rate limits apply.';
const ROUTESCAN_NOTES = 'Keyless Routescan free tier (about 2 req/s, 10,000 calls/day).';

export const INDEX_SOURCE_CATALOG: readonly IndexSourceCatalogEntry[] = [
  {
    chainId: 1,
    name: 'Blockscout',
    baseUrl: 'https://eth.blockscout.com/api',
    host: 'eth.blockscout.com',
    notes: BLOCKSCOUT_NOTES,
  },
  {
    chainId: 1,
    name: 'Routescan',
    baseUrl: 'https://api.routescan.io/v2/network/mainnet/evm/1/etherscan/api',
    host: 'api.routescan.io',
    notes: ROUTESCAN_NOTES,
  },
  {
    chainId: 10,
    name: 'Blockscout',
    baseUrl: 'https://optimism.blockscout.com/api',
    host: 'optimism.blockscout.com',
    notes: BLOCKSCOUT_NOTES,
  },
  {
    chainId: 56,
    name: 'Routescan',
    baseUrl: 'https://api.routescan.io/v2/network/mainnet/evm/56/etherscan/api',
    host: 'api.routescan.io',
    notes: ROUTESCAN_NOTES,
  },
  {
    chainId: 100,
    name: 'Blockscout',
    baseUrl: 'https://gnosis.blockscout.com/api',
    host: 'gnosis.blockscout.com',
    notes: BLOCKSCOUT_NOTES,
  },
  {
    chainId: 137,
    name: 'Blockscout',
    baseUrl: 'https://polygon.blockscout.com/api',
    host: 'polygon.blockscout.com',
    notes: BLOCKSCOUT_NOTES,
  },
  {
    chainId: 8453,
    name: 'Blockscout',
    baseUrl: 'https://base.blockscout.com/api',
    host: 'base.blockscout.com',
    notes: BLOCKSCOUT_NOTES,
  },
  {
    chainId: 8453,
    name: 'Routescan',
    baseUrl: 'https://api.routescan.io/v2/network/mainnet/evm/8453/etherscan/api',
    host: 'api.routescan.io',
    notes: ROUTESCAN_NOTES,
  },
  {
    chainId: 42161,
    name: 'Blockscout',
    baseUrl: 'https://arbitrum.blockscout.com/api',
    host: 'arbitrum.blockscout.com',
    notes: BLOCKSCOUT_NOTES,
  },
  {
    chainId: 42161,
    name: 'Routescan',
    baseUrl: 'https://api.routescan.io/v2/network/mainnet/evm/42161/etherscan/api',
    host: 'api.routescan.io',
    notes: ROUTESCAN_NOTES,
  },
  {
    chainId: 43114,
    name: 'Routescan',
    baseUrl: 'https://api.routescan.io/v2/network/mainnet/evm/43114/etherscan/api',
    host: 'api.routescan.io',
    notes: ROUTESCAN_NOTES,
  },
  {
    chainId: 11155111,
    name: 'Routescan',
    baseUrl: 'https://api.routescan.io/v2/network/testnet/evm/11155111/etherscan/api',
    host: 'api.routescan.io',
    notes: ROUTESCAN_NOTES,
  },
];

export function indexSourceCatalogFor(chainId: number): IndexSourceCatalogEntry[] {
  return INDEX_SOURCE_CATALOG.filter(entry => entry.chainId === chainId);
}
