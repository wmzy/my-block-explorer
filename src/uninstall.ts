import { readdir, rm, rmdir, stat } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { parseMainDbPath } from './database/dbPath';
import { DEFAULT_PROBE_PORTS } from './config/discovery';
import { parseStrictInteger } from './util/strictInteger';
import { formatFileSize } from './util/format';
import { errorMessage } from './util/errorHandler';

export type UninstallTargetKind =
  | 'data-dir'
  | 'main-db'
  | 'main-db-wal'
  | 'chains'
  | 'solc-cache'
  | 'tmp-scratch';

export type UninstallTarget = {
  kind: UninstallTargetKind;
  path: string;
  label: string;
};

export type TargetStats = {
  target: UninstallTarget;
  exists: boolean;
  bytes: number;
  files: number;
};

type RemovalResult = {
  target: UninstallTarget;
  removed: boolean;
  bytes: number;
  error?: string;
};

export type UninstallOutcome =
  | 'no-data'
  | 'kept'
  | 'cleaned'
  | 'aborted-server-running'
  | 'partial-error';

type UninstallResult = {
  outcome: UninstallOutcome;
  stats: TargetStats[];
  freedBytes: number;
  runningPorts: number[];
};

export function defaultProbePorts(envPort: string | undefined): number[] {
  const ports = new Set<number>(DEFAULT_PROBE_PORTS);
  const parsed = parseStrictInteger(envPort);
  if (parsed !== null && parsed > 0 && parsed < 65536) ports.add(parsed);
  return [...ports].sort((a, b) => a - b);
}

function displayPath(path: string, cwd: string): string {
  const rel = relative(cwd, path);
  if (rel === '') return path;
  return rel.startsWith('..') || isAbsolute(rel) ? path : rel;
}

export function resolveUninstallTargets(options: {
  cwd: string;
  databaseUrl?: string;
  tmpRoot?: string;
}): UninstallTarget[] {
  const cwd = resolve(options.cwd);
  const raw = parseMainDbPath(options.databaseUrl);
  const mainDb =
    raw === ':memory:' ? null : isAbsolute(raw) ? raw : resolve(cwd, raw);
  const dataRoot = mainDb === null ? join(cwd, 'data') : dirname(mainDb);
  const scratch = join(options.tmpRoot ?? tmpdir(), 'block-explorer-contracts');
  const label = (path: string) => displayPath(path, cwd);

  if (dataRoot === join(cwd, 'data')) {
    return [
      { kind: 'data-dir', path: dataRoot, label: label(dataRoot) },
      { kind: 'tmp-scratch', path: scratch, label: label(scratch) },
    ];
  }

  const targets: UninstallTarget[] = [];
  if (mainDb !== null) {
    targets.push({ kind: 'main-db', path: mainDb, label: label(mainDb) });
    targets.push({
      kind: 'main-db-wal',
      path: `${mainDb}.wal`,
      label: label(`${mainDb}.wal`),
    });
  }
  const chains = join(cwd, 'data', 'chains');
  const solcCache = join(cwd, 'data', 'solc-cache');
  targets.push({ kind: 'chains', path: chains, label: label(chains) });
  targets.push({ kind: 'solc-cache', path: solcCache, label: label(solcCache) });
  targets.push({ kind: 'tmp-scratch', path: scratch, label: label(scratch) });
  return targets;
}

export function resolveServerUninstallTargets(options: {
  cwd?: string;
  databaseUrl?: string;
} = {}): UninstallTarget[] {
  return resolveUninstallTargets({
    cwd: options.cwd ?? process.cwd(),
    databaseUrl: options.databaseUrl ?? process.env.DATABASE_URL,
  });
}

const DEFAULT_DB_FILE_NAME = 'blockchain.db';
const SOLC_CACHE_DIR_NAME = 'solc-cache';
const CHAINS_DIR_NAME = 'chains';

async function hasPerChainDb(dir: string, depth: number): Promise<boolean> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return false;
  }
  for (const entry of entries) {
    if (entry.isFile() && entry.name.endsWith('.db')) return true;
    if (
      depth > 1 &&
      entry.isDirectory() &&
      (await hasPerChainDb(join(dir, entry.name), depth - 1))
    ) {
      return true;
    }
  }
  return false;
}

async function isExplorerDataDir(dir: string, databaseUrl?: string): Promise<boolean> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return false;
  }
  const names = new Set(entries.map(entry => entry.name));
  const rawMainDb = parseMainDbPath(databaseUrl);
  const mainDbName = rawMainDb === ':memory:' ? DEFAULT_DB_FILE_NAME : basename(rawMainDb);
  for (const name of new Set([mainDbName, DEFAULT_DB_FILE_NAME])) {
    if (names.has(name) || names.has(`${name}.wal`)) return true;
  }
  if (names.has(SOLC_CACHE_DIR_NAME)) return true;
  return hasPerChainDb(join(dir, CHAINS_DIR_NAME), 2);
}

async function uninstallTargetRefusal(
  target: UninstallTarget,
  databaseUrl?: string,
): Promise<string | null> {
  if (target.kind === 'data-dir') {
    if (await isExplorerDataDir(target.path, databaseUrl)) return null;
    return (
      `Refusing to remove ${target.path}: it does not look like my-block-explorer data ` +
      `(no ${DEFAULT_DB_FILE_NAME}, ${DEFAULT_DB_FILE_NAME}.wal, ${SOLC_CACHE_DIR_NAME}/, ` +
      `or ${CHAINS_DIR_NAME}/*.db inside). Delete it manually if you are sure it is ours.`
    );
  }
  if (target.kind === 'chains') {
    if (await hasPerChainDb(target.path, 2)) return null;
    return (
      `Refusing to remove ${target.path}: no per-chain DuckDB files (*.db) inside — ` +
      'not this explorer’s chains directory. Delete it manually if you are sure.'
    );
  }
  return null;
}

async function walkSize(path: string): Promise<{ bytes: number; files: number } | null> {
  let info;
  try {
    info = await stat(path);
  } catch {
    return null;
  }
  if (!info.isDirectory()) return { bytes: info.size, files: 1 };
  let bytes = 0;
  let files = 0;
  const stack: string[] = [path];
  while (stack.length > 0) {
    const dir = stack.pop() as string;
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const entryPath = join(dir, entry.name);
      if (entry.isDirectory()) stack.push(entryPath);
      else if (entry.isFile()) {
        files += 1;
        try {
          bytes += (await stat(entryPath)).size;
        } catch {
          // vanished between readdir and stat — nothing honest to add
        }
      }
    }
  }
  return { bytes, files };
}

export async function collectTargetStats(
  targets: readonly UninstallTarget[],
): Promise<TargetStats[]> {
  return Promise.all(
    targets.map(async target => {
      const walked = await walkSize(target.path);
      return {
        target,
        exists: walked !== null,
        bytes: walked?.bytes ?? 0,
        files: walked?.files ?? 0,
      };
    }),
  );
}

function assertRemovable(path: string, cwd: string): void {
  const resolved = resolve(path);
  const forbidden = new Set(['/', resolve(cwd), homedir(), tmpdir(), process.cwd()]);
  if (forbidden.has(resolved)) {
    throw new Error(`Refusing to remove protected path: ${resolved}`);
  }
}

export async function removeTargets(
  stats: readonly TargetStats[],
  cwd: string,
  options: { databaseUrl?: string } = {},
): Promise<{ results: RemovalResult[]; freedBytes: number }> {
  const results: RemovalResult[] = [];
  let freedBytes = 0;
  for (const { target, exists, bytes } of stats) {
    if (!exists) continue;
    try {
      assertRemovable(target.path, cwd);
      const refusal = await uninstallTargetRefusal(target, options.databaseUrl);
      if (refusal !== null) throw new Error(refusal);
      await rm(target.path, { recursive: true, force: true });
      results.push({ target, removed: true, bytes });
      freedBytes += bytes;
    } catch (error) {
      results.push({
        target,
        removed: false,
        bytes: 0,
        error: errorMessage(error),
      });
    }
  }
  return { results, freedBytes };
}

export async function pruneEmptyDirs(candidates: readonly string[]): Promise<void> {
  for (const dir of new Set(candidates)) {
    try {
      await rmdir(dir);
    } catch {
      // not empty / vanished / locked — fine, an empty leftover dir is inert
    }
  }
}

export async function probeRunningServers(options?: {
  ports?: readonly number[];
  host?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}): Promise<number[]> {
  const ports = options?.ports ?? defaultProbePorts(process.env.PORT);
  const host = options?.host ?? '127.0.0.1';
  const timeoutMs = options?.timeoutMs ?? 800;
  const fetchImpl = options?.fetchImpl ?? fetch;
  const probed = await Promise.all(
    ports.map(async port => {
      try {
        await fetchImpl(`http://${host}:${port}/api/health`, {
          signal: AbortSignal.timeout(timeoutMs),
        });
        return port;
      } catch {
        return null;
      }
    }),
  );
  return probed.filter((port): port is number => port !== null);
}

export async function runUninstall(options: {
  cwd: string;
  databaseUrl?: string;
  assumeYes?: boolean;
  force?: boolean;
  tmpRoot?: string;
  prompt?: (question: string) => Promise<boolean>;
  log?: (line: string) => void;
  fetchImpl?: typeof fetch;
}): Promise<UninstallResult> {
  const log = options.log ?? (() => {});
  const cwd = resolve(options.cwd);

  const targets = resolveUninstallTargets({
    cwd,
    databaseUrl: options.databaseUrl,
    tmpRoot: options.tmpRoot,
  });
  const stats = await collectTargetStats(targets);
  const existing = stats.filter(entry => entry.exists);

  if (existing.length === 0) {
    log(`No my-block-explorer data found under ${cwd} — nothing to clean.`);
    return { outcome: 'no-data', stats, freedBytes: 0, runningPorts: [] };
  }

  log(`my-block-explorer data under ${cwd}:`);
  for (const entry of existing) {
    const files = entry.files === 1 ? '1 file' : `${entry.files} files`;
    log(`  ${entry.target.path}  —  ${formatFileSize(entry.bytes)} (${files})`);
  }
  const totalBytes = existing.reduce((sum, entry) => sum + entry.bytes, 0);
  log(`  Total: ${formatFileSize(totalBytes)}`);

  for (const entry of existing) {
    const refusal = await uninstallTargetRefusal(entry.target, options.databaseUrl);
    if (refusal !== null) {
      log('');
      log(refusal);
      log('Nothing was deleted.');
      return { outcome: 'partial-error', stats, freedBytes: 0, runningPorts: [] };
    }
  }

  const runningPorts = options.force
    ? []
    : await probeRunningServers({ fetchImpl: options.fetchImpl });
  if (runningPorts.length > 0) {
    const list = runningPorts.map(port => `:${port}`).join(', ');
    log('');
    log(
      `A server appears to be running on ${list} — it holds the database files open.`,
    );
    log('Stop it first, or re-run with --force to delete anyway.');
    return { outcome: 'aborted-server-running', stats, freedBytes: 0, runningPorts };
  }

  let deleteData: boolean;
  if (options.assumeYes === true) {
    deleteData = true;
  } else if (options.prompt === undefined) {
    log('');
    log('Non-interactive session — data kept (pass --yes to delete without asking).');
    return { outcome: 'kept', stats, freedBytes: 0, runningPorts: [] };
  } else {
    deleteData = await options.prompt(
      'Delete this data? This cannot be undone. [y/N] ',
    );
  }

  if (!deleteData) {
    log('Keeping the data — nothing was deleted.');
    return { outcome: 'kept', stats, freedBytes: 0, runningPorts: [] };
  }

  const { results, freedBytes } = await removeTargets(existing, cwd, {
    databaseUrl: options.databaseUrl,
  });
  for (const result of results) {
    if (result.removed) {
      log(`Removed ${result.target.label} (${formatFileSize(result.bytes)})`);
    } else {
      log(`FAILED to remove ${result.target.label}: ${result.error ?? 'unknown error'}`);
    }
  }
  log(`Freed ${formatFileSize(freedBytes)}.`);

  await pruneEmptyDirs([
    join(cwd, 'data'),
    ...existing
      .filter(entry => entry.target.kind === 'main-db')
      .map(entry => dirname(entry.target.path)),
  ]);

  const outcome: UninstallOutcome = results.every(result => result.removed)
    ? 'cleaned'
    : 'partial-error';
  return { outcome, stats, freedBytes, runningPorts: [] };
}
