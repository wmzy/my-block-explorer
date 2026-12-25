import { css, cx } from '@linaria/core';
import { TypedLink } from '@native-router/react';
import { useChainlessNav } from '@/views/chainNav';
import { Dialog, useToast } from 'haze-ui';
import { useControl } from 'react-use-control';
import { useState } from 'react';

import TopNavigation from '@/components/TopNavigation';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { DataTable } from '@/components/ui/DataTable';
import { PageContainer, PageHeader } from '@/components/ui/PageLayout';
import { useOpsSummary, type OpsMeta, type OpsSummary } from '@/services/opsSummary';
import {
  UNINSTALL_CONFIRM_PHRASE,
  fetchUninstallPreview,
  requestBackendUninstall,
  rescanArtifacts,
  type OpsArtifactItem,
  type OpsArtifacts,
  type UninstallPreview,
} from '@/services/opsSummary';
import { adminGateFromError, rateLimitWaitSeconds } from '@/util/adminGate';
import { useReconnectRefetch } from '@/util/useReconnectRefetch';
import { AdminErrorNotice, AdminGateCard, gateText } from '@/views/adminConsoleShared';
import { MetadataPacksCard } from '@/views/OpsMetadataPacksCard';
import { toastCopy } from '@/util/clipboard';
import { isBackendUnreachable } from '@/util/http';
import { errorMessage } from '@/util/errorHandler';
import {
  formatAddress,
  formatDateTime,
  formatDuration,
  formatFileSize,
  formatNumber,
} from '@/util/format';
import { t, tPlural, useLocale } from '@/i18n';
import { richMessage } from '@/i18n/rich';
import type { MessageKey } from '@/i18n/catalog/en';

export type OpsAdminGate = 'unconfigured' | 'unauthorized';

const KNOWN_STATUSES = [
  'indexing',
  'paused',
  'pending',
  'completed',
  'error',
  'running',
  'complete',
] as const;

const STATUS_LABEL_KEYS: Record<(typeof KNOWN_STATUSES)[number], MessageKey> = {
  indexing: 'ops.status.indexing',
  paused: 'ops.status.paused',
  pending: 'ops.status.pending',
  completed: 'ops.status.completed',
  error: 'ops.status.error',
  running: 'ops.status.running',
  complete: 'ops.status.complete',
};

function statusLabel(status: string): string {
  if ((KNOWN_STATUSES as readonly string[]).includes(status)) {
    return t(STATUS_LABEL_KEYS[status as (typeof KNOWN_STATUSES)[number]]);
  }
  return status;
}

export function formatStatusCounts(statuses: Record<string, number>): string {
  const known = KNOWN_STATUSES.filter(status => (statuses[status] ?? 0) > 0);
  const extras = Object.keys(statuses)
    .filter(
      status =>
        (statuses[status] ?? 0) > 0 &&
        !KNOWN_STATUSES.includes(status as (typeof KNOWN_STATUSES)[number]),
    )
    .sort();
  const entries = [...known, ...extras];
  if (entries.length === 0) return t('ops.status.none');
  return entries
    .map(status =>
      t('ops.status.entry', {
        count: formatNumber(statuses[status]),
        status: statusLabel(status),
      }),
    )
    .join(', ');
}

export function formatChainLabel(name: string, chainId: number | null): string {
  return chainId === null ? name : `${name} (${formatNumber(chainId)})`;
}

export type DiagnosticSection =
  'storage' | 'indexing' | 'watch' | 'rateLimit' | 'deepScan' | 'artifacts';

export type OpsDiagnostics = {
  readonly generatedAt: string;
  readonly appVersion: string;
  readonly backend: OpsMeta;
  readonly sections: Record<DiagnosticSection, 'ok' | 'unavailable'>;
  readonly storage: OpsSummary['storage'];
  readonly indexing: OpsSummary['indexing'];
  readonly watch: OpsSummary['watch'];
  readonly rateLimit: OpsSummary['rateLimit'];
  readonly deepScan: OpsSummary['deepScan'];
  readonly artifacts: OpsSummary['artifacts'];
};

export function buildOpsDiagnostics(
  payload: OpsSummary,
  now: () => Date = () => new Date(),
): OpsDiagnostics {
  const degraded = (section: OpsSummary[DiagnosticSection]): 'ok' | 'unavailable' =>
    'error' in section ? 'unavailable' : 'ok';
  return {
    generatedAt: now().toISOString(),
    appVersion: payload.meta.version,
    backend: payload.meta,
    sections: {
      storage: degraded(payload.storage),
      indexing: degraded(payload.indexing),
      watch: degraded(payload.watch),
      rateLimit: degraded(payload.rateLimit),
      deepScan: degraded(payload.deepScan),
      artifacts: degraded(payload.artifacts),
    },
    storage: payload.storage,
    indexing: payload.indexing,
    watch: payload.watch,
    rateLimit: payload.rateLimit,
    deepScan: payload.deepScan,
    artifacts: payload.artifacts,
  };
}

const grid = css`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(340px, 1fr));
  gap: var(--haze-space-4);
  align-items: start;
`;

const fullRow = css`
  grid-column: 1 / -1;
`;

const metaGrid = css`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
  gap: var(--haze-space-3);
  margin: 0;
`;

const metaItem = css`
  min-width: 0;
`;

const metaLabel = css`
  display: block;
  font-size: var(--haze-text-xs);
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--haze-color-text-muted);
  margin: 0 0 var(--haze-space-1);
`;

const metaValue = css`
  margin: 0;
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-sm);
  word-break: break-all;
`;

const refreshRow = css`
  display: flex;
  align-items: center;
  gap: var(--haze-space-3);
  margin-top: var(--haze-space-4);
`;

const refreshHint = css`
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-sm);
`;

const mono = css`
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-xs);
`;

const sectionList = css`
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-2);
  font-size: var(--haze-text-sm);
`;

const sectionRow = css`
  display: flex;
  flex-wrap: wrap;
  gap: var(--haze-space-2);
  align-items: baseline;
  justify-content: space-between;
`;

const unavailableBox = css`
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--haze-space-2);
`;

const unavailableText = css`
  margin: 0;
  font-size: var(--haze-text-sm);
  line-height: var(--haze-leading-relaxed);
`;

const emptyNote = css`
  margin: 0;
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-sm);
`;

const pageError = css`
  max-width: 640px;
`;

function UnavailableSection({ hint, onRetry }: { hint: string; onRetry: () => void }) {
  useLocale();
  return (
    <div className={unavailableBox}>
      <p className={unavailableText}>{hint}</p>
      <Button variant="outline" size="sm" onClick={onRetry}>
        {t('common.retry')}
      </Button>
    </div>
  );
}

function OpsGateCard({ gate }: { gate: OpsAdminGate }) {
  useLocale();
  return (
    <AdminGateCard title={t('ops.gate.title')}>
      <p className={gateText}>
        {gate === 'unauthorized' ? t('ops.gate.unauthorized') : t('ops.gate.stricter')}
      </p>
      <p className={gateText}>{t('ops.gate.tokenNote')}</p>
    </AdminGateCard>
  );
}

function StorageCard({ summary, onRetry }: { summary: OpsSummary; onRetry: () => void }) {
  useLocale();
  const storage = summary.storage;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('ops.storage.title')}</CardTitle>
        <CardDescription>{t('ops.storage.description')}</CardDescription>
      </CardHeader>
      <CardContent>
        {'error' in storage ? (
          <UnavailableSection
            hint={t('ops.storage.unavailable')}
            onRetry={onRetry}
          />
        ) : (
          <>
            <dl className={metaGrid}>
              <div className={metaItem}>
                <dt className={metaLabel}>{t('ops.storage.mainDatabase')}</dt>
                <dd className={metaValue}>
                  {storage.mainDbBytes === null
                    ? t('ops.storage.sizeUnknown')
                    : formatFileSize(storage.mainDbBytes)}
                </dd>
              </div>
              <div className={metaItem}>
                <dt className={metaLabel}>{t('ops.storage.perChainDbs')}</dt>
                <dd className={metaValue}>
                  {tPlural('ops.storage.fileCount', storage.perChainDbFiles.length, {
                    num: formatNumber(storage.perChainDbFiles.length),
                  })}
                </dd>
              </div>
              <div className={metaItem}>
                <dt className={metaLabel}>{t('ops.storage.solcCache')}</dt>
                <dd className={metaValue}>
                  {tPlural('ops.storage.solcValue', storage.solcCache.files, {
                    num: formatNumber(storage.solcCache.files),
                    size: formatFileSize(storage.solcCache.bytes),
                  })}
                </dd>
              </div>
            </dl>
            {storage.perChainDbFiles.length === 0 ? (
              <p className={emptyNote}>{t('ops.storage.empty')}</p>
            ) : (
              <DataTable>
                <thead>
                  <tr>
                    <th scope="col">{t('ops.storage.col.chain')}</th>
                    <th scope="col">{t('ops.storage.col.type')}</th>
                    <th scope="col">{t('ops.storage.col.size')}</th>
                    <th scope="col">{t('ops.storage.col.modified')}</th>
                  </tr>
                </thead>
                <tbody>
                  {storage.perChainDbFiles.map(file => (
                    <tr key={`${file.chainType}/${file.name}-${file.chainId ?? 'x'}`}>
                      <td className={mono}>
                        {formatChainLabel(file.name, file.chainId)}
                        {file.chainId === null && (
                          <span
                            title={t('ops.storage.idUnknownTitle', { pattern: '{name}-{id}.db' })}
                          >
                            {' '}
                            {t('ops.storage.idUnknown')}
                          </span>
                        )}
                      </td>
                      <td className={mono}>{file.chainType}</td>
                      <td className={mono}>{formatFileSize(file.bytes)}</td>
                      <td className={mono} title={file.mtime}>
                        {file.mtime}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </DataTable>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

function IndexingCard({ summary, onRetry }: { summary: OpsSummary; onRetry: () => void }) {
  useLocale();
  const indexing = summary.indexing;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('ops.indexing.title')}</CardTitle>
        <CardDescription>{t('ops.indexing.description')}</CardDescription>
      </CardHeader>
      <CardContent>
        {'error' in indexing ? (
          <UnavailableSection
            hint={t('ops.indexing.unavailable')}
            onRetry={onRetry}
          />
        ) : indexing.chains.length === 0 ? (
          <p className={emptyNote}>{t('ops.indexing.empty')}</p>
        ) : (
          <ul className={sectionList}>
            {indexing.chains.map(chain => (
              <li key={chain.chainId} className={sectionRow}>
                <span className={mono}>
                  {t('ops.chainLabel', { id: formatNumber(chain.chainId) })}
                </span>
                <span>
                  {tPlural('ops.indexing.rangeCount', chain.total, {
                    num: formatNumber(chain.total),
                    counts: formatStatusCounts(chain.statuses),
                  })}
                </span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function WatchCard({ summary, onRetry }: { summary: OpsSummary; onRetry: () => void }) {
  useLocale();
  const watch = summary.watch;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('ops.watch.title')}</CardTitle>
        <CardDescription>{t('ops.watch.description')}</CardDescription>
      </CardHeader>
      <CardContent>
        {'error' in watch ? (
          <UnavailableSection
            hint={t('ops.watch.unavailable')}
            onRetry={onRetry}
          />
        ) : watch.subscriptions.length === 0 ? (
          <p className={emptyNote}>{t('ops.watch.empty')}</p>
        ) : (
          <ul className={sectionList}>
            {watch.subscriptions.map(sub => (
              <li key={`${sub.chainId}:${sub.address}`} className={sectionRow}>
                <span className={mono}>
                  {t('ops.watch.row', {
                    chain: t('ops.chainLabel', { id: formatNumber(sub.chainId) }),
                    address: sub.address,
                  })}
                </span>
                <span>
                  {sub.webhookConfigured
                    ? t('ops.watch.webhookConfigured')
                    : t('ops.watch.noWebhook')}
                </span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function RateLimitCard({ summary, onRetry }: { summary: OpsSummary; onRetry: () => void }) {
  useLocale();
  const rateLimit = summary.rateLimit;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('ops.rateLimit.title')}</CardTitle>
        <CardDescription>{t('ops.rateLimit.description')}</CardDescription>
      </CardHeader>
      <CardContent>
        {'error' in rateLimit ? (
          <UnavailableSection hint={t('ops.rateLimit.unavailable')} onRetry={onRetry} />
        ) : rateLimit.buckets.length === 0 ? (
          <p className={emptyNote}>{t('ops.rateLimit.empty')}</p>
        ) : (
          <DataTable>
            <thead>
              <tr>
                <th scope="col">{t('ops.rateLimit.col.bucket')}</th>
                <th scope="col">{t('ops.rateLimit.col.capacity')}</th>
                <th scope="col">{t('ops.rateLimit.col.rate')}</th>
                <th scope="col">{t('ops.rateLimit.col.hits')}</th>
                <th scope="col">{t('ops.rateLimit.col.rejected')}</th>
              </tr>
            </thead>
            <tbody>
              {rateLimit.buckets.map(bucket => (
                <tr key={bucket.name}>
                  <td className={mono}>{bucket.name}</td>
                  <td className={mono}>{formatNumber(bucket.capacity)}</td>
                  <td className={mono}>
                    {t('ops.rateLimit.perMinute', {
                      rate: formatNumber(bucket.requestsPerMinute),
                    })}
                  </td>
                  <td className={mono}>{formatNumber(bucket.hits)}</td>
                  <td className={mono}>{formatNumber(bucket.rejected)}</td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        )}
      </CardContent>
    </Card>
  );
}

function DeepScanCard({ summary, onRetry }: { summary: OpsSummary; onRetry: () => void }) {
  useLocale();
  const deepScan = summary.deepScan;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('ops.deepScan.title')}</CardTitle>
        <CardDescription>{t('ops.deepScan.description')}</CardDescription>
      </CardHeader>
      <CardContent>
        {'error' in deepScan ? (
          <UnavailableSection
            hint={t('ops.deepScan.unavailable')}
            onRetry={onRetry}
          />
        ) : deepScan.total === 0 ? (
          <p className={emptyNote}>{t('ops.deepScan.empty')}</p>
        ) : (
          <p className={sectionRow}>
            <span>
              {tPlural('ops.deepScan.jobCount', deepScan.total, {
                num: formatNumber(deepScan.total),
                counts: formatStatusCounts(deepScan.byStatus),
              })}
            </span>
          </p>
        )}
      </CardContent>
    </Card>
  );
}

const artifactList = css`
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-2);
  font-size: var(--haze-text-sm);
`;

const artifactItem = css`
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--haze-space-1) var(--haze-space-3);
  padding: var(--haze-space-2) 0;
  border-top: 1px solid var(--haze-color-border);
  min-width: 0;
  word-break: break-word;
`;

const artifactReason = css`
  flex-basis: 100%;
  margin: 0;
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-xs);
`;

const artifactBadge = css`
  padding: 1px var(--haze-space-2);
  border-radius: 999px;
  border: 1px solid var(--haze-color-border);
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-xs);
`;

const artifactBadgeOk = css`
  background: var(--haze-color-success-subtle);
  border-color: color-mix(in srgb, var(--haze-color-success) 25%, transparent);
  color: var(--haze-color-success);
`;

const artifactBadgeBad = css`
  background: var(--haze-color-danger-subtle);
  border-color: color-mix(in srgb, var(--haze-color-danger) 25%, transparent);
  color: var(--haze-color-danger);
`;

const rescanError = css`
  margin: var(--haze-space-2) 0 0 0;
  font-size: var(--haze-text-sm);
  color: var(--haze-color-danger);
`;

const sectionSpacer = css`
  margin-top: var(--haze-space-3);
`;

function artifactRescanErrorText(error: unknown): string {
  const gate = adminGateFromError(error);
  if (gate === 'unauthorized') {
    return t('ops.error.adminRequired');
  }
  if (gate !== null) {
    return t('ops.artifact.error.adminUnset');
  }
  const wait = rateLimitWaitSeconds(error);
  if (wait !== null) return t('ops.error.tooManyRequests', { seconds: wait });
  if (isBackendUnreachable(error)) {
    return t('ops.artifact.error.unreachable');
  }
  return errorMessage(error);
}

function artifactRescanSummary(result: OpsArtifacts): string {
  const { counts } = result;
  return t('ops.artifact.rescan.summary', {
    checked: tPlural('ops.artifact.rescan.checked', counts.artifacts, {
      num: formatNumber(counts.artifacts),
    }),
    verified: formatNumber(counts.verified),
    already: formatNumber(counts.alreadyVerified),
    unmatched: formatNumber(counts.unmatched),
    skipped: formatNumber(counts.skipped),
    errors: tPlural('ops.artifact.rescan.errors', counts.errors, {
      num: formatNumber(counts.errors),
    }),
  });
}

function artifactStatusClass(status: OpsArtifactItem['status']): string {
  if (status === 'verified' || status === 'already-verified') return artifactBadgeOk;
  if (status === 'unmatched' || status === 'error') return artifactBadgeBad;
  return '';
}

const ARTIFACT_STATUS_KEYS: Record<OpsArtifactItem['status'], MessageKey> = {
  'verified': 'ops.artifact.status.verified',
  'already-verified': 'ops.artifact.status.alreadyVerified',
  'unmatched': 'ops.artifact.status.unmatched',
  'skipped': 'ops.artifact.status.skipped',
  'error': 'ops.artifact.status.error',
};

const ARTIFACT_COUNT_FIELDS: {
  key: keyof OpsArtifacts['counts'];
  labelKey: MessageKey;
}[] = [
  { key: 'artifacts', labelKey: 'ops.artifact.counts.artifacts' },
  { key: 'verified', labelKey: 'ops.artifact.counts.verified' },
  { key: 'alreadyVerified', labelKey: 'ops.artifact.counts.alreadyVerified' },
  { key: 'unmatched', labelKey: 'ops.artifact.counts.unmatched' },
  { key: 'skipped', labelKey: 'ops.artifact.counts.skipped' },
  { key: 'errors', labelKey: 'ops.artifact.counts.errors' },
];

function ArtifactItemRow({ item }: { item: OpsArtifactItem }) {
  useLocale();
  const displayPath = item.path.startsWith(item.dir) ? item.path : `${item.dir}/${item.path}`;
  const chainLabel =
    item.chainId === undefined
      ? undefined
      : t('ops.chainLabel', { id: formatNumber(item.chainId) });
  return (
    <li className={artifactItem} data-testid="ops-artifact-item">
      <strong>{item.contractName}</strong>
      <span className={mono}>{item.kind}</span>
      <span className={mono} title={displayPath}>
        {displayPath}
      </span>
      <span
        className={cx(artifactBadge, artifactStatusClass(item.status))}
        data-testid="ops-artifact-status"
      >
        {t(ARTIFACT_STATUS_KEYS[item.status])}
      </span>
      {item.tier !== undefined && (
        <span>{t('ops.artifact.tier', { tier: item.tier })}</span>
      )}
      {item.chainId !== undefined && item.address !== undefined && chainLabel !== undefined ? (
        <TypedLink className={refreshHint} to={`/chain/${item.chainId}/contract/${item.address}`}>
          {t('ops.artifact.chainLink', {
            chain: chainLabel,
            address: formatAddress(item.address),
          })}
        </TypedLink>
      ) : (
        chainLabel !== undefined && <span>{chainLabel}</span>
      )}
      {item.reason !== undefined && item.status !== 'verified' && (
        <span className={artifactReason}>{item.reason}</span>
      )}
    </li>
  );
}

type RescanState =
  | { phase: 'idle' }
  | { phase: 'running' }
  | { phase: 'done'; text: string }
  | { phase: 'failed'; text: string };

function ArtifactBody({ artifacts, onRetry }: { artifacts: OpsArtifacts; onRetry: () => void }) {
  useLocale();
  const [rescan, setRescan] = useState<RescanState>({ phase: 'idle' });

  const rescanBusy = rescan.phase === 'running' || artifacts.running;

  const runRescan = async () => {
    if (!artifacts.configured || rescanBusy) return;
    setRescan({ phase: 'running' });
    try {
      const result = await rescanArtifacts();
      setRescan({ phase: 'done', text: artifactRescanSummary(result) });
      onRetry();
    } catch (err) {
      setRescan({ phase: 'failed', text: artifactRescanErrorText(err) });
    }
  };

  const rescanHint =
    artifacts.running || rescan.phase === 'running'
      ? t('ops.artifact.hint.scanning')
      : rescan.phase === 'done'
        ? t('ops.artifact.hint.done')
        : artifacts.configured
          ? t('ops.artifact.hint.ready')
          : t('ops.artifact.hint.disabled');

  return (
    <>
      {artifacts.configured ? (
        <>
          <dl className={metaGrid}>
            <div className={metaItem}>
              <dt className={metaLabel}>{t('ops.artifact.lastScan')}</dt>
              <dd className={metaValue} title={artifacts.lastScanAt ?? undefined}>
                {artifacts.lastScanAt === null
                  ? t('ops.artifact.noScanYet')
                  : formatDateTime(artifacts.lastScanAt)}
              </dd>
            </div>
            <div className={metaItem}>
              <dt className={metaLabel}>{t('ops.artifact.scanDuration')}</dt>
              <dd className={metaValue}>
                {artifacts.durationMs === null
                  ? '—'
                  : t('ops.artifact.ms', { ms: formatNumber(artifacts.durationMs) })}
              </dd>
            </div>
            <div className={metaItem}>
              <dt className={metaLabel}>{t('ops.artifact.scanState')}</dt>
              <dd className={metaValue} data-testid="ops-artifacts-running">
                {artifacts.running ? t('ops.artifact.state.running') : t('ops.artifact.state.idle')}
              </dd>
            </div>
          </dl>
          <div className={sectionSpacer}>
            <p className={metaLabel}>{t('ops.artifact.counts')}</p>
            <dl className={metaGrid}>
              {ARTIFACT_COUNT_FIELDS.map(field => (
                <div key={field.key} className={metaItem}>
                  <dt className={metaLabel}>{t(field.labelKey)}</dt>
                  <dd className={metaValue} data-testid={`ops-artifacts-count-${field.key}`}>
                    {formatNumber(artifacts.counts[field.key])}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
          {(artifacts.dirs.length > 0 || artifacts.missingDirs.length > 0) && (
            <div className={sectionSpacer}>
              <p className={metaLabel}>{t('ops.artifact.directories')}</p>
              <ul className={sectionList} data-testid="ops-artifacts-dirs">
                {artifacts.dirs.map(dir => (
                  <li key={`dir:${dir}`} className={sectionRow}>
                    <span className={mono}>{dir}</span>
                    <span>{t('ops.artifact.watched')}</span>
                  </li>
                ))}
                {artifacts.missingDirs.map(dir => (
                  <li key={`missing:${dir}`} className={sectionRow}>
                    <span className={mono}>{dir}</span>
                    <span>{t('ops.artifact.missing')}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {artifacts.scanError !== undefined && (
            <p className={rescanError} role="alert" data-testid="ops-artifacts-scan-error">
              {t('ops.artifact.scanFailed', { error: artifacts.scanError })}
            </p>
          )}
          {artifacts.chainErrors.length > 0 && (
            <div className={sectionSpacer}>
              <p className={metaLabel}>{t('ops.artifact.chainErrors')}</p>
              <ul className={sectionList} data-testid="ops-artifacts-chain-errors">
                {artifacts.chainErrors.map(chainError => (
                  <li key={`${chainError.chainId}:${chainError.message}`} className={sectionRow}>
                    <span className={mono}>
                      {t('ops.chainLabel', { id: formatNumber(chainError.chainId) })}
                    </span>
                    <span>{chainError.message}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {artifacts.items.length > 0 ? (
            <div className={sectionSpacer}>
              <p className={metaLabel}>{t('ops.artifact.counts.artifacts')}</p>
              <ul className={artifactList} data-testid="ops-artifact-list">
                {artifacts.items.map(item => (
                  <ArtifactItemRow
                    key={`${item.dir}|${item.path}|${item.contractName}`}
                    item={item}
                  />
                ))}
              </ul>
            </div>
          ) : artifacts.lastScanAt !== null ? (
            <p className={cx(emptyNote, sectionSpacer)}>{t('ops.artifact.empty')}</p>
          ) : null}
          {artifacts.counts.artifacts > artifacts.items.length && (
            <p className={cx(emptyNote, sectionSpacer)} data-testid="ops-artifacts-truncated">
              {t('ops.artifact.truncated', {
                shown: formatNumber(artifacts.items.length),
                total: formatNumber(artifacts.counts.artifacts),
              })}
            </p>
          )}
        </>
      ) : (
        <p className={emptyNote} data-testid="ops-artifacts-unconfigured">
          {richMessage('ops.artifact.unconfigured', {
            dirs: <code>ARTIFACT_DIRS</code>,
            out: <code>out/</code>,
            buildInfo: <code>artifacts/build-info</code>,
          })}
        </p>
      )}
      <div className={refreshRow}>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void runRescan()}
          disabled={!artifacts.configured || rescanBusy}
          loading={rescan.phase === 'running'}
          data-testid="ops-artifacts-rescan"
        >
          {t('ops.artifact.rescanButton')}
        </Button>
        <span className={refreshHint}>{rescanHint}</span>
      </div>
      {rescan.phase === 'done' && (
        <p className={cx(refreshHint, sectionSpacer)} data-testid="ops-artifacts-rescan-note">
          {rescan.text}
        </p>
      )}
      {rescan.phase === 'failed' && (
        <p role="alert" className={rescanError} data-testid="ops-artifacts-error">
          {rescan.text}
        </p>
      )}
    </>
  );
}

function ArtifactCard({ summary, onRetry }: { summary: OpsSummary; onRetry: () => void }) {
  useLocale();
  const artifacts = summary.artifacts;
  return (
    <div className={fullRow} data-testid="ops-artifacts-card">
      <Card>
        <CardHeader>
          <CardTitle>{t('ops.artifact.title')}</CardTitle>
          <CardDescription>
            {richMessage('ops.artifact.description', {
              out: <code>out/</code>,
              buildInfo: <code>build-info</code>,
            })}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {'error' in artifacts ? (
            <UnavailableSection
              hint={t('ops.artifact.unavailable')}
              onRetry={onRetry}
            />
          ) : (
            <ArtifactBody artifacts={artifacts} onRetry={onRetry} />
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function BackupCard() {
  useLocale();
  return (
    <Card className={fullRow}>
      <CardHeader>
        <CardTitle>{t('ops.backup.title')}</CardTitle>
        <CardDescription>{t('ops.backup.description')}</CardDescription>
      </CardHeader>
      <CardContent>
        <p className={gateText}>
          {richMessage('ops.backup.serverData', {
            strong: <strong>{t('ops.backup.serverDataLead')}</strong>,
          })}
        </p>
        <p className={gateText}>
          {richMessage('ops.backup.browserData', {
            strong: <strong>{t('ops.backup.browserDataLead')}</strong>,
          })}
        </p>
      </CardContent>
    </Card>
  );
}

export function uninstallErrorText(error: unknown): string {
  const gate = adminGateFromError(error);
  if (gate === 'unauthorized') {
    return t('ops.error.adminRequired');
  }
  if (gate !== null) {
    return t('ops.uninstall.error.adminUnset');
  }
  const wait = rateLimitWaitSeconds(error);
  if (wait !== null) return t('ops.error.tooManyRequests', { seconds: wait });
  if (isBackendUnreachable(error)) {
    return t('ops.uninstall.error.unreachable');
  }
  return errorMessage(error);
}

const uninstallDialog = css`
  width: min(560px, 92vw);
`;

const uninstallList = css`
  margin: 0 0 var(--haze-space-3);
  display: grid;
  gap: var(--haze-space-1);
`;

const uninstallRow = css`
  display: flex;
  justify-content: space-between;
  gap: var(--haze-space-3);
  font-size: var(--haze-text-sm);
`;

const uninstallMissing = css`
  color: var(--haze-color-text-muted);
  text-decoration: line-through;
`;

const uninstallTotal = css`
  font-size: var(--haze-text-sm);
  font-weight: 600;
  margin: 0 0 var(--haze-space-3);
`;

const uninstallNote = css`
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text-muted);
  margin: 0 0 var(--haze-space-2);
`;

const uninstallActions = css`
  display: flex;
  gap: var(--haze-space-2);
  justify-content: flex-end;
  margin-top: var(--haze-space-4);
`;

const uninstallInput = css`
  padding: var(--haze-space-2) var(--haze-space-3);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-lg);
  font-size: var(--haze-text-sm);
  font-family: var(--haze-font-mono);
  background: var(--haze-color-bg-subtle);
  color: var(--haze-color-text);
  width: 100%;
  margin-bottom: var(--haze-space-3);

  &:focus {
    outline: none;
    border-color: var(--haze-color-danger);
  }
`;

function UninstallCard() {
  useLocale();
  const toast = useToast();
  const [, setOpen, openControl] = useControl(false);
  const [phase, setPhase] = useState<'loading' | 'confirm' | 'executing' | 'accepted'>('loading');
  const [preview, setPreview] = useState<UninstallPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [typed, setTyped] = useState('');

  const loadPreview = async () => {
    setPhase('loading');
    setError(null);
    try {
      setPreview(await fetchUninstallPreview());
      setPhase('confirm');
      setTyped('');
    } catch (err) {
      setError(uninstallErrorText(err));
      setPhase('confirm');
    }
  };

  const openDialog = () => {
    setOpen(true);
    void loadPreview();
  };

  const execute = async () => {
    setPhase('executing');
    setError(null);
    try {
      await requestBackendUninstall(UNINSTALL_CONFIRM_PHRASE);
      setPhase('accepted');
      toast.danger(t('ops.uninstall.toast.scheduled'), {
        duration: 8000,
      });
    } catch (err) {
      setError(uninstallErrorText(err));
      setPhase('confirm');
    }
  };

  const existing = preview?.targets.filter(target => target.exists) ?? [];
  const missing = preview?.targets.filter(target => !target.exists) ?? [];

  return (
    <Card className={fullRow}>
      <CardHeader>
        <CardTitle>{t('ops.uninstall.title')}</CardTitle>
        <CardDescription>
          {richMessage('ops.uninstall.description', {
            cmd: <code>my-block-explorer uninstall</code>,
          })}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <p className={gateText}>{t('ops.uninstall.body')}</p>
        <div className={refreshRow}>
          <Button variant="danger" size="sm" onClick={openDialog} data-testid="uninstall-button">
            {t('ops.uninstall.button')}
          </Button>
        </div>
      </CardContent>

      <Dialog
        open={openControl}
        onClose={() => setOpen(false)}
        title={t('ops.uninstall.dialogTitle')}
        className={uninstallDialog}
      >
        {phase === 'accepted' ? (
          <div data-testid="uninstall-accepted">
            <p className={uninstallNote}>
              {richMessage('ops.uninstall.accepted', {
                cmd: <code>npx my-block-explorer</code>,
              })}
            </p>
            <div className={uninstallActions}>
              <Button variant="outline" size="sm" onClick={() => setOpen(false)}>
                {t('ops.uninstall.close')}
              </Button>
            </div>
          </div>
        ) : phase === 'loading' ? (
          <p className={uninstallNote} data-testid="uninstall-loading">
            {t('ops.uninstall.loading')}
          </p>
        ) : (
          <div data-testid="uninstall-confirm">
            {error !== null && (
              <div role="alert" data-testid="uninstall-error" className={uninstallNote}>
                {error}{' '}
                <Button variant="outline" size="sm" onClick={() => void loadPreview()}>
                  {t('common.retry')}
                </Button>
              </div>
            )}
            {preview !== null && (
              <>
                <div className={uninstallList} data-testid="uninstall-preview">
                  {existing.map(target => (
                    <div key={target.path} className={uninstallRow}>
                      <span>{target.label}</span>
                      <span>
                        {tPlural('ops.uninstall.previewRow', target.files, {
                          size: formatFileSize(target.bytes),
                          num: formatNumber(target.files),
                        })}
                      </span>
                    </div>
                  ))}
                  {missing.map(target => (
                    <div key={target.path} className={cx(uninstallRow, uninstallMissing)}>
                      <span>{target.label}</span>
                      <span>{t('ops.uninstall.notPresent')}</span>
                    </div>
                  ))}
                </div>
                <p className={uninstallTotal}>
                  {existing.length === 0
                    ? t('ops.uninstall.nothing')
                    : t('ops.uninstall.total', {
                        size: formatFileSize(preview.existingBytes),
                        count: formatNumber(preview.existingFiles),
                      })}
                </p>
              </>
            )}
            <p className={uninstallNote}>{t('ops.uninstall.note')}</p>
            <label className={uninstallNote} htmlFor="uninstall-confirm-input">
              {richMessage('ops.uninstall.confirmLabel', {
                phrase: <code>{UNINSTALL_CONFIRM_PHRASE}</code>,
              })}
            </label>
            <input
              id="uninstall-confirm-input"
              type="text"
              className={uninstallInput}
              value={typed}
              onChange={e => setTyped(e.target.value)}
              placeholder={UNINSTALL_CONFIRM_PHRASE}
              spellCheck={false}
              autoComplete="off"
              data-testid="uninstall-confirm-input"
            />
            <div className={uninstallActions}>
              <Button variant="outline" size="sm" onClick={() => setOpen(false)}>
                {t('ops.action.cancel')}
              </Button>
              <Button
                variant="danger"
                size="sm"
                disabled={typed !== UNINSTALL_CONFIRM_PHRASE || existing.length === 0}
                loading={phase === 'executing'}
                onClick={() => void execute()}
                data-testid="uninstall-execute"
              >
                {t('ops.uninstall.execute')}
              </Button>
            </div>
          </div>
        )}
      </Dialog>
    </Card>
  );
}

export default function Ops() {
  useLocale();
  const { navChainId, handleNavChainChange } = useChainlessNav();

  const summary = useOpsSummary();
  const retry = () => void summary.refetch();

  const { handleRetryConnection, retryingConnection } = useReconnectRefetch(() =>
    void summary.refetch(),
  );

  const copyDiagnostics = async () => {
    if (summary.data === undefined) return;
    await toastCopy(JSON.stringify(buildOpsDiagnostics(summary.data), null, 2), {
      copied: t('ops.diagnostics.copied'),
      failed: t('ops.diagnostics.copyFailed'),
    });
  };

  const gate = adminGateFromError(summary.error);

  return (
    <>
      <TopNavigation currentChainId={navChainId} onChainChange={handleNavChainChange} />
      <PageContainer>
        <PageHeader
          title={t('ops.title')}
          chainInfo={t('ops.chainInfo')}
        />
        {gate !== null ? (
          <OpsGateCard gate={gate} />
        ) : summary.error !== undefined ? (
          <div className={pageError} role="alert">
            <AdminErrorNotice
              error={summary.error}
              onRetryConnection={() => void handleRetryConnection()}
              retryConnectionPending={retryingConnection}
              rateCopy={t('ops.rateCopy')}
              fallbackCopy={t('ops.loadFailed')}
            />
          </div>
        ) : summary.data === undefined ? (
          <Card>
            <CardContent>
              <p className={emptyNote}>{t('ops.loading')}</p>
            </CardContent>
          </Card>
        ) : (
          <>
            <div className={grid}>
              <Card className={fullRow}>
                <CardHeader>
                  <CardTitle>{t('ops.backend.title')}</CardTitle>
                  <CardDescription>{t('ops.backend.description')}</CardDescription>
                </CardHeader>
                <CardContent>
                  <dl className={metaGrid}>
                    <div className={metaItem}>
                      <dt className={metaLabel}>{t('ops.backend.version')}</dt>
                      <dd className={metaValue}>{summary.data.meta.version}</dd>
                    </div>
                    <div className={metaItem}>
                      <dt className={metaLabel}>{t('ops.backend.uptime')}</dt>
                      <dd className={metaValue}>
                        {formatDuration(summary.data.meta.uptimeSeconds)}
                      </dd>
                    </div>
                    <div className={metaItem}>
                      <dt className={metaLabel}>{t('ops.backend.snapshotTaken')}</dt>
                      <dd className={metaValue}>{summary.data.meta.timestamp}</dd>
                    </div>
                  </dl>
                  <div className={refreshRow}>
                    <Button variant="outline" size="sm" onClick={retry} loading={summary.fetching}>
                      {t('ops.backend.refresh')}
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => void copyDiagnostics()}>
                      {t('ops.backend.copyDiagnostics')}
                    </Button>
                    <span className={refreshHint}>
                      {summary.fetching
                        ? t('ops.backend.refreshing')
                        : t('ops.backend.autoRefresh')}
                    </span>
                  </div>
                </CardContent>
              </Card>

              <StorageCard summary={summary.data} onRetry={retry} />
              <IndexingCard summary={summary.data} onRetry={retry} />
              <WatchCard summary={summary.data} onRetry={retry} />
              <RateLimitCard summary={summary.data} onRetry={retry} />
              <DeepScanCard summary={summary.data} onRetry={retry} />
              <ArtifactCard summary={summary.data} onRetry={retry} />
              <MetadataPacksCard />
              <BackupCard />
              <UninstallCard />
            </div>
          </>
        )}
      </PageContainer>
    </>
  );
}
