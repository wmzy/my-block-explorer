import type { AddressScanJobRecord } from '../../database/schema';
import { toIsoTimestamp } from '../../util/dbTime';
import type { PublicClient } from 'viem';

export type ScanJobStatus = 'pending' | 'running' | 'paused' | 'error' | 'complete';
export type ScanBoundTag = 'earliest' | 'latest';
export type ScanBoundInput = number | ScanBoundTag;

const SCAN_JOB_STATUSES: readonly ScanJobStatus[] = [
  'pending',
  'running',
  'paused',
  'error',
  'complete',
];

export const isScanJobStatus = (value: string): value is ScanJobStatus =>
  SCAN_JOB_STATUSES.includes(value as ScanJobStatus);

type ScanBodyValidation =
  | {
    ok: true;
    fromBlock: ScanBoundInput;
    toBlock: ScanBoundInput;
    force: boolean;
    includeTraces: boolean;
  }
  | { ok: false; message: string };

const boundOrderKey = (bound: ScanBoundInput): number =>
  bound === 'earliest' ? 0 : bound === 'latest' ? Number.POSITIVE_INFINITY : bound;

export const validateScanJobBody = (body: unknown): ScanBodyValidation => {
  body ??= {};
  if (typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, message: 'Request body must be a JSON object' };
  }
  const raw = body as {
    fromBlock?: unknown;
    toBlock?: unknown;
    force?: unknown;
    includeTraces?: unknown;
  };

  const parseBound = (
    value: unknown,
    label: string,
    allowedTags: readonly ScanBoundTag[],
  ): { ok: true; value: ScanBoundInput } | { ok: false; message: string } => {
    if (value === undefined) {
      return { ok: true, value: allowedTags.includes('earliest') ? 'earliest' : 'latest' };
    }
    if (typeof value === 'string') {
      if ((allowedTags as readonly string[]).includes(value))
        return { ok: true, value: value as ScanBoundTag };
      return {
        ok: false,
        message: `${label} must be a non-negative integer or one of: ${allowedTags.join(', ')}`,
      };
    }
    if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) {
      return { ok: true, value };
    }
    return {
      ok: false,
      message: `${label} must be a non-negative integer or one of: ${allowedTags.join(', ')}`,
    };
  };

  const from = parseBound(raw.fromBlock, 'fromBlock', ['earliest']);
  if (!from.ok) return { ok: false, message: from.message };
  const to = parseBound(raw.toBlock, 'toBlock', ['latest']);
  if (!to.ok) return { ok: false, message: to.message };

  if (typeof raw.force !== 'undefined' && typeof raw.force !== 'boolean') {
    return { ok: false, message: 'force must be a boolean' };
  }

  if (typeof raw.includeTraces !== 'undefined' && typeof raw.includeTraces !== 'boolean') {
    return { ok: false, message: 'includeTraces must be a boolean' };
  }

  if (boundOrderKey(from.value) > boundOrderKey(to.value)) {
    return {
      ok: false,
      message: `fromBlock (${String(from.value)}) must not be after toBlock (${String(to.value)})`,
    };
  }

  return {
    ok: true,
    fromBlock: from.value,
    toBlock: to.value,
    force: raw.force === true,
    includeTraces: raw.includeTraces === true,
  };
};

export const resolveScanBounds = async (
  client: PublicClient,
  input: { fromBlock: ScanBoundInput; toBlock: ScanBoundInput },
): Promise<{ ok: true; fromBlock: number; toBlock: number } | { ok: false; message: string }> => {
  const from = input.fromBlock === 'earliest' ? 0n : BigInt(input.fromBlock);
  const to = input.toBlock === 'latest' ? await client.getBlockNumber() : BigInt(input.toBlock);
  if (from > to) {
    return {
      ok: false,
      message: `fromBlock (${from}) must not be after toBlock (${to})`,
    };
  }
  return { ok: true, fromBlock: Number(from), toBlock: Number(to) };
};

type ScanJobDecision =
  | { action: 'create' }
  | { action: 'idempotent' }
  | { action: 'replace' }
  | { action: 'conflict'; message: string };

export const decideScanJobCreation = (
  existing: { fromBlock: number; toBlock: number } | null,
  requested: { fromBlock: number; toBlock: number },
  force: boolean,
): ScanJobDecision => {
  if (!existing) return { action: 'create' };
  const sameBounds =
    existing.fromBlock === requested.fromBlock && existing.toBlock === requested.toBlock;
  if (sameBounds && !force) return { action: 'idempotent' };
  if (!force) {
    return {
      action: 'conflict',
      message:
        `A scan job already exists with bounds [${existing.fromBlock}..${existing.toBlock}] ` +
        `(requested [${requested.fromBlock}..${requested.toBlock}]); ` +
        'pass force: true to replace the bounds and reset progress',
    };
  }
  return { action: 'replace' };
};

type ScanCatchupPlan =
  | { action: 'extend'; toBlock: number }
  | { action: 'already-caught-up' }
  | { action: 'invalid-state'; message: string };

export const planCatchup = (
  job: { status: ScanJobStatus; toBlock: number },
  head: number,
): ScanCatchupPlan => {
  if (job.status === 'running') {
    return {
      action: 'invalid-state',
      message: 'Scan is running — wait for it to finish or pause it first',
    };
  }
  if (head <= job.toBlock) return { action: 'already-caught-up' };
  return { action: 'extend', toBlock: head };
};

export const initialCursorBlock = (fromBlock: number): number => fromBlock - 1;

export const computeBlocksWalked = (fromBlock: number, cursorBlock: number): number =>
  Math.max(0, cursorBlock - fromBlock + 1);

export const computeBlocksTotal = (fromBlock: number, toBlock: number): number =>
  toBlock - fromBlock + 1;

export const deriveScanCoverage = (status: ScanJobStatus, fromBlock: number): 'complete' | null =>
  status === 'complete' && fromBlock === 0 ? 'complete' : null;

export type ScanJobDto = {
  status: ScanJobStatus;
  fromBlock: number;
  toBlock: number;
  cursorBlock: number;
  blocksWalked: number;
  blocksTotal: number;
  txsFound: number;
  tracesRequested: boolean;
  tracesSupported: boolean | null;
  tracesRecorded: number;
  errorMessage: string | null;
  coverage: 'complete' | null;
  updatedAt: string;
};

export const toScanJobDto = (row: AddressScanJobRecord): ScanJobDto => {
  const fromBlock = Number(row.fromBlock);
  const toBlock = Number(row.toBlock);
  const cursorBlock = Number(row.cursorBlock);
  const status: ScanJobStatus = isScanJobStatus(row.status) ? row.status : 'error';
  return {
    status,
    fromBlock,
    toBlock,
    cursorBlock,
    blocksWalked: computeBlocksWalked(fromBlock, cursorBlock),
    blocksTotal: computeBlocksTotal(fromBlock, toBlock),
    txsFound: row.txsFound ?? 0,
    tracesRequested: row.tracesRequested ?? false,
    tracesSupported: row.tracesSupported ?? null,
    tracesRecorded: row.tracesRecorded ?? 0,
    errorMessage: row.errorMessage ?? null,
    coverage: deriveScanCoverage(status, fromBlock),
    updatedAt: toIsoTimestamp(row.updatedAt) ?? new Date(0).toISOString(),
  };
};
