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

type CreateScanJobResult =
  | { outcome: 'created'; job: AddressScanJobRecord; started: Promise<void> | null }
  | { outcome: 'idempotent'; job: AddressScanJobRecord; started: Promise<void> | null }
  | { outcome: 'conflict'; message: string };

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

  if (decision.action === 'replace') {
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
    tracesSupported: null,
    tracesRecorded: 0,
    errorMessage: null,
    updatedAt: new Date(),
  };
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

  ensureScanRunning(chainId, address);
  const handle = runningScanJobs.get(scanJobKey(chainId, address));
  return { ok: true, result: { outcome: 'created', job, started: handle?.done ?? null } };
};

export const pauseScanJob = (chainId: number, address: string): boolean => {
  const key = scanJobKey(chainId, address);
  removeFromScanQueue(chainId, address);
  const handle = runningScanJobs.get(key);
  if (!handle) return false;
  handle.abort = true;
  return true;
};

type ResumeScanJobResult =
  | { ok: true; job: AddressScanJobRecord; started: Promise<void> | null }
  | { ok: false; message: string };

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

type CatchupScanJobResult =
  | { ok: true; job: AddressScanJobRecord; started: Promise<void> | null }
  | { ok: false; error: 'no_scan_job' }
  | { ok: false; error: 'invalid_state' | 'already_caught_up'; message: string };

export const catchupScanJob = async (
  chainId: number,
  address: string,
): Promise<CatchupScanJobResult> => {
  const row = await getScanJobRow(chainId, address);
  if (!row) return { ok: false, error: 'no_scan_job' };

  const client = await rpcManager.getClient(chainId);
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
    return {
      ok: false,
      error: 'invalid_state',
      message: 'Scan job changed concurrently — retry the catch-up',
    };
  }

  if (nextStatus === 'pending') ensureScanRunning(chainId, address);
  const handle = runningScanJobs.get(scanJobKey(chainId, address));
  return { ok: true, job: updated, started: handle?.done ?? null };
};

export const deleteScanJob = async (chainId: number, address: string): Promise<void> => {
  const key = scanJobKey(chainId, address);
  removeFromScanQueue(chainId, address);
  const handle = runningScanJobs.get(key);
  if (handle) handle.abort = true;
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
