import { reconcileAllReorgedEvents } from './EventIndexingService';
import { createLogger } from '../server/logger';

const logger = createLogger('reorg-reconciler');

export const REORG_RECONCILE_INTERVAL_MS = 5 * 60 * 1000;

let timer: ReturnType<typeof setInterval> | null = null;
let inFlight: Promise<void> | null = null;

const runPass = (): void => {
  if (inFlight !== null) return;
  inFlight = reconcileAllReorgedEvents()
    .catch(err => {
      logger.warn({ err }, 'Periodic reorg reconciliation pass failed');
    })
    .finally(() => {
      inFlight = null;
    });
};

export function startReorgReconciler(
  intervalMs: number = REORG_RECONCILE_INTERVAL_MS,
): void {
  if (timer !== null) return;
  timer = setInterval(runPass, intervalMs);
  timer.unref?.();
  logger.info({ intervalMs }, 'Periodic reorg reconciliation started');
}

export async function stopReorgReconciler(): Promise<void> {
  if (timer !== null) {
    clearInterval(timer);
    timer = null;
  }
  if (inFlight !== null) await inFlight;
}
