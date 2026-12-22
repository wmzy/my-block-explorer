import { readdir, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { sql } from 'drizzle-orm';
import { addressScanJobs, db, indexingRanges } from '../database/init';
import { parseMainDbPath } from '../database/dbPath';
import { appVersion } from '../version';

export function summarizeFiles(files: readonly { bytes: number }[]): {
  files: number;
  bytes: number;
} {
  let bytes = 0;
  for (const file of files) bytes += file.bytes;
  return { files: files.length, bytes };
}

export function deriveChainFileMeta(
  chainType: string,
  fileName: string,
): { chainType: string; name: string; chainId: number | null } {
  const stem = fileName.toLowerCase().endsWith('.db') ? fileName.slice(0, -'.db'.length) : fileName;
  const separator = stem.lastIndexOf('-');
  if (separator !== -1) {
    const tail = stem.slice(separator + 1);
    if (tail !== '' && /^\d+$/.test(tail)) {
      const chainId = Number(tail);
      if (Number.isSafeInteger(chainId)) {
        return { chainType, name: stem.slice(0, separator), chainId };
      }
    }
  }
  return { chainType, name: stem, chainId: null };
}

export function countByStatus(
  rows: readonly { status: string; count?: number | string }[],
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const row of rows) {
    const weight = row.count === undefined ? 1 : Number(row.count);
    const safe = Number.isFinite(weight) ? Math.trunc(weight) : 0;
    out[row.status] = (out[row.status] ?? 0) + safe;
  }
  return out;
}

export function groupCountsByChain(
  rows: readonly { chainId: number | string; status: string; count?: number | string }[],
): Array<{ chainId: number; statuses: Record<string, number>; total: number }> {
  const byChain = new Map<number, Array<{ status: string; count?: number | string }>>();
  for (const row of rows) {
    const chainId = Number(row.chainId);
    if (!Number.isSafeInteger(chainId)) continue;
    const existing = byChain.get(chainId);
    if (existing === undefined) {
      byChain.set(chainId, [{ status: row.status, count: row.count }]);
    } else {
      existing.push({ status: row.status, count: row.count });
    }
  }
  return [...byChain.entries()]
    .map(([chainId, chainRows]) => {
      const statuses = countByStatus(chainRows);
      let total = 0;
      for (const count of Object.values(statuses)) total += count;
      return { chainId, statuses, total };
    })
    .sort((a, b) => a.chainId - b.chainId);
}

type ChainDbFile = {
  chainType: string;
  name: string;
  chainId: number | null;
  bytes: number;
  mtime: string;
};

type StorageSummary = {
  mainDbBytes: number | null;
  perChainDbFiles: ChainDbFile[];
  solcCache: { files: number; bytes: number };
};

type IndexingSummary = {
  total: number;
  chains: Array<{ chainId: number; statuses: Record<string, number>; total: number }>;
};

type WatchSubscriptionSummary = {
  chainId: number;
  address: string;
  webhookConfigured: boolean;
};

type WatchSummary = {
  total: number;
  subscriptions: WatchSubscriptionSummary[];
};

type DeepScanSummary = {
  total: number;
  byStatus: Record<string, number>;
};

type MetaSummary = {
  version: string;
  uptimeSeconds: number;
  timestamp: string;
};

const listDir = async (path: string): Promise<string[]> => {
  try {
    return await readdir(path);
  } catch {
    return [];
  }
};

const fileSize = async (path: string): Promise<number | null> => {
  try {
    return (await stat(path)).size;
  } catch {
    return null;
  }
};

export async function collectStorageSummary(): Promise<StorageSummary> {
  const mainDbPath = parseMainDbPath(process.env.DATABASE_URL);
  const dataRoot = dirname(mainDbPath);
  const chainsRoot = join(dataRoot, 'chains');

  const mainDbBytes = await fileSize(mainDbPath);

  const perChainDbFiles: ChainDbFile[] = [];
  const chainTypes = (await listDir(chainsRoot)).sort();
  for (const chainType of chainTypes) {
    const files = (await listDir(join(chainsRoot, chainType)))
      .filter(fileName => fileName.toLowerCase().endsWith('.db'))
      .sort();
    for (const fileName of files) {
      try {
        const info = await stat(join(chainsRoot, chainType, fileName));
        perChainDbFiles.push({
          ...deriveChainFileMeta(chainType, fileName),
          bytes: info.size,
          mtime: info.mtime.toISOString(),
        });
      } catch {
        // Vanished between the readdir and the stat: nothing honest to
        // report for it — skip rather than emit a zero size.
      }
    }
  }

  const solcCacheFiles: Array<{ bytes: number }> = [];
  const solcCacheRoot = join(dataRoot, 'solc-cache');
  for (const entry of await listDir(solcCacheRoot)) {
    const bytes = await fileSize(join(solcCacheRoot, entry));
    if (bytes !== null) solcCacheFiles.push({ bytes });
  }

  return {
    mainDbBytes,
    perChainDbFiles,
    solcCache: summarizeFiles(solcCacheFiles),
  };
}

export async function collectIndexingSummary(): Promise<IndexingSummary> {
  const rows = await db
    .select({
      chainId: indexingRanges.chainId,
      status: indexingRanges.status,
      count: sql<number>`count(*)`,
    })
    .from(indexingRanges)
    .groupBy(indexingRanges.chainId, indexingRanges.status);

  const chains = groupCountsByChain(rows);
  let total = 0;
  for (const chain of chains) total += chain.total;
  return { total, chains };
}

export async function collectWatchSummary(): Promise<WatchSummary> {
  const result: unknown = await db.execute(
    sql`select chain_id, address, webhook_url from watch_subscriptions order by chain_id, address`,
  );
  const rows: unknown[] = Array.isArray(result) ? result : [];

  const subscriptions: WatchSubscriptionSummary[] = [];
  for (const row of rows) {
    if (typeof row !== 'object' || row === null) continue;
    const record = row as Record<string, unknown>;
    const chainId = Number(record.chain_id);
    if (!Number.isSafeInteger(chainId)) continue;
    subscriptions.push({
      chainId,
      address: typeof record.address === 'string' ? record.address : String(record.address),
      webhookConfigured: typeof record.webhook_url === 'string' && record.webhook_url.trim() !== '',
    });
  }
  return { total: subscriptions.length, subscriptions };
}

export async function collectDeepScanSummary(): Promise<DeepScanSummary> {
  const rows = await db
    .select({
      status: addressScanJobs.status,
      count: sql<number>`count(*)`,
    })
    .from(addressScanJobs)
    .groupBy(addressScanJobs.status);

  const byStatus = countByStatus(rows);
  let total = 0;
  for (const count of Object.values(byStatus)) total += count;
  return { total, byStatus };
}

export function collectMetaSummary(): MetaSummary {
  return {
    version: appVersion(),
    uptimeSeconds: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
  };
}
