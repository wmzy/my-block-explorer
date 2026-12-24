import { LABEL_MAX_LENGTH, NOTE_MAX_LENGTH } from '@/util/labelContract';
import { HEX_ADDRESS_RE } from '@/util/address';
import { isRecord } from '@/util/isRecord';
import { parseHttpUrl } from '@/util/validation';
import {
  CUSTOM_ABI_KEY_RE,
  IPFS_GATEWAY_STORAGE_KEY,
  LOCALE_STORAGE_KEY,
  THEME_STORAGE_KEY,
} from '@/util/storageKeys';
import { PRIVATE_NOTE_MAX_CHARS } from '@/util/privateNotes';
import { checksummedAddressOrNull } from '@/util/addressValidity';

export const BACKUP_VERSION = 4;

const SUPPORTED_BACKUP_VERSIONS: readonly number[] = [1, 2, 3, 4];

const LEGACY_WATCHLIST_MAX_ENTRIES = 25;

export type BackupLabelRow = {
  chainId: number;
  address: string;
  label: string | null;
  note: string | null;
  source: 'builtin' | 'user';
  updatedAt: string | null;
};

export type BackupCustomChainRow = {
  chainId: number;
  name: string;
  symbol: string;
  decimals: number;
  rpcUrl: string;
};

export type BackupRpcConfigRow = {
  chainId: number;
  name: string;
  url: string;
  supportsHistory: boolean | null;
  maxEventRange: number | null;
};

export type BackupCustomAbi = { key: string; abi: string };

export type BackupPrivateNote = { chainId: number; address: string; note: string };

export type BackupBrowserParts = {
  watchlist: string[] | null;
  theme: string | null;
  /** Explicit language choice (`en` | `zh-CN`); null when never picked. */
  locale: string | null;
  ipfsGateway: string | null;
  customAbis: BackupCustomAbi[];
  privateNotes: BackupPrivateNote[];
};

export const BACKUP_SECTION_ENTRY_IDS: readonly string[] = [
  'theme',
  'locale',
  'ipfsGateway',
  'customAbi',
];

type BackupFile = {
  version: 4;
  exportedAt: string;
  labels: BackupLabelRow[];
  customChains: BackupCustomChainRow[];
  rpcConfigs: BackupRpcConfigRow[];
  browser: BackupBrowserParts;
  notes?: string[];
};

export type BackupParts = {
  labels: BackupLabelRow[];
  customChains: BackupCustomChainRow[];
  rpcConfigs: BackupRpcConfigRow[];
  browser: BackupBrowserParts;
  notes?: string[];
};

export function serializeBackup(parts: BackupParts, now: Date = new Date()): BackupFile {
  return {
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    labels: parts.labels,
    customChains: parts.customChains,
    rpcConfigs: parts.rpcConfigs,
    browser: parts.browser,
    ...(parts.notes !== undefined && parts.notes.length > 0 ? { notes: parts.notes } : {}),
  };
}

type ParseBackupError =
  | { kind: 'not_json'; message: string }
  | { kind: 'unknown_version'; message: string }
  | { kind: 'malformed'; message: string };

type ParsedBackup = { ok: true; file: BackupFile } | { ok: false; error: ParseBackupError };

const malformed = (message: string): ParsedBackup => ({
  ok: false,
  error: { kind: 'malformed', message },
});

export function parseBackupLabelRow(row: unknown): BackupLabelRow | null {
  if (!isRecord(row)) return null;
  const { chainId, address, label, note, source, updatedAt } = row;
  if (typeof chainId !== 'number' || !Number.isInteger(chainId) || chainId <= 0) return null;
  if (typeof address !== 'string' || !HEX_ADDRESS_RE.test(address)) return null;
  if (label !== null && typeof label !== 'string') return null;
  if (typeof label === 'string' && label.trim().length > LABEL_MAX_LENGTH) return null;
  if (note !== null && typeof note !== 'string') return null;
  if (typeof note === 'string' && note.length > NOTE_MAX_LENGTH) return null;
  const normalizedLabel = typeof label === 'string' && label.trim() !== '' ? label : null;
  const normalizedNote = typeof note === 'string' && note.trim() !== '' ? note : null;
  if (normalizedLabel === null && normalizedNote === null) return null;
  if (source !== 'builtin' && source !== 'user') return null;
  if (updatedAt !== null && typeof updatedAt !== 'string') return null;
  return { chainId, address, label: normalizedLabel, note: normalizedNote, source, updatedAt };
}

export function parseBackupChainRow(row: unknown): BackupCustomChainRow | null {
  if (!isRecord(row)) return null;
  const { chainId, name, symbol, decimals, rpcUrl } = row;
  if (typeof chainId !== 'number' || !Number.isInteger(chainId) || chainId <= 0) return null;
  if (typeof name !== 'string' || name.length === 0) return null;
  if (typeof symbol !== 'string' || symbol.length === 0) return null;
  if (typeof decimals !== 'number' || !Number.isInteger(decimals) || decimals < 0) return null;
  if (typeof rpcUrl !== 'string' || rpcUrl.length === 0) return null;
  return { chainId, name, symbol, decimals, rpcUrl };
}

export function parseBackupRpcConfigRow(row: unknown): BackupRpcConfigRow | null {
  if (!isRecord(row)) return null;
  const { chainId, name, url, supportsHistory, maxEventRange } = row;
  if (typeof chainId !== 'number' || !Number.isInteger(chainId) || chainId <= 0) return null;
  if (typeof name !== 'string' || name.trim().length === 0 || name.length > 255) return null;
  if (typeof url !== 'string' || url.length === 0 || url.length > 500) return null;
  if (!parseHttpUrl(url).ok) return null;
  if (supportsHistory !== null && supportsHistory !== undefined && typeof supportsHistory !== 'boolean') {
    return null;
  }
  if (
    maxEventRange !== null &&
    maxEventRange !== undefined &&
    (typeof maxEventRange !== 'number' || !Number.isInteger(maxEventRange) || maxEventRange <= 0)
  ) {
    return null;
  }
  return {
    chainId,
    name,
    url,
    supportsHistory: typeof supportsHistory === 'boolean' ? supportsHistory : null,
    maxEventRange: typeof maxEventRange === 'number' ? maxEventRange : null,
  };
}

export function parseBackup(json: string): ParsedBackup {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return { ok: false, error: { kind: 'not_json', message: 'The file is not valid JSON.' } };
  }
  if (!isRecord(raw)) return malformed('The backup must be a JSON object.');

  if (typeof raw.version !== 'number' || !SUPPORTED_BACKUP_VERSIONS.includes(raw.version)) {
    const found =
      raw.version === undefined
        ? 'missing'
        : `got ${JSON.stringify(raw.version) ?? 'an unknown value'}`;
    return {
      ok: false,
      error: {
        kind: 'unknown_version',
        message: `Unsupported backup format version (${found}) — this explorer restores version ${SUPPORTED_BACKUP_VERSIONS.join(' and ')} files.`,
      },
    };
  }
  const sourceVersion = raw.version;

  const { exportedAt } = raw;
  if (typeof exportedAt !== 'string' || exportedAt.length === 0) {
    return malformed('exportedAt must be a non-empty ISO timestamp string.');
  }

  if (!Array.isArray(raw.labels)) return malformed('labels must be an array.');
  const labelRows: unknown[] = raw.labels;
  const labels: BackupLabelRow[] = [];
  for (let i = 0; i < labelRows.length; i++) {
    const parsed = parseBackupLabelRow(labelRows[i]);
    if (parsed === null) {
      return malformed(
        `labels[${i}] is not a valid row — expected {chainId, address, label (1-${LABEL_MAX_LENGTH} chars), note (≤${NOTE_MAX_LENGTH} chars or null), source ('builtin'|'user'), updatedAt}.`,
      );
    }
    labels.push(parsed);
  }

  if (!Array.isArray(raw.customChains)) return malformed('customChains must be an array.');
  const chainRows: unknown[] = raw.customChains;
  const customChains: BackupCustomChainRow[] = [];
  for (let i = 0; i < chainRows.length; i++) {
    const parsed = parseBackupChainRow(chainRows[i]);
    if (parsed === null) {
      return malformed(
        `customChains[${i}] is not a valid row — expected {chainId, name, symbol, decimals, rpcUrl}.`,
      );
    }
    customChains.push(parsed);
  }

  const rpcConfigs: BackupRpcConfigRow[] = [];
  if (sourceVersion >= 4) {
    if (!Array.isArray(raw.rpcConfigs)) return malformed('rpcConfigs must be an array.');
    const configRows: unknown[] = raw.rpcConfigs;
    const seenChains = new Set<number>();
    for (let i = 0; i < configRows.length; i += 1) {
      const parsed = parseBackupRpcConfigRow(configRows[i]);
      if (parsed === null) {
        return malformed(
          `rpcConfigs[${i}] is not a valid row — expected {chainId, name, url (http(s)), supportsHistory (boolean|null), maxEventRange (positive integer|null)}.`,
        );
      }
      if (seenChains.has(parsed.chainId)) {
        return malformed(
          `rpcConfigs[${i}].chainId is duplicated — one RPC endpoint override per chain.`,
        );
      }
      seenChains.add(parsed.chainId);
      rpcConfigs.push(parsed);
    }
  }

  const { browser } = raw;
  if (!isRecord(browser)) return malformed('browser must be an object.');
  const { watchlist, theme, locale, ipfsGateway, customAbis } = browser;

  let parsedWatchlist: string[] | null = null;
  if (watchlist !== null && watchlist !== undefined) {
    if (!Array.isArray(watchlist)) return malformed('browser.watchlist must be an array or null.');
    const entries: unknown[] = watchlist;
    if (entries.length > LEGACY_WATCHLIST_MAX_ENTRIES) {
      return malformed(`browser.watchlist exceeds the ${LEGACY_WATCHLIST_MAX_ENTRIES}-entry cap.`);
    }
    const validated: string[] = [];
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      if (typeof entry !== 'string' || !HEX_ADDRESS_RE.test(entry)) {
        return malformed(`browser.watchlist[${i}] is not a hex address.`);
      }
      validated.push(entry);
    }
    parsedWatchlist = validated;
  }

  if (theme !== null && theme !== 'light' && theme !== 'dark' && theme !== 'system') {
    return malformed('browser.theme must be "light", "dark", "system" or null.');
  }
  // `locale` is additive inside backup v4: older files omit it and parse as null.
  let parsedLocale: string | null = null;
  if (locale !== undefined && locale !== null) {
    if (locale !== 'en' && locale !== 'zh-CN') {
      return malformed('browser.locale must be "en", "zh-CN" or null.');
    }
    parsedLocale = locale;
  }
  if (ipfsGateway !== null && (typeof ipfsGateway !== 'string' || ipfsGateway.length === 0)) {
    return malformed('browser.ipfsGateway must be a non-empty string or null.');
  }

  if (!Array.isArray(customAbis)) return malformed('browser.customAbis must be an array.');
  const abiRows: unknown[] = customAbis;
  const parsedAbis: BackupCustomAbi[] = [];
  const seenAbiKeys = new Set<string>();
  for (let i = 0; i < abiRows.length; i++) {
    const row = abiRows[i];
    if (
      !isRecord(row) ||
      typeof row.key !== 'string' ||
      typeof row.abi !== 'string' ||
      row.abi.length === 0
    ) {
      return malformed(`browser.customAbis[${i}] must be an {key, abi} object.`);
    }
    if (!CUSTOM_ABI_KEY_RE.test(row.key)) {
      return malformed(
        `browser.customAbis[${i}].key must match custom-abi:<chainId>:<lowercase address> — arbitrary localStorage keys cannot be restored.`,
      );
    }
    if (seenAbiKeys.has(row.key)) {
      return malformed(`browser.customAbis[${i}].key is duplicated.`);
    }
    seenAbiKeys.add(row.key);
    parsedAbis.push({ key: row.key, abi: row.abi });
  }

  const privateNotes: BackupPrivateNote[] = [];
  if (sourceVersion >= 2 && browser.privateNotes !== undefined && browser.privateNotes !== null) {
    if (!Array.isArray(browser.privateNotes)) {
      return malformed('browser.privateNotes must be an array.');
    }
    const noteRows: unknown[] = browser.privateNotes;
    const seenNotes = new Set<string>();
    for (let i = 0; i < noteRows.length; i++) {
      const row = noteRows[i];
      if (!isRecord(row)) {
        return malformed(`browser.privateNotes[${i}] must be a {chainId, address, note} object.`);
      }
      const { chainId, address, note } = row;
      if (typeof chainId !== 'number' || !Number.isInteger(chainId) || chainId <= 0) {
        return malformed(`browser.privateNotes[${i}].chainId must be a positive integer.`);
      }
      if (typeof address !== 'string' || typeof note !== 'string') {
        return malformed(`browser.privateNotes[${i}] must carry string address and note fields.`);
      }
      const checksummed = checksummedAddressOrNull(address);
      if (checksummed === null) {
        return malformed(
          `browser.privateNotes[${i}].address must be a valid address (0x + 40 hex chars, correct EIP-55 checksum when mixed-case).`,
        );
      }
      const trimmed = note.trim();
      if (trimmed.length < 1 || trimmed.length > PRIVATE_NOTE_MAX_CHARS) {
        return malformed(
          `browser.privateNotes[${i}].note must be 1-${PRIVATE_NOTE_MAX_CHARS} characters after trimming.`,
        );
      }
      const dedupeKey = `${chainId}:${checksummed.toLowerCase()}`;
      if (seenNotes.has(dedupeKey)) {
        return malformed(
          `browser.privateNotes[${i}] duplicates an earlier note for the same address.`,
        );
      }
      seenNotes.add(dedupeKey);
      privateNotes.push({ chainId, address: checksummed, note: trimmed });
    }
  }

  let notes: string[] | undefined;
  if (raw.notes !== undefined) {
    if (!Array.isArray(raw.notes) || raw.notes.some(n => typeof n !== 'string')) {
      return malformed('notes must be an array of strings.');
    }
    notes = raw.notes as string[];
  }

  return {
    ok: true,
    file: {
      version: BACKUP_VERSION,
      exportedAt,
      labels,
      customChains,
      rpcConfigs,
      browser: {
        watchlist: parsedWatchlist,
        theme,
        locale: parsedLocale,
        ipfsGateway,
        customAbis: parsedAbis,
        privateNotes,
      },
      ...(notes !== undefined ? { notes } : {}),
    },
  };
}

export type RestoreStorageWrite = {
  key: string;
  value: string;
  overwrites: boolean;
};

export type RestoreLabelPut = {
  chainId: number;
  address: string;
  label: string | null;
  note: string | null;
};

export type RestoreChainPost = {
  chainId: number;
  input: { rpcUrl: string; name?: string; symbol?: string; decimals?: number };
};

export type RestoreRpcConfigPost = {
  input: {
    chainId: number;
    name: string;
    url: string;
    supportsHistory?: boolean;
    maxEventRange?: number;
  };
};

export type RestorePlan = {
  storageWrites: RestoreStorageWrite[];
  labelPuts: RestoreLabelPut[];
  chainPosts: RestoreChainPost[];
  rpcConfigPosts: RestoreRpcConfigPost[];
  legacyWatchlistSkipped: number;
};

export function planRestore(
  file: BackupFile,
  readStored: (key: string) => string | null,
): RestorePlan {
  const storageWrites: RestoreStorageWrite[] = [];
  const planWrite = (key: string, value: string): void => {
    const current = readStored(key);
    if (current === value) return;
    storageWrites.push({ key, value, overwrites: current !== null });
  };

  const { watchlist, theme, locale, ipfsGateway, customAbis, privateNotes } = file.browser;
  if (theme !== null) planWrite(THEME_STORAGE_KEY, theme);
  if (locale !== null) planWrite(LOCALE_STORAGE_KEY, locale);
  if (ipfsGateway !== null) planWrite(IPFS_GATEWAY_STORAGE_KEY, ipfsGateway);
  for (const { key, abi } of customAbis) planWrite(key, abi);

  return {
    storageWrites,
    labelPuts: [
      ...file.labels.map(l => ({
        chainId: l.chainId,
        address: l.address.toLowerCase(),
        label: l.label,
        note: l.note,
      })),
      ...privateNotes.map(n => ({
        chainId: n.chainId,
        address: n.address.toLowerCase(),
        label: null,
        note: n.note,
      })),
    ],
    chainPosts: file.customChains.map(c => ({
      chainId: c.chainId,
      input: { rpcUrl: c.rpcUrl, name: c.name, symbol: c.symbol, decimals: c.decimals },
    })),
    rpcConfigPosts: file.rpcConfigs.map(row => ({
      input: {
        chainId: row.chainId,
        name: row.name,
        url: row.url,
        ...(row.supportsHistory === null ? {} : { supportsHistory: row.supportsHistory }),
        ...(row.maxEventRange === null ? {} : { maxEventRange: row.maxEventRange }),
      },
    })),
    legacyWatchlistSkipped: watchlist?.length ?? 0,
  };
}
