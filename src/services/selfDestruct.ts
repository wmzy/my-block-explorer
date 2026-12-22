import { join } from 'node:path';

import { db } from '../database/init';
import {
  collectTargetStats,
  pruneEmptyDirs,
  removeTargets,
  resolveServerUninstallTargets,
} from '../uninstall';
import { formatFileSize } from '../util/format';
import { errorMessage } from '../util/errorHandler';
import { watchService } from './WatchService';
import { abortAllJobs } from './jobRuntime';

export const SELF_DESTRUCT_GRACE_MS = 1500;

export { UNINSTALL_CONFIRM_PHRASE } from '../config/uninstallConfirm';

type Closer = () => Promise<void>;

let registeredCloser: Closer | null = null;

let scheduled = false;

export function registerSelfDestructCloser(closer: Closer): void {
  registeredCloser = closer;
}

export function scheduleSelfDestruct(
  options: { graceMs?: number; run?: () => Promise<void> } = {},
): boolean {
  if (scheduled) return false;
  scheduled = true;
  const { graceMs = SELF_DESTRUCT_GRACE_MS, run = () => runSelfDestruct() } = options;
  setTimeout(() => {
    void run().catch(error => {
      console.error('Self-destruct failed:', error);
      process.exit(1);
    });
  }, graceMs);
  return true;
}

export function resetSelfDestructState(): void {
  scheduled = false;
  registeredCloser = null;
}

export async function runSelfDestruct(options: {
  closer?: Closer | null;
  stopWatchers?: () => Promise<void>;
  closeMainDb?: () => Promise<void>;
  cwd?: string;
  databaseUrl?: string;
  collectStats?: typeof collectTargetStats;
  remove?: typeof removeTargets;
  prune?: typeof pruneEmptyDirs;
  log?: (line: string) => void;
  exit?: (code: number) => void;
} = {}): Promise<void> {
  const log = options.log ?? (() => {});
  const cwd = options.cwd ?? process.cwd();
  const databaseUrl = options.databaseUrl ?? process.env.DATABASE_URL;

  const step = async (name: string, fn: () => Promise<void> | void) => {
    try {
      await fn();
    } catch (error) {
      log(`Self-destruct: ${name} failed (${errorMessage(error)}) — continuing.`);
    }
  };

  log('Self-destruct: erasing this explorer’s data and shutting down.');
  await step('stop watchers', options.stopWatchers ?? (() => watchService.stop()));
  await step('abort background jobs', () => abortAllJobs());
  await step('close http server', async () => {
    await (options.closer ?? registeredCloser)?.();
  });
  await step('close main database', options.closeMainDb ?? (async () => void (await db.$client.end?.())));

  const collect = options.collectStats ?? collectTargetStats;
  const remove = options.remove ?? removeTargets;
  const prune = options.prune ?? pruneEmptyDirs;

  const targets = resolveServerUninstallTargets({ cwd, databaseUrl });
  const stats = (await collect(targets)).filter(entry => entry.exists);
  for (const entry of stats) {
    log(`Self-destruct: removing ${entry.target.path} — ${formatFileSize(entry.bytes)}.`);
  }
  const { results, freedBytes } = await remove(stats, cwd, { databaseUrl });
  for (const result of results) {
    if (result.removed) {
      log(`Self-destruct: removed ${result.target.label} (${formatFileSize(result.bytes)}).`);
    } else {
      log(`Self-destruct: FAILED to remove ${result.target.label}: ${result.error ?? 'unknown error'}`);
    }
  }
  log(`Self-destruct: freed ${formatFileSize(freedBytes)}.`);

  await prune([join(cwd, 'data')]);

  const exit = options.exit ?? ((code: number) => process.exit(code));
  exit(results.every(result => result.removed) ? 0 : 1);
}
