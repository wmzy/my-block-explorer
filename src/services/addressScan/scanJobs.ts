import { and, eq } from 'drizzle-orm';
import { db } from '../../database/init';
import { addressScanJobs, type AddressScanJobRecord } from '../../database/schema';
import { rpcManager } from '../RpcManager';
import {
  decideScanJobCreation,
  initialCursorBlock,
  isScanJobStatus,
  planCatchup,
  resolveScanBounds,
  type ScanBoundInput,
  type ScanJobStatus,
} from './scanModel';
import {
  deleteFindings,
  deleteInternalTxs,
  getScanJobRow,
  persistScanJobRow,
  updateScanJobRow,
} from './scanStore';
import {
  ensureScanRunning,
  isScanJobActive,
  removeFromScanQueue,
  runningScanJobs,
  scanJobKey,
} from './scanWalk';

// ============================================
// Job lifecycle operations (route surface)
// ============================================

export type CreateScanJobResult =
  | { outcome: 'created'; job: AddressScanJobRecord; started: Promise<void> | null }
  | { outcome: 'idempotent'; job: AddressScanJobRecord; started: Promise<void> | null }
  | { outcome: 'conflict'; message: string };

/**
 * POST /scan semantics: resolve tag bounds ONCE against the chain, then
 * create / return-idempotent / conflict / force-replace. includeTraces
 * persists as tracesRequested on create AND on force-replace (a reset
 * walk re-asks the provider; tracesSupported drops back to unprobed and
 * recorded rows are wiped with the findings); the idempotent path leaves
 * the stored row alone. `started` is the background walk's completion
 * promise when this call started (or restarted) a loop, null when the
 * job queued or no loop was needed — routes ignore it, tests await it
 * for deterministic runs.
 */

export const createOrReplaceScanJob = async (
  chainId: number,
  address: string,
  input: {
    fromBlock: ScanBoundInput;
    toBlock: ScanBoundInput;
    force: boolean;
    includeTraces: boolean;
  },
): Promise<
  | { ok: true; result: CreateScanJobResult }
  | { ok: false; error: 'invalid_bounds'; message: string }
> => {
  const client = await rpcManager.getClient(chainId);
  const resolved = await resolveScanBounds(client, input);
  if (!resolved.ok) return { ok: false, error: 'invalid_bounds', message: resolved.message };
  const { fromBlock, toBlock } = resolved;

  const existing = await getScanJobRow(chainId, address);
  const decision = decideScanJobCreation(
    existing ? { fromBlock: Number(existing.fromBlock), toBlock: Number(existing.toBlock) } : null,
    { fromBlock, toBlock },
    input.force,
  );

  if (decision.action === 'conflict') {
    return { ok: true, result: { outcome: 'conflict', message: decision.message } };
  }

  if (decision.action === 'idempotent' && existing) {
    // POST = "ensure this scan is running with these bounds": an errored
    // or never-started job restarts from its checkpoint (the recovery
    // path after provider errors and after restart reconciliation). A
    // paused job is left alone — that is what /resume is for.
    if (
      (existing.status === 'pending' || existing.status === 'error') &&
      !isScanJobActive(chainId, address)
    ) {
      ensureScanRunning(chainId, address);
      const handle = runningScanJobs.get(scanJobKey(chainId, address));
      return {
        ok: true,
        result: { outcome: 'idempotent', job: existing, started: handle?.done ?? null },
      };
    }
    return { ok: true, result: { outcome: 'idempotent', job: existing, started: null } };
  }

  // create or force-replace: bounds are (re)written and progress resets.
  if (decision.action === 'replace') {
    // Stop any live loop walking the old bounds; its remaining writes are
    // compare-and-set on 'running' and the replacement row is 'pending',
    // so the draining loop cannot clobber it.
    const handle = runningScanJobs.get(scanJobKey(chainId, address));
    if (handle) handle.abort = true;
    removeFromScanQueue(chainId, address);
  }

  const values = {
    chainId,
    address: address.toLowerCase(),
    fromBlock: BigInt(fromBlock),
    toBlock: BigInt(toBlock),
    cursorBlock: BigInt(initialCursorBlock(fromBlock)),
    status: 'pending',
    txsFound: 0,
    tracesRequested: input.includeTraces,
    // Fresh walk, fresh probe: an unsupported verdict from the previous
    // walk must not silently suppress tracing on a new provider.
    tracesSupported: null,
    tracesRecorded: 0,
    errorMessage: null,
    updatedAt: new Date(),
  };
  // The reset group — findings, internal-tx rows and the job row — is ONE
  // transaction: a failure part-way through would leave a job row whose
  // findings/traces are already gone (a 'complete'-looking job over an
  // empty findings table). DB statements only inside — never an RPC call
  // (DuckDB single-writer; the transaction holds the connection).
  if (decision.action === 'replace') {
    await db.transaction(async tx => {
      await deleteFindings(chainId, address, tx);
      await deleteInternalTxs(chainId, address, tx);
      await persistScanJobRow(values, tx);
    });
  } else {
    await persistScanJobRow(values);
  }

  const job = await getScanJobRow(chainId, address);
  if (!job) return { ok: false, error: 'invalid_bounds', message: 'Failed to persist scan job' };

  // 202-async start: the route returns this row immediately; the loop
  // walks in the background (queued behind the cap if needed).
  ensureScanRunning(chainId, address);
  const handle = runningScanJobs.get(scanJobKey(chainId, address));
  return { ok: true, result: { outcome: 'created', job, started: handle?.done ?? null } };
};

/**
 * Pause: flags the live loop; the loop itself writes 'paused' (with the
 * last checkpointed cursor) as soon as the current segment settles.
 * Returns false when no live loop exists for the address.
 */
export const pauseScanJob = (chainId: number, address: string): boolean => {
  const key = scanJobKey(chainId, address);
  // A queued follow-up start must not resurrect the job after the pause.
  removeFromScanQueue(chainId, address);
  const handle = runningScanJobs.get(key);
  if (!handle) return false;
  handle.abort = true;
  return true;
};

export type ResumeScanJobResult =
  | { ok: true; job: AddressScanJobRecord; started: Promise<void> | null }
  | { ok: false; message: string };

/**
 * Resume a paused job from its checkpointed cursor. Only 'paused' rows
 * resume — errored jobs recover by re-POSTing the same bounds (keeps the
 * pinned 400-on-not-paused contract), complete/pending/running rows are
 * state errors.
 */
export const resumeScanJob = async (
  chainId: number,
  address: string,
): Promise<ResumeScanJobResult> => {
  const row = await getScanJobRow(chainId, address);
  if (!row) return { ok: false, message: 'No scan job exists for this address' };
  if (row.status !== 'paused') {
    return { ok: false, message: `Scan job is not paused (status: ${row.status})` };
  }
  if (isScanJobActive(chainId, address)) {
    return { ok: false, message: 'A scan loop is already active for this address' };
  }
  await updateScanJobRow(chainId, address, { status: 'pending', errorMessage: null });
  const updated = await getScanJobRow(chainId, address);
  if (!updated) return { ok: false, message: 'Scan job disappeared during resume' };
  ensureScanRunning(chainId, address);
  const handle = runningScanJobs.get(scanJobKey(chainId, address));
  return { ok: true, job: updated, started: handle?.done ?? null };
};

export type CatchupScanJobResult =
  | { ok: true; job: AddressScanJobRecord; started: Promise<void> | null }
  | { ok: false; error: 'no_scan_job' }
  | { ok: false; error: 'invalid_state' | 'already_caught_up'; message: string };

/**
 * POST /scan/catchup semantics: extend a settled walk's toBlock to the
 * CURRENT chain head without losing cursor progress or findings. The
 * head is resolved ONCE through the same tag-bounds resolver creation
 * uses for toBlock:'latest'. The extension is compare-and-set on the
 * observed (status, toBlock) — a concurrent force-replace/delete keeps
 * its own lifecycle instead of being clobbered (the same discipline as
 * the walk loop's running flip). Status transitions: 'complete' →
 * 'pending' (requeued through the same start path a same-bounds restart
 * uses), everything else keeps its status until an explicit
 * pause/resume/re-POST moves it.
 */
export const catchupScanJob = async (
  chainId: number,
  address: string,
): Promise<CatchupScanJobResult> => {
  const row = await getScanJobRow(chainId, address);
  if (!row) return { ok: false, error: 'no_scan_job' };

  const client = await rpcManager.getClient(chainId);
  // fromBlock 0 can never exceed the head, so this resolver call cannot
  // fail — only its resolved toBlock (the current head) is consumed.
  const resolved = await resolveScanBounds(client, { fromBlock: 0, toBlock: 'latest' });
  if (!resolved.ok) {
    throw new Error(`Failed to resolve chain head: ${resolved.message}`);
  }

  const status: ScanJobStatus = isScanJobStatus(row.status) ? row.status : 'error';
  const plan = planCatchup({ status, toBlock: Number(row.toBlock) }, resolved.toBlock);
  if (plan.action === 'invalid-state') {
    return { ok: false, error: 'invalid_state', message: plan.message };
  }
  if (plan.action === 'already-caught-up') {
    return { ok: false, error: 'already_caught_up', message: 'Scan is already at the chain head' };
  }

  const nextStatus: ScanJobStatus = status === 'complete' ? 'pending' : status;
  // Drop any queued start for this key BEFORE mutating the row: a pump
  // firing between the CAS and the requeue below could otherwise start a
  // loop against the pre-extension snapshot (which then self-aborts on
  // the bounds re-check, stranding a 'running' row). Same discipline as
  // force-replace.
  removeFromScanQueue(chainId, address);
  await db
    .update(addressScanJobs)
    .set({ toBlock: BigInt(plan.toBlock), status: nextStatus, updatedAt: new Date() })
    .where(
      and(
        eq(addressScanJobs.chainId, chainId),
        eq(addressScanJobs.address, address.toLowerCase()),
        eq(addressScanJobs.status, status),
        eq(addressScanJobs.toBlock, row.toBlock),
      ),
    );

  const updated = await getScanJobRow(chainId, address);
  if (!updated) return { ok: false, error: 'no_scan_job' };
  if (Number(updated.toBlock) !== plan.toBlock) {
    // The row moved underneath (force-replace/delete raced the CAS) and
    // this attempt changed nothing — an honest retryable refusal, never
    // a silent clobber.
    return {
      ok: false,
      error: 'invalid_state',
      message: 'Scan job changed concurrently — retry the catch-up',
    };
  }

  // complete→pending requeue: same start path as a same-bounds restart
  // (immediate loop start, or queued behind the concurrency cap). A
  // 'pending' row that was already queued is untouched by the guard; a
  // stranded one gets its missing start. paused/error stay settled.
  if (nextStatus === 'pending') ensureScanRunning(chainId, address);
  const handle = runningScanJobs.get(scanJobKey(chainId, address));
  return { ok: true, job: updated, started: handle?.done ?? null };
};

/**
 * DELETE: idempotent. Stops any live loop, removes queued starts, then
 * deletes the job row AND its findings AND its internal-tx rows.
 */
export const deleteScanJob = async (chainId: number, address: string): Promise<void> => {
  const key = scanJobKey(chainId, address);
  removeFromScanQueue(chainId, address);
  const handle = runningScanJobs.get(key);
  if (handle) handle.abort = true;
  // Findings, internal txs and the job row are ONE unit: a failure (or a
  // crash) part-way through would orphan findings/traces under a deleted
  // job or leave a job whose findings are gone. DB statements only inside —
  // never an RPC call.
  await db.transaction(async tx => {
    await deleteFindings(chainId, address, tx);
    await deleteInternalTxs(chainId, address, tx);
    await tx
      .delete(addressScanJobs)
      .where(
        and(eq(addressScanJobs.chainId, chainId), eq(addressScanJobs.address, address.toLowerCase())),
      );
  });
};
