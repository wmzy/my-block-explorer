// Built-in catalog of optional metadata packs (9.5). Only this catalog — descriptions,
// licenses and dataset URLs — ships with the package; no third-party data is bundled
// (decision 5, docs/adr/0010-catalog-only-distribution.md). A pack's data is downloaded
// from its source only when the user explicitly installs it.
//
// URLs were checked on 2026-12-24. Upstream repositories can move or change format;
// the install path validates every row and reports skipped rows rather than trusting
// the source blindly.

import type { MetadataPackDatasetInfo, MetadataPackId } from '../types/metadata';

export type MetadataPackCatalogEntry = {
  id: MetadataPackId;
  name: string;
  description: string;
  /** Human-readable source name shown before the user consents to the download. */
  source: string;
  sourceUrl: string;
  license: string;
  licenseUrl?: string;
  notes: string;
  datasets: readonly MetadataPackDatasetInfo[];
};

const TRUSTWALLET_TOKENLIST_BASE =
  'https://raw.githubusercontent.com/trustwallet/assets/master/blockchains';

const trustWalletTokenlist = (chainDir: string, chainId: number): MetadataPackDatasetInfo => ({
  label: `${chainDir} tokenlist.json`,
  chainId,
  url: `${TRUSTWALLET_TOKENLIST_BASE}/${chainDir}/tokenlist.json`,
});

const ETH_LABELS_ACCOUNTS_URL =
  'https://raw.githubusercontent.com/dawsbot/eth-labels/v1/data/csv/accounts.csv';

const FORTA_PHISHING_URL =
  'https://raw.githubusercontent.com/forta-network/labelled-datasets/main/labels/1/phishing_scams.csv';

export const METADATA_PACK_CATALOG: readonly MetadataPackCatalogEntry[] = [
  {
    id: 'token-logos',
    name: 'Token logos',
    description:
      'Address → logo image URL index for well-known tokens, served from a local file cache so token lists can show token icons.',
    source: 'Trust Wallet assets — per-chain tokenlist.json',
    sourceUrl: 'https://github.com/trustwallet/assets',
    license: 'MIT',
    licenseUrl: 'https://github.com/trustwallet/assets/blob/master/LICENSE',
    notes:
      'Installing downloads one tokenlist.json per chain (about 250 KB total). Logo images are fetched on demand from each token’s logoURI host (assets-cdn.trustwallet.com) and cached on the server under the metadata cache directory. Token addresses are sent to that CDN only for logos of tokens you view.',
    datasets: [
      trustWalletTokenlist('ethereum', 1),
      trustWalletTokenlist('smartchain', 56),
      trustWalletTokenlist('polygon', 137),
      trustWalletTokenlist('arbitrum', 42161),
      trustWalletTokenlist('optimism', 10),
      trustWalletTokenlist('base', 8453),
      trustWalletTokenlist('avalanchec', 43114),
      trustWalletTokenlist('fantom', 250),
      trustWalletTokenlist('zksync', 324),
      trustWalletTokenlist('linea', 59144),
    ],
  },
  {
    id: 'public-labels',
    name: 'Public address labels',
    description:
      'Community address labels (exchange deposit addresses, bridges, protocols, blocked addresses) merged into the address label table with source “pack”.',
    source: 'dawsbot/eth-labels — accounts.csv',
    sourceUrl: 'https://github.com/dawsbot/eth-labels',
    license: 'MIT',
    licenseUrl: 'https://github.com/dawsbot/eth-labels/blob/v1/LICENSE',
    notes:
      'Installing downloads accounts.csv (about 12 MB, ~144k rows across Ethereum, Base, Avalanche, Arbitrum, BSC, Optimism, Celo and Gnosis). Rows without a nameTag, malformed addresses and duplicate addresses are skipped. Built-in and your own labels take precedence; reinstalling replaces only the pack’s rows.',
    datasets: [{ label: 'accounts.csv', url: ETH_LABELS_ACCOUNTS_URL }],
  },
  {
    id: 'phishing-addresses',
    name: 'Phishing address set',
    description:
      'Known phishing-scam addresses from the Forta labelled datasets; a flagged address shows a risk warning on its address page.',
    source: 'forta-network/labelled-datasets — labels/1/phishing_scams.csv',
    sourceUrl: 'https://github.com/forta-network/labelled-datasets',
    license: 'MIT',
    licenseUrl: 'https://github.com/forta-network/labelled-datasets/blob/master/LICENSE',
    notes:
      'Installing downloads the Ethereum Mainnet phishing dataset (about 525 KB, ~6.7k addresses). A match shows a warning with the dataset tag; no match is not a safety claim — the list is partial and only covers addresses flagged at snapshot time.',
    datasets: [{ label: 'labels/1/phishing_scams.csv', chainId: 1, url: FORTA_PHISHING_URL }],
  },
];

export const METADATA_PACK_IDS: readonly MetadataPackId[] = METADATA_PACK_CATALOG.map(
  entry => entry.id,
);

export function getMetadataPackEntry(id: string): MetadataPackCatalogEntry | undefined {
  return METADATA_PACK_CATALOG.find(entry => entry.id === id);
}
