// Local-data backup format v3 — the "your data is yours" portability
// layer. One JSON file (explorer-backup.json) carries everything the user
// authored or chose: the server-side address annotations (label + note in
// ONE row) and custom chains (fetched from the backend at export, replayed
// through the same write APIs at restore) plus this browser's localStorage
// preferences (theme, IPFS gateway, per-contract custom ABIs).
//
// v3 semantics: the watchlist and browser-private notes moved to the
// backend (watch subscriptions + address annotations), so new files export
// those browser sections empty. v1/v2 files stay importable: their note
// rows restore as label rows with a null label; their watchlist CANNOT be
// restored (the legacy list carried no chain id) and the restore summary
// reports the skipped count honestly.
//
// This module is the PURE layer: serialize (parts → file), parse
// (file → validated parts with typed errors — a malformed or
// wrong-version file fails honestly, never a partial guess), and the
// restore merge planner (file + a storage reader → the exact write
// plan). Everything impure (HTTP, localStorage scanning, Blob download,
// plan execution) lives in services/backupRestore.ts and the settings
// modal.
//
// Validation mirrors the app's own readers/writers so a round trip is
// lossless and a hand-edited file dies at parse time instead of
// half-restoring: address shape (util/watchlist.ts regex), theme values
// (themePreference.ts), the custom-abi key spelling views/Contract
// writes, the private-note key grammar (util/privateNotes.ts), and the
// label/note caps the write API (routes/labels.ts) enforces when the
// plan is replayed.
//
// Key constants and grammar regexes come from the localStorage manifest
// (util/storageKeys.ts) — the same literals the owners write and the
// export side scans with, so the three sides cannot drift apart.
// Label/note caps come from the ONE shared contract home
// (util/labelContract.ts, also consumed by routes/labels.ts): the
// restore PUTs every planned label, so a file that already violates the
// caps is rejected at parse time with a fixable message instead of N
// per-label 400s mid-restore.
import { LABEL_MAX_LENGTH, NOTE_MAX_LENGTH } from '@/util/labelContract';
// Address shape (0x + 40 hex chars) — the canonical regex from
// util/address.ts, the same shape tier every address surface uses.
import { HEX_ADDRESS_RE } from '@/util/address';
// Canonical record-shape guard (rejects arrays) — import-free leaf.
import { isRecord } from '@/util/isRecord';
import {
  CUSTOM_ABI_KEY_RE,
  IPFS_GATEWAY_STORAGE_KEY,
  THEME_STORAGE_KEY,
} from '@/util/storageKeys';
import { PRIVATE_NOTE_MAX_CHARS } from '@/util/privateNotes';
import { checksummedAddressOrNull } from '@/util/addressValidity';

// v3: watchlist/private notes are server-backed; their browser sections
// are empty in new files. v2 and v1 files stay importable.
export const BACKUP_VERSION = 3;

// Every format version this explorer restores. Anything older or newer is
// rejected whole (the unknown_version contract below) — sections are never
// partially salvaged from an unknown layout.
const SUPPORTED_BACKUP_VERSIONS: readonly number[] = [1, 2, 3];

// Legacy watchlist cap (be:watchlist v1/v2 files); the store itself was
// removed when the server watchlist became the single source of truth.
const LEGACY_WATCHLIST_MAX_ENTRIES = 25;

/** One address-label row exactly as GET /api/labels serves it. */
export type BackupLabelRow = {
  chainId: number;
  address: string;
  /** null = a note-only annotation (at least one of label/note is set) */
  label: string | null;
  note: string | null;
  source: 'builtin' | 'user';
  updatedAt: string | null;
};

/** One custom chain exactly as GET /api/chains/custom serves it (full-URL form). */
export type BackupCustomChainRow = {
  chainId: number;
  name: string;
  symbol: string;
  decimals: number;
  rpcUrl: string;
};

/** One per-contract custom ABI localStorage entry. */
export type BackupCustomAbi = { key: string; abi: string };

/**
 * One browser-local private note. Structured (NOT a raw storage key, the
 * way custom ABIs are): the restore rebuilds the key through
 * privateNoteStorageKey — chain id + a two-tier-validated, checksummed
 * address — so a hostile file has no key field to smuggle through and
 * every planned write lands inside the pinned `be:privateNote:` pattern.
 */
export type BackupPrivateNote = { chainId: number; address: string; note: string };

/**
 * Browser-local preferences. `null` means "not exported" (the key was
 * absent in the source browser) and restores to nothing — distinct from
 * an empty value, which would overwrite.
 */
export type BackupBrowserParts = {
  watchlist: string[] | null;
  theme: string | null;
  ipfsGateway: string | null;
  customAbis: BackupCustomAbi[];
  /** Browser-local private notes (v2+; v1 files parse with []). */
  privateNotes: BackupPrivateNote[];
};

// The manifest entry ids (util/storageKeys.ts) the browser section's
// five fields consume. The manifest decides WHAT export collects; this
// table — owned by the file format — decides where each collected family
// lands. An includeInBackup family absent here is collected but has no
// section to land in, and services/backupRestore.ts attributes that
// honestly instead of dropping it silently. Adding a section means a
// format version bump (see BACKUP_VERSION).
export const BACKUP_SECTION_ENTRY_IDS: readonly string[] = [
  'theme',
  'ipfsGateway',
  'customAbi',
];

/** The v3 backup file (what gets serialized to disk). */
export type BackupFile = {
  version: 3;
  exportedAt: string;
  labels: BackupLabelRow[];
  customChains: BackupCustomChainRow[];
  browser: BackupBrowserParts;
  /** Honest attribution for anything the export skipped (e.g. backend unreachable). */
  notes?: string[];
};

/** The gathered parts serializeBackup turns into a BackupFile. */
export type BackupParts = {
  labels: BackupLabelRow[];
  customChains: BackupCustomChainRow[];
  browser: BackupBrowserParts;
  notes?: string[];
};

/**
 * Assemble the v1 file. `now` is injectable so tests (and any future
 * deterministic tooling) can pin exportedAt.
 */
export function serializeBackup(parts: BackupParts, now: Date = new Date()): BackupFile {
  return {
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    labels: parts.labels,
    customChains: parts.customChains,
    browser: parts.browser,
    ...(parts.notes !== undefined && parts.notes.length > 0 ? { notes: parts.notes } : {}),
  };
}

export type ParseBackupError =
  | { kind: 'not_json'; message: string }
  | { kind: 'unknown_version'; message: string }
  | { kind: 'malformed'; message: string };

/** parseBackup result: validated parts, or a typed error — never both, never neither. */
export type ParsedBackup = { ok: true; file: BackupFile } | { ok: false; error: ParseBackupError };

const malformed = (message: string): ParsedBackup => ({
  ok: false,
  error: { kind: 'malformed', message },
});

/**
 * Shape guard for one label row (also used by the export collector to
 * guard GET /api/labels bodies — the backup row IS the API row). Null =
 * not a valid row; the caller decides reject-the-file vs skip-the-row.
 */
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

/** Shape guard for one custom-chain row (full-URL form). */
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

/**
 * Parse and fully validate a backup file. Honest failure contract: an
 * unparseable / wrong-version / malformed file rejects the WHOLE file
 * with one typed error — no section is salvaged into a partial restore.
 * Unknown extra keys are ignored (forward compatibility).
 */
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
  // Parsed files normalize to the CURRENT version: a v1 input has no
  // privateNotes section, so its validated form IS a v2 file with an
  // empty list (re-serializing it upgrades the file losslessly).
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

  const { browser } = raw;
  if (!isRecord(browser)) return malformed('browser must be an object.');
  const { watchlist, theme, ipfsGateway, customAbis } = browser;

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

  // Private notes: required as an array in v2, absent-by-definition in v1
  // (a v1 file carrying a bogus privateNotes section is STILL a v1 file —
  // v1 readers ignore unknown keys, and so do we; the section restores to
  // nothing rather than half-trusting hand-added v1 data).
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
      // Two-tier validation + checksum normalization: the planned write
      // key is built from THIS value, so a wrong-checksum or non-hex
      // address dies here instead of smuggling an off-pattern key.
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
      browser: {
        watchlist: parsedWatchlist,
        theme,
        ipfsGateway,
        customAbis: parsedAbis,
        privateNotes,
      },
      ...(notes !== undefined ? { notes } : {}),
    },
  };
}

/** One localStorage write the restore will perform. */
export type RestoreStorageWrite = {
  key: string;
  value: string;
  /** A different value is currently stored under the key (vs. the key being absent). */
  overwrites: boolean;
};

/** One label upsert the restore will PUT (address lowercased — storage-key convention). */
export type RestoreLabelPut = {
  chainId: number;
  address: string;
  /** null = a note-only annotation */
  label: string | null;
  note: string | null;
};

/** One custom-chain registration the restore will POST (the probe's chain id wins server-side). */
export type RestoreChainPost = {
  chainId: number;
  input: { rpcUrl: string; name?: string; symbol?: string; decimals?: number };
};

/** The exact set of writes a restore will perform — the confirmation dialog's content. */
export type RestorePlan = {
  storageWrites: RestoreStorageWrite[];
  labelPuts: RestoreLabelPut[];
  chainPosts: RestoreChainPost[];
  /**
   * v1/v2 watchlist entries that cannot be restored: the legacy list was
   * browser-wide and carried no chain id, so no honest subscription can be
   * derived. Reported in the restore summary instead of silently dropped.
   */
  legacyWatchlistSkipped: number;
};

/**
 * Merge planner: the backup plus a reader for the current localStorage
 * values produce the exact write plan. A browser already holding the
 * backup's value for a key gets NO write for it (the overwrites flag
 * then distinguishes "key absent" from "current value replaced").
 * Labels and chains are always planned in full — PUT/POST are the apps'
 * own idempotent upserts, and detecting "already equal" server-side
 * would cost one request per row for no behavioral difference.
 */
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

  const { watchlist, theme, ipfsGateway, customAbis, privateNotes } = file.browser;
  if (theme !== null) planWrite(THEME_STORAGE_KEY, theme);
  if (ipfsGateway !== null) planWrite(IPFS_GATEWAY_STORAGE_KEY, ipfsGateway);
  for (const { key, abi } of customAbis) planWrite(key, abi);
  // Legacy browser notes restore as annotations (label null). The stored
  // address was checksum-validated at parse time and is lowercased here
  // (the storage-key convention the PUT expects).

  return {
    storageWrites,
    labelPuts: [
      ...file.labels.map(l => ({
        chainId: l.chainId,
        // Storage keys are lowercase (project convention) and the PUT
        // checksum-validates mixed-case input — normalize once here so the
        // restore address doubles as the storage key.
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
    legacyWatchlistSkipped: watchlist?.length ?? 0,
  };
}
