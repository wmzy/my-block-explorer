// Periodic reorg reconciliation, owned by the running server (same
// lifecycle shape as the watch tick): a boot-time sweep alone is not
// enough, because finality trails the head by minutes — rows indexed while
// a block was still unfinalized can be orphaned by a reorg that settles
// long after the indexing job completed. The pass is safe to run at any
// time: it only reads unfinalized rows at or below the finalized head,
// verifies each receipt, and deletes/promotes (transient RPC errors leave
// rows untouched for the next pass).
//
// Cost control:
// - single-flight: a slow receipt sweep is never stacked by the next tick;
// - no candidates → no RPC (reconcileAllReorgedEvents queries the unfinalized
//   pairs first, so an empty index costs one cheap SELECT per tick);
// - the per-pass row cap lives in EventIndexingService (500), the same cap
//   the boot sweep uses.
//
// Import-time side effects: none. src/server.ts starts the interval after
// startup reconciliation and stops it before DuckDB closes.
import { reconcileAllReorgedEvents } from './EventIndexingService';
import { createLogger } from '../server/logger';

const logger = createLogger('reorg-reconciler');

/** Five minutes: finality epochs are ~13 minutes on mainnet; this bounds staleness well below that. */
export const REORG_RECONCILE_INTERVAL_MS = 5 * 60 * 1000;

let timer: ReturnType<typeof setInterval> | null = null;
let inFlight: Promise<void> | null = null;

const runPass = (): void => {
  if (inFlight !== null) return;
  inFlight = reconcileAllReorgedEvents()
    .catch(err => {
      // reconcileAllReorgedEvents already isolates per-contract failures;
      // this catch covers its own query/DB failure. Never reject into the
      // interval — an unhandled rejection is not a lifecycle event.
      logger.warn({ err }, 'Periodic reorg reconciliation pass failed');
    })
    .finally(() => {
      inFlight = null;
    });
};

/** Start the interval (idempotent). */
export function startReorgReconciler(
  intervalMs: number = REORG_RECONCILE_INTERVAL_MS,
): void {
  if (timer !== null) return;
  timer = setInterval(runPass, intervalMs);
  timer.unref?.();
  logger.info({ intervalMs }, 'Periodic reorg reconciliation started');
}

/**
 * Stop the interval and wait for an in-flight pass. A pass holds no job
 * registry entry (it writes only contract_events), so shutdown order is:
 * stop tickers → stop this pass → abort persisted walks → close DuckDB.
 */
export async function stopReorgReconciler(): Promise<void> {
  if (timer !== null) {
    clearInterval(timer);
    timer = null;
  }
  if (inFlight !== null) await inFlight;
}
