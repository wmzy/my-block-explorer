// `my-block-explorer uninstall` — data cleanup, shared by the CLI and the
// in-server flow (POST /api/ops/uninstall via services/selfDestruct.ts).
// Import-direction invariant: this module must never import server-graph
// modules (only the import-free leaves database/dbPath and config/
// discovery) and must never be
// re-exported through the src/util barrel (the browser bundle can pull
// that) — the CLI imports it BEFORE deciding to start a server, and any
// server-graph import would construct the DuckDB adapter, whose
// constructor mkdirs data/, fabricating the very thing this command
// measures. Being imported BY the api-app graph is fine and now by
// design: that graph already constructs the adapter, so nothing new is
// fabricated.
//
// Honesty rules (same posture as OpsService): only the paths the explorer
// itself writes are enumerated — the main DuckDB file (via DATABASE_URL,
// same parse as the adapter), the always-cwd-based legacy data/chains files
// under data/chains/, the solc wasm cache under data/solc-cache/, and the
// open-in-IDE scratch dir under the OS tmpdir. Nothing is deleted without
// an explicit yes; a non-interactive session keeps data by default; a
// server that answers on the discovery ports blocks deletion (DuckDB holds
// the files open — deleting under a live writer leaves it writing to
// unlinked inodes) unless --force is passed.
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
  /** Absolute path on disk. */
  path: string;
  /** Display form — cwd-relative when the path lives under cwd. */
  label: string;
};

export type TargetStats = {
  target: UninstallTarget;
  exists: boolean;
  /** Recursive byte total; 0 for a missing path. */
  bytes: number;
  /** Recursive regular-file count; 0 for a missing path. */
  files: number;
};

export type RemovalResult = {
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

export type UninstallResult = {
  outcome: UninstallOutcome;
  /** Stats for every enumerated target (missing ones included, exists:false). */
  stats: TargetStats[];
  freedBytes: number;
  runningPorts: number[];
};

/**
 * Ports the frontend's auto-discovery scans — where our server lives.
 * One home (config/discovery.ts, an import-free leaf) shared with the
 * browser hook; the CLI's server-running guard consumes the same list.
 */

/** Probe ports + the PORT env override, de-duplicated, ascending. */
export function defaultProbePorts(envPort: string | undefined): number[] {
  const ports = new Set<number>(DEFAULT_PROBE_PORTS);
  // Strict decimal parse: parseInt() accepted a valid prefix, so
  // PORT=8201abc probed 8201 — and probing a port the env never named is
  // what refuses deletion ("a server is running"). '1e3' and '0x1a' are
  // worse: they read as 1 and 26, two ports the operator never set.
  const parsed = parseStrictInteger(envPort);
  if (parsed !== null && parsed > 0 && parsed < 65536) ports.add(parsed);
  return [...ports].sort((a, b) => a - b);
}

function displayPath(path: string, cwd: string): string {
  const rel = relative(cwd, path);
  if (rel === '') return path;
  return rel.startsWith('..') || isAbsolute(rel) ? path : rel;
}

/**
 * Enumerate everything the explorer may have written. Pure — no fs.
 *
 * Default layout (main db under `<cwd>/data`): the whole `data/` dir is one
 * target, covering the main db, its `.wal` sibling, `chains/` and
 * `solc-cache/`. A custom DATABASE_URL outside that layout removes the main
 * db (+ its `.wal`) individually — the per-chain DBs and solc cache are
 * always cwd-based regardless of DATABASE_URL, so they stay separate
 * targets. `:memory:` main DBs have no file to remove.
 */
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

/**
 * The in-server resolution — ONE function for both halves of the /ops
 * flow: the preview route (routes/ops.ts) and the execute path
 * (services/selfDestruct.ts) call it, so the paths the preview lists are
 * the paths the erase removes. Before this the preview omitted
 * DATABASE_URL and enumerated the DEFAULT data/ layout while the executor
 * resolved the custom DATABASE_URL — the dialog could describe, and then
 * delete, a different set of paths.
 *
 * `cwd`/`databaseUrl` exist only so tests can pin them; production passes
 * nothing and gets this process's real cwd + the DATABASE_URL it opened.
 */
export function resolveServerUninstallTargets(options: {
  cwd?: string;
  databaseUrl?: string;
} = {}): UninstallTarget[] {
  return resolveUninstallTargets({
    cwd: options.cwd ?? process.cwd(),
    databaseUrl: options.databaseUrl ?? process.env.DATABASE_URL,
  });
}

/** The adapter's default main-db file name inside data/ (DATABASE_URL unset). */
const DEFAULT_DB_FILE_NAME = 'blockchain.db';
// data/ entries that only this tool creates. The whole-data-dir target is
// deleted as a tree, so ownership must be provable from its CONTENT.
const SOLC_CACHE_DIR_NAME = 'solc-cache';
const CHAINS_DIR_NAME = 'chains';

/** Is there a *.db file at `dir` or one level below it? */
async function hasPerChainDb(dir: string, depth: number): Promise<boolean> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return false;
  }
  for (const entry of entries) {
    if (entry.isFile() && entry.name.endsWith('.db')) return true;
    // The legacy layout nests one level (chains/<network>/<name>-<id>.db);
    // the depth bound keeps a foreign tree from costing a full walk.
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

/**
 * True when `dir` provably holds this explorer's data: the main DuckDB file
 * (resolved from DATABASE_URL, same parse as the adapter) or its .wal, the
 * solc wasm cache, or a chains/ tree with per-chain .db files. A foreign
 * directory — another project's data/, or the cwd of an unrelated repo —
 * matches none of them.
 */
export async function isExplorerDataDir(dir: string, databaseUrl?: string): Promise<boolean> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return false; // missing/unreadable: nothing to claim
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

/**
 * Why a data target may NOT be deleted, or null when it provably belongs to
 * this tool. Enforced inside removeTargets for BOTH removal paths (CLI and
 * the in-server self-destruct), and checked up front by runUninstall so the
 * operator is not prompted about a deletion that would be refused.
 *
 * --yes/--force deliberately do NOT bypass this: they answer "are you
 * sure", not "is this directory ours". The hazard this closes: with a
 * DATABASE_URL pointing elsewhere (or a cwd that is not an explorer
 * checkout), `uninstall --yes` used to `rm -rf` whatever `<cwd>/data` was —
 * including another project's data directory.
 */
export async function uninstallTargetRefusal(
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

/** Recursive size/file count of one path; null-ish absence → {exists:false}. */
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
      continue; // vanished mid-walk: count what we saw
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
      // symlinks and other odd types: not counted, never followed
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

/** Defense in depth: refuse paths we must never rm -rf. */
function assertRemovable(path: string, cwd: string): void {
  const resolved = resolve(path);
  const forbidden = new Set(['/', resolve(cwd), homedir(), tmpdir(), process.cwd()]);
  if (forbidden.has(resolved)) {
    throw new Error(`Refusing to remove protected path: ${resolved}`);
  }
}

/**
 * Remove the given (existing) targets. Missing targets are skipped rather
 * than counted as errors; per-target failures surface in the result so one
 * locked file (a live writer on Windows, a permission issue) never hides
 * the rest.
 *
 * Every tree target (data-dir, chains) must pass uninstallTargetRefusal
 * first: a directory without this tool's markers is refused even when the
 * caller was told yes/--force (see the guard's doc comment).
 */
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

/** rmdir a fixed candidate list if empty; failures are cosmetic, swallowed. */
export async function pruneEmptyDirs(candidates: readonly string[]): Promise<void> {
  for (const dir of new Set(candidates)) {
    try {
      await rmdir(dir);
    } catch {
      // not empty / vanished / locked — fine, an empty leftover dir is inert
    }
  }
}

/**
 * Which probe ports answer /api/health with ANY HTTP response. Any response
 * (not just 200) counts: something is listening on an explorer discovery
 * port, and --force exists for the false-positive case.
 */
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

// Byte sizes in the uninstall summary: the shared util/format
// formatFileSize (2-decimal units, PB-extending, non-finite guard) — the
// same figure the in-app ops card and services/selfDestruct.ts show.

/**
 * The uninstall flow, with every side effect injectable (prompt, log, fetch)
 * so tests drive the real decision logic. Deletion only ever happens on an
 * explicit yes — `assumeYes`, or the prompt answering true. No prompt
 * (non-interactive session) keeps the data and says how to override.
 */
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
    // The ABSOLUTE, resolved path: this is the exact tree the next step
    // erases. A cwd-relative "data" label can hide a surprise (the incident
    // the ownership guard closes printed "data" while erasing another
    // project's data/ directory).
    log(`  ${entry.target.path}  —  ${formatFileSize(entry.bytes)} (${files})`);
  }
  const totalBytes = existing.reduce((sum, entry) => sum + entry.bytes, 0);
  log(`  Total: ${formatFileSize(totalBytes)}`);

  // Ownership guard, BEFORE the running-server probe and the prompt: a
  // directory that lacks this tool's markers is not ours to erase, and
  // --yes/--force answer "are you sure", not "is this ours". Refusing here
  // (rather than per-target inside removeTargets) means nothing is deleted
  // at all — no partial erase to explain. removeTargets re-checks, so the
  // in-server self-destruct path is guarded by the same rule.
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

  // Cosmetic: drop the now-empty data/ dir (custom layout: the custom db's
  // parent) so an uninstalled explorer leaves no husk behind.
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
