/**
 * Shared message for the startup reconciliation of rows stranded in an
 * active status by a dead process — the single home for the wording so
 * EventIndexingService.reconcileInterruptedRanges and
 * AddressScanService.reconcileInterruptedAddressScans cannot drift.
 *
 * Rule: boot reconciliation flips EVERY row in an active status
 * ('indexing' / 'running'). Freshness carries no information: DuckDB
 * allows one writer per file, so a row still active when this process
 * boots was left behind by a process that no longer exists. The old
 * two-minute staleness window existed for the removed Vite-bridge dev
 * topology (two processes on one file); keeping it only stranded rows
 * across fast restarts — a crash or a tsx-watch restart left ranges in
 * 'indexing' while Resume/Pause refused them until another restart
 * minutes later.
 */
export const INTERRUPTED_BY_RESTART_MESSAGE = 'Interrupted by server restart — resume to continue';
