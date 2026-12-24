// Pure parsers for the optional metadata pack datasets (9.5): eth-labels accounts.csv,
// TrustWallet per-chain tokenlist.json and Forta phishing_scams.csv. No I/O, no DB —
// callers download the bytes and hand them here. Every malformed row is skipped and
// counted rather than trusted blindly (upstream repositories move and drift).

import { parseCsv } from '../util/csvParse';
import { LABEL_MAX_LENGTH, NOTE_MAX_LENGTH } from '../util/labelContract';

export type PackAddress = `0x${string}`;

export type ParsedEthLabelRow = {
  chainId: number;
  address: PackAddress;
  label: string;
  note: string | null;
  source: 'pack';
};

export type ParsedTokenLogoRow = {
  chainId: number;
  address: PackAddress;
  logoUri: string;
};

export type ParsedPhishingRow = {
  address: PackAddress;
  chainId: number;
  tag: string;
  labels: string;
};

export type ParsedRows<T> = {
  rows: T[];
  /** Input rows/entries dropped because they were malformed, empty or duplicates. */
  skipped: number;
};

export type ImageType = {
  contentType: string;
  ext: 'png' | 'jpg' | 'gif' | 'webp';
};

const HEX_ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

export const ETH_LABELS_COLUMNS = ['address', 'chainId', 'label', 'nameTag'] as const;
export const FORTA_PHISHING_COLUMNS = ['address', 'etherscan_tag', 'etherscan_labels'] as const;

const TRUNCATE_TAG_MAX = 128;
const TRUNCATE_LABELS_MAX = 64;
const TRUNCATE_NOTE_MAX = NOTE_MAX_LENGTH;

export function isHexAddress(value: unknown): value is PackAddress {
  return typeof value === 'string' && HEX_ADDRESS_RE.test(value);
}

export function isZeroAddress(address: string): boolean {
  return address.toLowerCase() === ZERO_ADDRESS;
}

/** Parse a positive integer chain id cell (digits only after trimming, safe integer, > 0). */
function parsePositiveChainId(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

type ColumnLookup = {
  /** Lowercased + trimmed header names, in column order. */
  names: string[];
  /** Index of a required column, or -1 when absent. */
  indexOf: (name: string) => number;
};

const buildColumnLookup = (header: readonly string[]): ColumnLookup => {
  const names = header.map(cell => cell.trim().toLowerCase());
  return {
    names,
    indexOf: name => names.indexOf(name.trim().toLowerCase()),
  };
};

const requireColumns = (
  columns: ColumnLookup,
  required: readonly string[],
  datasetLabel: string,
): Record<string, number> => {
  const indices: Record<string, number> = {};
  const missing: string[] = [];
  for (const name of required) {
    const index = columns.indexOf(name);
    if (index === -1) missing.push(name);
    else indices[name] = index;
  }
  if (missing.length > 0) {
    const headerList = columns.names.join(', ');
    throw new Error(
      `${datasetLabel} is missing required column(s): ${missing.join(', ')} (header: ${headerList})`,
    );
  }
  return indices;
};

export function parseEthLabelsAccountsCsv(text: string): ParsedRows<ParsedEthLabelRow> {
  const parsed = parseCsv(text);
  const columns = buildColumnLookup(parsed.header);
  const cols = requireColumns(columns, ETH_LABELS_COLUMNS, 'eth-labels accounts.csv');

  const rows: ParsedEthLabelRow[] = [];
  const seen = new Set<string>();
  let skipped = 0;

  for (const record of parsed.records) {
    if (record.cells.length !== columns.names.length) {
      skipped += 1;
      continue;
    }
    const rawAddress = record.cells[cols.address].trim();
    if (!isHexAddress(rawAddress)) {
      skipped += 1;
      continue;
    }
    const chainId = parsePositiveChainId(record.cells[cols.chainId]);
    if (chainId === null) {
      skipped += 1;
      continue;
    }
    const nameTag = record.cells[cols.nameTag].trim();
    if (nameTag === '') {
      skipped += 1;
      continue;
    }
    const address = rawAddress.toLowerCase() as PackAddress;
    const key = `${chainId}:${address}`;
    if (seen.has(key)) {
      skipped += 1;
      continue;
    }
    seen.add(key);

    const category = record.cells[cols.label].trim();
    const note =
      category !== '' ? `eth-labels category: ${category}`.slice(0, TRUNCATE_NOTE_MAX) : null;

    rows.push({
      chainId,
      address,
      label: nameTag.slice(0, LABEL_MAX_LENGTH),
      note,
      source: 'pack',
    });
  }

  return { rows, skipped };
}

export function parseTrustWalletTokenlist(
  json: unknown,
  datasetChainId: number,
): ParsedRows<ParsedTokenLogoRow> {
  if (typeof json !== 'object' || json === null || Array.isArray(json)) {
    throw new Error('TrustWallet tokenlist must be a JSON object');
  }
  const tokens = (json as { tokens?: unknown }).tokens;
  if (!Array.isArray(tokens)) {
    throw new Error('TrustWallet tokenlist is missing the tokens array');
  }
  if (!Number.isSafeInteger(datasetChainId) || datasetChainId <= 0) {
    throw new Error('parseTrustWalletTokenlist requires a positive integer datasetChainId');
  }

  const rows: ParsedTokenLogoRow[] = [];
  const seen = new Set<string>();
  let skipped = 0;

  for (const entry of tokens) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      skipped += 1;
      continue;
    }
    const token = entry as Record<string, unknown>;
    const rawAddress = typeof token.address === 'string' ? token.address.trim() : '';
    if (!isHexAddress(rawAddress) || isZeroAddress(rawAddress)) {
      skipped += 1;
      continue;
    }
    const entryChainId = token.chainId;
    const chainId =
      typeof entryChainId === 'number' && Number.isSafeInteger(entryChainId) && entryChainId > 0
        ? entryChainId
        : datasetChainId;

    const logoUri = typeof token.logoURI === 'string' ? token.logoURI.trim() : '';
    if (!isHttpsUrl(logoUri)) {
      skipped += 1;
      continue;
    }

    const address = rawAddress.toLowerCase() as PackAddress;
    const key = `${chainId}:${address}`;
    if (seen.has(key)) {
      skipped += 1;
      continue;
    }
    seen.add(key);

    rows.push({ chainId, address, logoUri });
  }

  return { rows, skipped };
}

export function parseFortaPhishingCsv(
  text: string,
  chainId: number,
): ParsedRows<ParsedPhishingRow> {
  if (!Number.isSafeInteger(chainId) || chainId <= 0) {
    throw new Error('parseFortaPhishingCsv requires a positive integer chainId');
  }
  const parsed = parseCsv(text);
  const columns = buildColumnLookup(parsed.header);
  const cols = requireColumns(columns, FORTA_PHISHING_COLUMNS, 'Forta phishing dataset');

  const rows: ParsedPhishingRow[] = [];
  const seen = new Set<string>();
  let skipped = 0;

  for (const record of parsed.records) {
    if (record.cells.length !== columns.names.length) {
      skipped += 1;
      continue;
    }
    const rawAddress = record.cells[cols.address].trim();
    if (!isHexAddress(rawAddress)) {
      skipped += 1;
      continue;
    }
    const address = rawAddress.toLowerCase() as PackAddress;
    if (seen.has(address)) {
      skipped += 1;
      continue;
    }
    seen.add(address);

    rows.push({
      address,
      chainId,
      tag: record.cells[cols.etherscan_tag].trim().slice(0, TRUNCATE_TAG_MAX),
      labels: record.cells[cols.etherscan_labels].trim().slice(0, TRUNCATE_LABELS_MAX),
    });
  }

  return { rows, skipped };
}

export function isHttpsUrl(value: string): boolean {
  if (value === '') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname !== '';
  } catch {
    return false;
  }
}

const startsWithBytes = (bytes: Uint8Array, expected: readonly number[]): boolean => {
  if (bytes.length < expected.length) return false;
  for (let index = 0; index < expected.length; index += 1) {
    if (bytes[index] !== expected[index]) return false;
  }
  return true;
};

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
const JPEG_MAGIC = [0xff, 0xd8, 0xff] as const;
const GIF87A_MAGIC = [0x47, 0x49, 0x46, 0x38, 0x37, 0x61] as const;
const GIF89A_MAGIC = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61] as const;
const RIFF_MAGIC = [0x52, 0x49, 0x46, 0x46] as const;
const WEBP_MAGIC = [0x57, 0x45, 0x42, 0x50] as const;

/**
 * Identify a raster image by magic bytes. Only PNG, JPEG, GIF and WebP pass — SVG and
 * anything else are rejected because the logo route serves the bytes to the browser.
 */
export function sniffImageType(bytes: Uint8Array): ImageType | null {
  if (startsWithBytes(bytes, PNG_MAGIC)) return { contentType: 'image/png', ext: 'png' };
  if (startsWithBytes(bytes, JPEG_MAGIC)) return { contentType: 'image/jpeg', ext: 'jpg' };
  if (startsWithBytes(bytes, GIF87A_MAGIC) || startsWithBytes(bytes, GIF89A_MAGIC)) {
    return { contentType: 'image/gif', ext: 'gif' };
  }
  if (
    bytes.length >= 12 &&
    startsWithBytes(bytes, RIFF_MAGIC) &&
    startsWithBytes(bytes.subarray(8), WEBP_MAGIC)
  ) {
    return { contentType: 'image/webp', ext: 'webp' };
  }
  return null;
}
