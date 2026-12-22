import * as ff from 'fetch-fun';

import { ApiError } from '@/util/apiError';
import { DEFAULT_STALE_TIME } from '@/util/loaderCache';
import { bindQueryFn, createQueryCache } from '@/util/useQuery';
import {
  api,
  del,
  get,
  parseHttpErrorBody,
  post,
  withSignal,
  type ApiClient,
} from '@/util/http';
import { useConditionalPolling, useQueryComposition, type PolledQueryResult } from './polledQuery';

export const SCAN_JOB_STATUSES = ['pending', 'running', 'paused', 'error', 'complete'] as const;

export type ScanJobStatus = (typeof SCAN_JOB_STATUSES)[number];

export type ScanJob = {
  status: ScanJobStatus;
  fromBlock: number;
  toBlock: number;
  cursorBlock: number;
  blocksWalked: number;
  blocksTotal: number;
  txsFound: number;
  errorMessage: string | null;
  coverage: 'complete' | null;
  updatedAt: string;
  tracesRequested: boolean;
  tracesSupported: boolean | null;
  tracesRecorded: number;
};

const nonNegativeInteger = (value: unknown): number | null =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;

export function parseScanJob(payload: unknown): ScanJob | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const p = payload as Record<string, unknown>;
  const status = SCAN_JOB_STATUSES.find(s => s === p.status);
  if (status === undefined) return null;
  const fromBlock = nonNegativeInteger(p.fromBlock);
  const toBlock = nonNegativeInteger(p.toBlock);
  const cursorBlock = nonNegativeInteger(p.cursorBlock);
  const blocksWalked = nonNegativeInteger(p.blocksWalked);
  const blocksTotal = nonNegativeInteger(p.blocksTotal);
  const txsFound = nonNegativeInteger(p.txsFound);
  if (
    fromBlock === null ||
    toBlock === null ||
    cursorBlock === null ||
    blocksWalked === null ||
    blocksTotal === null ||
    txsFound === null
  ) {
    return null;
  }
  if (typeof p.updatedAt !== 'string' || p.updatedAt === '') return null;
  if (p.errorMessage !== null && typeof p.errorMessage !== 'string') return null;
  if (p.coverage !== null && p.coverage !== 'complete') return null;
  return {
    status,
    fromBlock,
    toBlock,
    cursorBlock,
    blocksWalked,
    blocksTotal,
    txsFound,
    errorMessage: p.errorMessage,
    coverage: p.coverage,
    updatedAt: p.updatedAt,
    tracesRequested: p.tracesRequested === true,
    tracesSupported: typeof p.tracesSupported === 'boolean' ? p.tracesSupported : null,
    tracesRecorded: nonNegativeInteger(p.tracesRecorded) ?? 0,
  };
}

export function scanJobFromTxPayload(payload: unknown): ScanJob | null {
  if (typeof payload !== 'object' || payload === null) return null;
  return parseScanJob((payload as Record<string, unknown>).deepScan);
}

const scanApi: ApiClient = api.pipe(ff.mapError, (e: unknown): unknown => {
  if (e instanceof ff.HTTPError) {
    const { message, errorText, code, details } = parseHttpErrorBody(e);
    return new ApiError(
      message ?? errorText ?? `HTTP ${e.status}`,
      e.status,
      code ?? errorText,
      details,
    );
  }
  if (e instanceof ff.TimeoutError) return new ApiError('Request timeout', 408);
  if (e instanceof ff.NetworkError) return new ApiError(e.message, 0);
  return e;
});

const jobFromEnvelope = (body: unknown): ScanJob => {
  const record: Record<string, unknown> =
    typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  const job = parseScanJob(record) ?? parseScanJob(record.job);
  if (job === null) throw new ApiError('Malformed scan job response', 0);
  return job;
};

async function fetchScanJob(
  chainId: number,
  address: string,
  signal?: AbortSignal,
): Promise<ScanJob | null | undefined> {
  if (!(chainId > 0) || address.length === 0) return undefined;
  try {
    const body = await get<unknown>(
      `/api/chains/${chainId}/addresses/${address}/scan`,
      undefined,
      withSignal(scanApi, signal),
    );
    return jobFromEnvelope(body);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

type StartScanOptions = {
  fromBlock?: number;
  force?: boolean;
  includeTraces?: boolean;
};

export async function startScanJob(
  chainId: number,
  address: string,
  options: StartScanOptions = {},
): Promise<ScanJob> {
  const body: { fromBlock: number | 'earliest'; force?: boolean; includeTraces?: boolean } = {
    fromBlock: options.fromBlock ?? 'earliest',
  };
  if (options.force) body.force = true;
  if (options.includeTraces) body.includeTraces = true;
  return jobFromEnvelope(
    await post<unknown>(`/api/chains/${chainId}/addresses/${address}/scan`, body, scanApi),
  );
}

export async function pauseScanJob(chainId: number, address: string): Promise<ScanJob> {
  return jobFromEnvelope(
    await post<unknown>(`/api/chains/${chainId}/addresses/${address}/scan/pause`, {}, scanApi),
  );
}

export async function resumeScanJob(chainId: number, address: string): Promise<ScanJob> {
  return jobFromEnvelope(
    await post<unknown>(`/api/chains/${chainId}/addresses/${address}/scan/resume`, {}, scanApi),
  );
}

export async function catchupScanJob(chainId: number, address: string): Promise<ScanJob | null> {
  try {
    return jobFromEnvelope(
      await post<unknown>(`/api/chains/${chainId}/addresses/${address}/scan/catchup`, {}, scanApi),
    );
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

export function deleteScanJob(chainId: number, address: string): Promise<unknown> {
  return del<unknown>(`/api/chains/${chainId}/addresses/${address}/scan`, scanApi);
}

export type InternalTxRecord = {
  transactionHash: string;
  blockNumber: number;
  from: string;
  to: string;
  value: string;
  callType: string;
  reverted: boolean;
  tracePath: string;
  timestamp: string;
};

export type InternalTxnsResult = {
  transactions: InternalTxRecord[];
  total: number;
  offset: number;
  limit: number;
};

const weiDecimalString = (value: unknown): string | null =>
  typeof value === 'string' && /^\d+$/.test(value) ? value : null;

const parseInternalTxRecord = (payload: unknown): InternalTxRecord | null => {
  if (typeof payload !== 'object' || payload === null) return null;
  const p = payload as Record<string, unknown>;
  const blockNumber = nonNegativeInteger(p.blockNumber);
  const value = weiDecimalString(p.value);
  if (blockNumber === null || value === null) return null;
  if (
    typeof p.transactionHash !== 'string' ||
    p.transactionHash === '' ||
    typeof p.from !== 'string' ||
    typeof p.to !== 'string' ||
    typeof p.callType !== 'string' ||
    p.callType === '' ||
    typeof p.tracePath !== 'string' ||
    p.tracePath === '' ||
    typeof p.timestamp !== 'string' ||
    p.timestamp === '' ||
    typeof p.reverted !== 'boolean'
  ) {
    return null;
  }
  return {
    transactionHash: p.transactionHash,
    blockNumber,
    from: p.from,
    to: p.to,
    value,
    callType: p.callType,
    reverted: p.reverted,
    tracePath: p.tracePath,
    timestamp: p.timestamp,
  };
};

function parseInternalTxnsResult(payload: unknown): InternalTxnsResult | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const p = payload as Record<string, unknown>;
  if (!Array.isArray(p.transactions)) return null;
  const total = nonNegativeInteger(p.total);
  const offset = nonNegativeInteger(p.offset);
  const limit = nonNegativeInteger(p.limit);
  if (total === null || offset === null || limit === null) return null;
  const transactions: InternalTxRecord[] = [];
  for (const row of p.transactions) {
    const record = parseInternalTxRecord(row);
    if (record === null) return null;
    transactions.push(record);
  }
  return { transactions, total, offset, limit };
}

type FetchInternalTxnsOptions = {
  offset?: number;
  limit?: number;
  signal?: AbortSignal;
};

export async function fetchInternalTransactions(
  chainId: number,
  address: string,
  options: FetchInternalTxnsOptions = {},
): Promise<InternalTxnsResult | null> {
  const body = await get<unknown>(
    `/api/chains/${chainId}/addresses/${address}/scan/internal-transactions`,
    { offset: options.offset, limit: options.limit },
    withSignal(scanApi, options.signal),
  );
  return parseInternalTxnsResult(body);
}

const scanJobCache = createQueryCache<ScanJob | null | undefined, [number, string]>(
  'address-scan-job',
);

const queryScanJob = bindQueryFn(fetchScanJob, scanJobCache);

const SCAN_POLL_INTERVAL = 3_000;

export function useScanJob(
  chainId: number,
  address: string,
): PolledQueryResult<ScanJob | null | undefined> {
  const { injectable, result } = useQueryComposition(queryScanJob, DEFAULT_STALE_TIME, [
    chainId,
    address,
  ]);
  const active = result.data?.status === 'pending' || result.data?.status === 'running';
  useConditionalPolling(
    injectable,
    active,
    SCAN_POLL_INTERVAL,
    [chainId, address] as unknown as Parameters<typeof injectable>,
  );
  return result;
}
