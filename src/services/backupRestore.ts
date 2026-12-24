import { get, isBackendUnreachable } from '@/util/http';
import { ApiError } from '@/util/apiError';
import { readThemePreference } from '@/themePreference';
import { getIpfsGateway } from '@/services/nftMetadata';
import { saveAddressLabel } from '@/services/labels';
import { addCustomChain } from '@/services/customChains';
import { saveRpcConfig } from '@/util/rpcConfigService';
import {
  BACKUP_SECTION_ENTRY_IDS,
  parseBackupChainRow,
  parseBackupLabelRow,
  parseBackupRpcConfigRow,
  type BackupRpcConfigRow,
  serializeBackup,
  type BackupBrowserParts,
  type BackupCustomChainRow,
  type BackupLabelRow,
  type BackupParts,
  type RestorePlan,
} from '@/util/localBackup';
import {
  PRIVATE_NOTE_KEY_RE,
  STORAGE_KEY_MANIFEST,
  type StorageKeyManifestEntry,
} from '@/util/storageKeys';
import { readStorageItem } from '@/util/storageAccess';
import { errorMessage, sleep } from '@/util/errorHandler';
import { LOCALE_STORAGE_KEY } from '@/util/storageKeys';
import { readStoredLocale, syncLocaleFromStorage } from '@/i18n/locale';

const BACKUP_FILENAME = 'explorer-backup.json';

const LEGACY_WATCHLIST_STORAGE_KEY = 'be:watchlist';

const countLegacyPrivateNotes = (): number => {
  let count = 0;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key !== null && PRIVATE_NOTE_KEY_RE.test(key)) count += 1;
    }
  } catch {
    // Storage unavailable — nothing to count.
  }
  return count;
};

const WRITE_POST_RETRY_MS = 12_000;

export async function collectBackupParts(): Promise<BackupParts> {
  const notes: string[] = [];
  const note = (line: string): void => {
    if (!notes.includes(line)) notes.push(line);
  };

  let labels: BackupLabelRow[] = [];
  try {
    const body = await get<unknown>('/api/labels');
    const rows =
      typeof body === 'object' &&
      body !== null &&
      Array.isArray((body as Record<string, unknown>).labels)
        ? ((body as Record<string, unknown>).labels as unknown[])
        : null;
    if (rows === null) {
      note('labels skipped — the backend returned a malformed body');
    } else {
      // Public-pack labels are re-installable from the metadata pack catalog — exporting
      // them into a backup would turn tens of thousands of pack rows into user labels on
      // restore. Only built-in and user labels belong in a backup.
      let packRows = 0;
      const exportable: unknown[] = [];
      for (const row of rows) {
        if (
          typeof row === 'object' &&
          row !== null &&
          (row as Record<string, unknown>).source === 'pack'
        ) {
          packRows += 1;
          continue;
        }
        exportable.push(row);
      }
      if (packRows > 0) {
        note(
          `${packRows} public-pack label(s) skipped — reinstall the metadata pack on the Ops page instead`,
        );
      }
      const parsedRows = exportable.map(row => parseBackupLabelRow(row));
      if (parsedRows.some(row => row === null)) {
        note('some label rows skipped — malformed backend response');
      }
      labels = parsedRows.filter((row): row is BackupLabelRow => row !== null);
    }
  } catch (error) {
    if (isBackendUnreachable(error)) {
      note('server data skipped — backend unreachable');
    } else if (error instanceof ApiError && error.status === 403) {
      note(
        'labels skipped — admin token required (save it under "Admin token", then retry the export)',
      );
    } else {
      note(`labels skipped — ${errorMessage(error, 'unknown error')}`);
    }
  }

  const customChains: BackupCustomChainRow[] = [];
  try {
    const body = await get<unknown>('/api/chains/custom');
    const rows =
      typeof body === 'object' &&
      body !== null &&
      Array.isArray((body as Record<string, unknown>).chains)
        ? ((body as Record<string, unknown>).chains as unknown[])
        : null;
    if (rows === null) {
      note('custom chains skipped — the backend returned a malformed body');
    } else {
      let redacted = 0;
      let malformed = 0;
      for (const row of rows) {
        const parsed = parseBackupChainRow(row);
        if (parsed === null) {
          malformed += 1;
          continue;
        }
        const urlRedacted =
          typeof row === 'object' &&
          row !== null &&
          (row as Record<string, unknown>).urlRedacted === true;
        if (urlRedacted) {
          redacted += 1;
          continue;
        }
        customChains.push(parsed);
      }
      if (redacted > 0) {
        note(
          `${redacted} custom chain(s) skipped — RPC URL redacted for this browser (open the explorer via localhost or a trusted origin to include them)`,
        );
      }
      if (malformed > 0) {
        note(`${malformed} custom chain row(s) skipped — malformed backend response`);
      }
    }
  } catch (error) {
    if (isBackendUnreachable(error)) {
      note('server data skipped — backend unreachable');
    } else {
      note(`custom chains skipped — ${errorMessage(error, 'unknown error')}`);
    }
  }

  const rpcConfigs: BackupRpcConfigRow[] = [];
  try {
    const body = await get<unknown>('/api/rpc-configs');
    const rows =
      typeof body === 'object' &&
      body !== null &&
      Array.isArray((body as Record<string, unknown>).configs)
        ? ((body as Record<string, unknown>).configs as unknown[])
        : null;
    if (rows === null) {
      note('RPC endpoint overrides skipped — the backend returned a malformed body');
    } else {
      let redacted = 0;
      let malformedRows = 0;
      for (const row of rows) {
        const urlRedacted =
          typeof row === 'object' &&
          row !== null &&
          (row as Record<string, unknown>).urlRedacted === true;
        if (urlRedacted) {
          redacted += 1;
          continue;
        }
        const parsed = parseBackupRpcConfigRow(row);
        if (parsed === null) {
          malformedRows += 1;
          continue;
        }
        rpcConfigs.push(parsed);
      }
      if (redacted > 0) {
        note(
          `${redacted} RPC endpoint override(s) skipped — RPC URL redacted for this browser (open the explorer via localhost or a trusted origin to include them)`,
        );
      }
      if (malformedRows > 0) {
        note(`${malformedRows} RPC endpoint override row(s) skipped — malformed backend response`);
      }
    }
  } catch (error) {
    if (isBackendUnreachable(error)) {
      note('server data skipped — backend unreachable');
    } else if (error instanceof ApiError && error.status === 403) {
      note(
        'RPC endpoint overrides skipped — admin token required (save it under "Admin token", then retry the export)',
      );
    } else {
      note(`RPC endpoint overrides skipped — ${errorMessage(error, 'unknown error')}`);
    }
  }

  const browser = collectBrowserParts(notes);
  return {
    labels,
    customChains,
    rpcConfigs,
    browser,
    ...(notes.length > 0 ? { notes } : {}),
  };
}

type ScannedFamily = { exact: string | null } | { scanned: string[] };

function scanStorageByManifest(
  manifest: readonly StorageKeyManifestEntry[],
): Map<string, ScannedFamily> {
  const families = new Map<string, ScannedFamily>();
  let snapshot: string[] | null = null;
  const snapshotKeys = (): string[] => {
    if (snapshot !== null) return snapshot;
    snapshot = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key !== null) snapshot.push(key);
      }
    } catch {
      // Storage unavailable (private mode) — nothing to scan.
    }
    return snapshot;
  };
  for (const entry of manifest) {
    if (!entry.includeInBackup) continue;
    if (entry.kind === 'exact') {
      families.set(entry.id, { exact: readStorageItem(entry.key) });
    } else if (entry.kind === 'prefix') {
      families.set(entry.id, {
        scanned: snapshotKeys().filter(key => key.startsWith(entry.prefix)),
      });
    } else {
      families.set(entry.id, {
        scanned: snapshotKeys().filter(key => entry.pattern.test(key)),
      });
    }
  }
  return families;
}

const exactValue = (families: Map<string, ScannedFamily>, id: string): string | null => {
  const family = families.get(id);
  return family !== undefined && 'exact' in family ? family.exact : null;
};

const scannedKeys = (families: Map<string, ScannedFamily>, id: string): string[] => {
  const family = families.get(id);
  return family !== undefined && 'scanned' in family ? family.scanned : [];
};

export function collectBrowserParts(
  notes: string[],
  manifest: readonly StorageKeyManifestEntry[] = STORAGE_KEY_MANIFEST,
): BackupBrowserParts {
  const families = scanStorageByManifest(manifest);

  const customAbis: BackupBrowserParts['customAbis'] = [];
  for (const key of scannedKeys(families, 'customAbi')) {
    const abi = readStorageItem(key);
    if (abi !== null) customAbis.push({ key, abi });
  }
  let legacyWatchlistCount = 0;
  const legacyWatchlistRaw = readStorageItem(LEGACY_WATCHLIST_STORAGE_KEY);
  if (legacyWatchlistRaw !== null) {
    try {
      const parsed: unknown = JSON.parse(legacyWatchlistRaw);
      if (Array.isArray(parsed)) legacyWatchlistCount = parsed.length;
    } catch {
      // Corrupt legacy value: nothing exportable, nothing counted.
    }
  }
  if (legacyWatchlistCount > 0) {
    notes.push(
      `${legacyWatchlistCount} legacy browser watchlist entr${legacyWatchlistCount === 1 ? 'y' : 'ies'} not exported — watching is server-backed now; re-add them in the Watchlist panel`,
    );
  }
  const legacyNoteCount = countLegacyPrivateNotes();
  if (legacyNoteCount > 0) {
    notes.push(
      `${legacyNoteCount} legacy browser-only note${legacyNoteCount === 1 ? '' : 's'} not exported — notes now live in address annotations; move them from each Address page (old backups still restore note rows as annotations)`,
    );
  }

  for (const entry of manifest) {
    if (!entry.includeInBackup || BACKUP_SECTION_ENTRY_IDS.includes(entry.id)) continue;
    const family = families.get(entry.id);
    const collected =
      family === undefined
        ? 0
        : 'exact' in family
          ? family.exact !== null
            ? 1
            : 0
          : family.scanned.length;
    if (collected === 0) continue;
    notes.push(
      `${entry.id} skipped — ${collected} stored value(s) not exported: flagged includeInBackup but the backup format has no section for this key family yet (add one in util/localBackup.ts)`,
    );
  }

  return {
    watchlist: null,
    theme: exactValue(families, 'theme') === null ? null : readThemePreference(),
    // Only an explicit choice travels; an auto-detected default is per-browser.
    locale: exactValue(families, 'locale') === null ? null : readStoredLocale(),
    ipfsGateway: exactValue(families, 'ipfsGateway') === null ? null : getIpfsGateway(),
    customAbis,
    privateNotes: [],
  };
}

export function exportBackupFile(parts: BackupParts): void {
  const file = serializeBackup(parts);
  const blob = new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = BACKUP_FILENAME;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export type RestoreReport = {
  storage: {
    written: number;
    failures: Array<{ key: string; message: string }>;
  };
  labels: {
    attempted: number;
    restored: number;
    adminDenied: boolean;
    failures: Array<{ address: string; message: string }>;
  };
  chains: {
    attempted: number;
    registered: number;
    adminDenied: boolean;
    failures: Array<{ name: string; message: string }>;
  };
  rpcConfigs: {
    attempted: number;
    restored: number;
    adminDenied: boolean;
    failures: Array<{ name: string; message: string }>;
  };
  legacyWatchlistSkipped: number;
};

export async function executeRestore(plan: RestorePlan): Promise<RestoreReport> {
  const report: RestoreReport = {
    storage: { written: 0, failures: [] },
    labels: { attempted: plan.labelPuts.length, restored: 0, adminDenied: false, failures: [] },
    chains: { attempted: plan.chainPosts.length, registered: 0, adminDenied: false, failures: [] },
    rpcConfigs: {
      attempted: plan.rpcConfigPosts.length,
      restored: 0,
      adminDenied: false,
      failures: [],
    },
    legacyWatchlistSkipped: plan.legacyWatchlistSkipped,
  };

  for (const write of plan.storageWrites) {
    try {
      localStorage.setItem(write.key, write.value);
      report.storage.written += 1;
    } catch (error) {
      report.storage.failures.push({ key: write.key, message: errorMessage(error, 'unknown error') });
    }
  }

  // A restored language choice takes effect immediately instead of waiting for a reload.
  if (plan.storageWrites.some(write => write.key === LOCALE_STORAGE_KEY)) {
    syncLocaleFromStorage();
  }

  for (const item of plan.labelPuts) {
    try {
      await saveAddressLabel(item.chainId, item.address, item.label, item.note);
      report.labels.restored += 1;
    } catch (error) {
      if (error instanceof ApiError && error.status === 403) {
        report.labels.adminDenied = true;
      } else {
        report.labels.failures.push({
          address: `${item.address} (chain ${item.chainId})`,
          message: errorMessage(error, 'unknown error'),
        });
      }
    }
  }

  for (const item of plan.chainPosts) {
    const name = item.input.name ?? `chain ${item.chainId}`;
    try {
      await addCustomChain(item.input);
      report.chains.registered += 1;
    } catch (error) {
      if (error instanceof ApiError && error.status === 429) {
        await sleep(WRITE_POST_RETRY_MS);
        try {
          await addCustomChain(item.input);
          report.chains.registered += 1;
          continue;
        } catch {
          // Fall through and report the original failure.
        }
      }
      if (error instanceof ApiError && error.status === 403) {
        report.chains.adminDenied = true;
      } else {
        report.chains.failures.push({ name, message: errorMessage(error, 'unknown error') });
      }
    }
  }

  for (const item of plan.rpcConfigPosts) {
    const name = `${item.input.name} (chain ${item.input.chainId})`;
    try {
      await saveRpcConfig(item.input);
      report.rpcConfigs.restored += 1;
    } catch (error) {
      if (error instanceof ApiError && error.status === 429) {
        await sleep(WRITE_POST_RETRY_MS);
        try {
          await saveRpcConfig(item.input);
          report.rpcConfigs.restored += 1;
          continue;
        } catch {
          // Fall through and report the original failure.
        }
      }
      if (error instanceof ApiError && error.status === 403) {
        report.rpcConfigs.adminDenied = true;
      } else {
        report.rpcConfigs.failures.push({
          name,
          message: errorMessage(error, 'unknown error'),
        });
      }
    }
  }

  return report;
}
