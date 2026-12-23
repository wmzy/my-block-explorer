import { get, post, withSignal, api } from '@/util/http';
import { bindQueryFn, createQueryCache } from '@/util/useQuery';
import { createPolledQueryHook, type PolledQueryResult } from './polledQuery';

export type OpsDegradedSection = { error: 'unavailable' };

export type OpsMeta = {
  version: string;
  uptimeSeconds: number;
  timestamp: string;
};

type OpsChainDbFile = {
  chainType: string;
  name: string;
  chainId: number | null;
  bytes: number;
  mtime: string;
};

export type OpsStorage = {
  mainDbBytes: number | null;
  perChainDbFiles: OpsChainDbFile[];
  solcCache: { files: number; bytes: number };
};

type OpsIndexingChain = {
  chainId: number;
  statuses: Record<string, number>;
  total: number;
};

export type OpsIndexing = { total: number; chains: OpsIndexingChain[] };

type OpsWatchSubscription = {
  chainId: number;
  address: string;
  webhookConfigured: boolean;
};

export type OpsWatch = { total: number; subscriptions: OpsWatchSubscription[] };

export type OpsRateLimitBucket = {
  name: string;
  capacity: number;
  requestsPerMinute: number;
  hits: number;
  rejected: number;
};

export type OpsDeepScan = { total: number; byStatus: Record<string, number> };

export type OpsArtifactStatus = 'verified' | 'already-verified' | 'unmatched' | 'skipped' | 'error';

export type OpsArtifactItem = {
  dir: string;
  path: string;
  kind: 'foundry-artifact' | 'hardhat-build-info';
  contractName: string;
  compilerVersion?: string;
  status: OpsArtifactStatus;
  chainId?: number;
  address?: string;
  tier?: 'exact' | 'matches-metadata-only';
  reason?: string;
};

export type OpsArtifacts = {
  configured: boolean;
  dirs: string[];
  missingDirs: string[];
  running: boolean;
  lastScanAt: string | null;
  durationMs: number | null;
  counts: {
    artifacts: number;
    verified: number;
    alreadyVerified: number;
    unmatched: number;
    skipped: number;
    errors: number;
  };
  items: OpsArtifactItem[];
  chainErrors: { chainId: number; message: string }[];
  scanError?: string;
};

export type OpsSummary = {
  meta: OpsMeta;
  storage: OpsStorage | OpsDegradedSection;
  indexing: OpsIndexing | OpsDegradedSection;
  watch: OpsWatch | OpsDegradedSection;
  rateLimit: { buckets: OpsRateLimitBucket[] } | OpsDegradedSection;
  deepScan: OpsDeepScan | OpsDegradedSection;
  artifacts: OpsArtifacts | OpsDegradedSection;
};

async function fetchOpsSummary(signal?: AbortSignal): Promise<OpsSummary> {
  return get<OpsSummary>('/api/ops/summary', undefined, withSignal(api, signal));
}

const OPS_SUMMARY_POLL_INTERVAL = 30_000;

const opsSummaryCache = createQueryCache<OpsSummary, []>('ops-summary');

const queryOpsSummary = bindQueryFn(fetchOpsSummary, opsSummaryCache);

const useOpsSummaryQuery = createPolledQueryHook({
  queryFn: queryOpsSummary,
  interval: OPS_SUMMARY_POLL_INTERVAL,
});

type OpsSummaryQuery = PolledQueryResult<OpsSummary>;

export function useOpsSummary(): OpsSummaryQuery {
  return useOpsSummaryQuery([]);
}

export { UNINSTALL_CONFIRM_PHRASE } from '../config/uninstallConfirm';

export type UninstallPreviewTarget = {
  kind: string;
  path: string;
  label: string;
  exists: boolean;
  bytes: number;
  files: number;
};

export type UninstallPreview = {
  targets: UninstallPreviewTarget[];
  existingBytes: number;
  existingFiles: number;
  confirmPhrase: string;
};

type UninstallAccepted = {
  status: 'scheduled';
  graceMs: number;
};

export async function fetchUninstallPreview(signal?: AbortSignal): Promise<UninstallPreview> {
  return post<UninstallPreview>('/api/ops/uninstall/preview', {}, withSignal(api, signal));
}

export async function requestBackendUninstall(
  confirmation: string,
  signal?: AbortSignal,
): Promise<UninstallAccepted> {
  return post<UninstallAccepted>(
    '/api/ops/uninstall',
    { confirm: confirmation },
    withSignal(api, signal),
  );
}

export async function rescanArtifacts(signal?: AbortSignal): Promise<OpsArtifacts> {
  return post<OpsArtifacts>('/api/ops/artifacts/rescan', {}, withSignal(api, signal));
}
