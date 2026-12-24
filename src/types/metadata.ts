// Wire types for metadata packs (9.5): catalog status, install results, phishing flags and
// label CSV import results. Shared by the backend routes/services and the browser client.

export type MetadataPackId = 'token-logos' | 'public-labels' | 'phishing-addresses';

export type MetadataPackDatasetInfo = {
  /** Human label for the dataset (filename or per-chain name). */
  label: string;
  /** Chain id the dataset describes (absent for multi-chain datasets). */
  chainId?: number;
  /** Absolute https URL downloaded only when the user explicitly installs the pack. */
  url: string;
};

export type MetadataPackStatus = {
  id: string;
  name: string;
  description: string;
  source: string;
  sourceUrl: string;
  license: string;
  licenseUrl?: string;
  notes: string;
  datasets: readonly MetadataPackDatasetInfo[];
  /** True when the pack is installed in this explorer's database. */
  installed: boolean;
  /** ISO-8601 UTC timestamps from the install row (null when not installed). */
  installedAt: string | null;
  updatedAt: string | null;
  /** Rows the installed pack contributed (null when not installed). */
  itemCount: number | null;
  /** False for a row installed from an earlier catalog entry that no longer exists. */
  inCatalog: boolean;
};

export type MetadataPacksResponse = {
  packs: MetadataPackStatus[];
};

export type MetadataPackDatasetResult = {
  label: string;
  accepted: number;
  skipped: number;
};

export type MetadataPackInstallResponse = {
  pack: MetadataPackStatus;
  accepted: number;
  skipped: number;
  datasets: MetadataPackDatasetResult[];
  durationMs: number;
};

export type PhishingFlag = {
  /** Etherscan tag recorded by the dataset (e.g. Fake_Phishing3901). */
  tag: string;
  /** Dataset label column (e.g. phish-hack). */
  labels: string;
  /** Chain the dataset entry came from (1 = Ethereum Mainnet for the Forta pack). */
  sourceChainId: number;
};

export type LabelsImportInvalidRow = {
  /** 1-based physical line of the first row of the invalid record. */
  line: number;
  reason: string;
};

export type LabelsImportResponse = {
  imported: number;
  invalid: number;
  invalidRows: LabelsImportInvalidRow[];
};
