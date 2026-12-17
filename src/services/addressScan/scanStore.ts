import { and, count, desc, eq } from 'drizzle-orm';
import { db, sqlCountTotal } from '../../database/init';
import {
  addressScanJobs,
  addressScanFindings,
  addressScanInternalTxs,
  type AddressScanJobRecord,
  type AddressScanFindingRecord,
} from '../../database/schema';
// Reuses the heuristic discovery's own primitives — never a reimplementation.
import type { DiscoveredTransaction } from '../AddressService';
import { errorMessage } from '../../util/errorHandler';
// Shared startup-reconciliation resume-hint message (util/interruptedRow).
import { INTERRUPTED_BY_RESTART_MESSAGE } from '../../util/interruptedRow';
import { createLogger } from '../../server/logger';
import type { ScanJobStatus } from './scanModel';

const logger = createLogger('address-scan-service');

// ============================================
// DB row helpers
// ============================================

export const getScanJobRow = async (
  chainId: number,
  address: string,
): Promise<AddressScanJobRecord | null> => {
  const rows = await db
    .select()
    .from(addressScanJobs)
    .where(
      and(eq(addressScanJobs.chainId, chainId), eq(addressScanJobs.address, address.toLowerCase())),
    )
    .limit(1);
  return rows[0] ?? null;
};

export const getScanFindings = async (
  chainId: number,
  address: string,
  { limit = 500 }: { limit?: number } = {},
): Promise<AddressScanFindingRecord[]> =>
  db
    .select()
    .from(addressScanFindings)
    .where(
      and(
        eq(addressScanFindings.chainId, chainId),
        eq(addressScanFindings.address, address.toLowerCase()),
      ),
    )
    // Total order, newest block first (txHash desc breaks ties inside a
    // block): a bounded read is only deterministic with one. Callers
    // hydrate these rows into full envelopes over RPC, so the default
    // bound keeps a long walk's findings from costing one hydrate per row
    // on every read.
    .orderBy(desc(addressScanFindings.blockNumber), desc(addressScanFindings.txHash))
    .limit(limit);

export type ScanJobUpdate = Partial<{
  cursorBlock: bigint;
  txsFound: number;
  status: ScanJobStatus;
  errorMessage: string | null;
  tracesSupported: boolean | null;
  tracesRecorded: number;
}>;

// Loop writes are compare-and-set on status = 'running' whenever the loop
// must not clobber a row a concurrent pause/force-replace/delete already
// moved out of 'running' (a stale draining loop then no-ops instead of
// writing its cursor into a replacement job row).
export const updateScanJobRow = async (
  chainId: number,
  address: string,
  updates: ScanJobUpdate,
  options?: { onlyIfRunning?: boolean },
): Promise<void> => {
  const conditions = [
    eq(addressScanJobs.chainId, chainId),
    eq(addressScanJobs.address, address.toLowerCase()),
  ];
  if (options?.onlyIfRunning) conditions.push(eq(addressScanJobs.status, 'running'));
  await db
    .update(addressScanJobs)
    .set({ ...updates, updatedAt: new Date() })
    .where(and(...conditions));
};

// The ONE close-out for a failed walk, shared by the walk's own failure
// branches and the loop's outer rejection handler: the row flips to
// 'error' with the message, guarded by onlyIfRunning so a pause /
// force-replace / delete that already moved the row keeps its own
// lifecycle. Without the outer handler a throw anywhere after the running
// flip (RPC client, learned stride, baseline read, completion writes)
// left the row 'running' forever — the UI polled a job that never ended.
export const failScanJob = async (chainId: number, address: string, err: unknown): Promise<void> => {
  const message = errorMessage(err);
  logger.error({ err, chainId, address, message }, 'Address scan job errored');
  await updateScanJobRow(
    chainId,
    address,
    { status: 'error', errorMessage: message },
    { onlyIfRunning: true },
  );
};

export const countFindings = async (chainId: number, address: string): Promise<number> => {
  const rows = await db
    .select({ value: count() })
    .from(addressScanFindings)
    .where(
      and(
        eq(addressScanFindings.chainId, chainId),
        eq(addressScanFindings.address, address.toLowerCase()),
      ),
    );
  return sqlCountTotal(rows);
};

// Live count of recorded internal-tx rows — same idiom as countFindings;
// tracesRecorded on the job row is always a fresh count, never an
// increment (force-replace resets ride on the row rewrite).
export const countInternalTxs = async (chainId: number, address: string): Promise<number> => {
  const rows = await db
    .select({ value: count() })
    .from(addressScanInternalTxs)
    .where(
      and(
        eq(addressScanInternalTxs.chainId, chainId),
        eq(addressScanInternalTxs.address, address.toLowerCase()),
      ),
    );
  return sqlCountTotal(rows);
};

// DB handle a multi-statement write group runs on. DuckDB transactions are
// per-connection: a statement issued on the module-level `db` inside a
// db.transaction callback runs OUTSIDE the transaction, so every helper a
// transaction body uses takes the handle to run on (default: the module
// handle).
type ScanWriteHandle = Pick<typeof db, 'delete' | 'insert'>;

export const deleteFindings = async (
  chainId: number,
  address: string,
  executor: ScanWriteHandle = db,
): Promise<void> => {
  await executor
    .delete(addressScanFindings)
    .where(
      and(
        eq(addressScanFindings.chainId, chainId),
        eq(addressScanFindings.address, address.toLowerCase()),
      ),
    );
};

// Internal-tx rows share the findings' (chain, address) key prefix, so
// force-replace and job deletion remove them alongside findings.
export const deleteInternalTxs = async (
  chainId: number,
  address: string,
  executor: ScanWriteHandle = db,
): Promise<void> => {
  await executor
    .delete(addressScanInternalTxs)
    .where(
      and(
        eq(addressScanInternalTxs.chainId, chainId),
        eq(addressScanInternalTxs.address, address.toLowerCase()),
      ),
    );
};

export const persistFindings = async (
  chainId: number,
  address: string,
  txs: readonly DiscoveredTransaction[],
): Promise<void> => {
  if (txs.length === 0) return;
  const rows = txs.map(tx => ({
    chainId,
    address: address.toLowerCase(),
    txHash: tx.hash.toLowerCase() as `0x${string}`,
    blockNumber: tx.blockNumber,
  }));
  await db
    .insert(addressScanFindings)
    .values(rows)
    .onConflictDoNothing({
      target: [
        addressScanFindings.chainId,
        addressScanFindings.address,
        addressScanFindings.txHash,
      ],
    });
};

export const persistScanJobRow = async (
  values: typeof addressScanJobs.$inferInsert,
  executor: ScanWriteHandle = db,
): Promise<void> => {
  await executor
    .insert(addressScanJobs)
    .values(values)
    .onConflictDoUpdate({
      target: [addressScanJobs.chainId, addressScanJobs.address],
      set: {
        fromBlock: values.fromBlock,
        toBlock: values.toBlock,
        cursorBlock: values.cursorBlock,
        status: values.status,
        txsFound: values.txsFound,
        tracesRequested: values.tracesRequested,
        tracesSupported: values.tracesSupported,
        tracesRecorded: values.tracesRecorded,
        errorMessage: values.errorMessage,
        updatedAt: values.updatedAt,
      },
    });
};

/**
 * Rows stranded in 'running' by a dead process can never recover on
 * their own (the in-memory loop died with the process; resume only
 * accepts 'paused'). Flip them to 'error' with a resume hint, mirroring
 * EventIndexingService.reconcileInterruptedRanges. Idempotent by
 * construction. Startup wiring lives in api-app.ts.
 *
 * EVERY 'running' row flips (the same rule as
 * reconcileInterruptedRanges — see util/interruptedRow): the booting
 * process holds DuckDB's single-writer lock, so no peer can be walking a
 * row it finds at boot. The old freshness window existed for the removed
 * Vite-bridge topology and only stranded rows across fast restarts.
 */
export const reconcileInterruptedAddressScans = async (): Promise<void> => {
  await db
    .update(addressScanJobs)
    .set({
      status: 'error',
      errorMessage: INTERRUPTED_BY_RESTART_MESSAGE,
      updatedAt: new Date(),
    })
    // Unconditional: a row still 'running' at boot cannot belong to this
    // process (the single-writer lock is held for the whole boot).
    .where(eq(addressScanJobs.status, 'running'));
};
