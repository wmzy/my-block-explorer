import { css, cx } from '@linaria/core';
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
  type UninstallPreview,
} from '@/services/opsSummary';
import { adminGateFromError, rateLimitWaitSeconds } from '@/util/adminGate';
import { useReconnectRefetch } from '@/util/useReconnectRefetch';
import { AdminErrorNotice, AdminGateCard, gateText } from '@/views/adminConsoleShared';
import { toastCopy } from '@/util/clipboard';
import { isBackendUnreachable } from '@/util/http';
import { errorMessage } from '@/util/errorHandler';
import { formatDuration, formatFileSize, formatNumber } from '@/util/format';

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
  if (entries.length === 0) return 'none';
  return entries.map(status => `${formatNumber(statuses[status])} ${status}`).join(', ');
}

export function formatChainLabel(name: string, chainId: number | null): string {
  return chainId === null ? name : `${name} (${formatNumber(chainId)})`;
}

export type DiagnosticSection = 'storage' | 'indexing' | 'watch' | 'rateLimit' | 'deepScan';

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
    },
    storage: payload.storage,
    indexing: payload.indexing,
    watch: payload.watch,
    rateLimit: payload.rateLimit,
    deepScan: payload.deepScan,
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
  return (
    <div className={unavailableBox}>
      <p className={unavailableText}>{hint}</p>
      <Button variant="outline" size="sm" onClick={onRetry}>
        Retry
      </Button>
    </div>
  );
}

function OpsGateCard({ gate }: { gate: OpsAdminGate }) {
  return (
    <AdminGateCard title="Ops dashboard is locked — admin token required.">
      <p className={gateText}>
        {gate === 'unauthorized'
          ? 'This backend has an ADMIN_TOKEN configured, so the ops summary requires it — and this browser has none (or a wrong one) stored. Open the settings dialog (⚙️ RPC, top right), enter the server\u2019s ADMIN_TOKEN in the Admin token section, and save.'
          : 'The ops summary is open in zero-config local sessions, so this 403 did not come from its own gate — something stricter is answering for this backend. Storing the operator\u2019s ADMIN_TOKEN in this browser (⚙️ RPC → Admin token) and retrying is the fastest way forward.'}
      </p>
      <p className={gateText}>
        The token is stored in this browser only and is sent as the x-admin-token header on
        every ops request.
      </p>
    </AdminGateCard>
  );
}

function StorageCard({ summary, onRetry }: { summary: OpsSummary; onRetry: () => void }) {
  const storage = summary.storage;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Storage</CardTitle>
        <CardDescription>
          DuckDB files under data/ — the main database, per-chain event databases and the solc
          compiler cache.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {'error' in storage ? (
          <UnavailableSection
            hint="Storage status unavailable — the data/ directory could not be scanned."
            onRetry={onRetry}
          />
        ) : (
          <>
            <dl className={metaGrid}>
              <div className={metaItem}>
                <dt className={metaLabel}>Main database</dt>
                <dd className={metaValue}>
                  {storage.mainDbBytes === null
                    ? 'size unknown'
                    : formatFileSize(storage.mainDbBytes)}
                </dd>
              </div>
              <div className={metaItem}>
                <dt className={metaLabel}>Per-chain event DBs</dt>
                <dd className={metaValue}>
                  {formatNumber(storage.perChainDbFiles.length)} file
                  {storage.perChainDbFiles.length === 1 ? '' : 's'}
                </dd>
              </div>
              <div className={metaItem}>
                <dt className={metaLabel}>Solc cache</dt>
                <dd className={metaValue}>
                  {formatNumber(storage.solcCache.files)} file
                  {storage.solcCache.files === 1 ? '' : 's'}
                  {', '}
                  {formatFileSize(storage.solcCache.bytes)}
                </dd>
              </div>
            </dl>
            {storage.perChainDbFiles.length === 0 ? (
              <p className={emptyNote}>
                No per-chain event databases yet — created when event indexing runs.
              </p>
            ) : (
              <DataTable>
                <thead>
                  <tr>
                    <th scope="col">Chain</th>
                    <th scope="col">Type</th>
                    <th scope="col">Size</th>
                    <th scope="col">Modified</th>
                  </tr>
                </thead>
                <tbody>
                  {storage.perChainDbFiles.map(file => (
                    <tr key={`${file.chainType}/${file.name}-${file.chainId ?? 'x'}`}>
                      <td className={mono}>
                        {formatChainLabel(file.name, file.chainId)}
                        {file.chainId === null && (
                          <span title="File name does not match the documented {name}-{id}.db pattern">
                            {' '}
                            (id unknown)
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
  const indexing = summary.indexing;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Event indexing</CardTitle>
        <CardDescription>
          Indexing ranges per chain by status, from the main database — the scope is the ranges this
          operator configured, not contract lifetimes.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {'error' in indexing ? (
          <UnavailableSection
            hint="Indexing status unavailable — the indexing_ranges table could not be read."
            onRetry={onRetry}
          />
        ) : indexing.chains.length === 0 ? (
          <p className={emptyNote}>
            No indexing ranges configured yet — create them from a contract&apos;s Events tab.
          </p>
        ) : (
          <ul className={sectionList}>
            {indexing.chains.map(chain => (
              <li key={chain.chainId} className={sectionRow}>
                <span className={mono}>chain {formatNumber(chain.chainId)}</span>
                <span>
                  {formatNumber(chain.total)} range{chain.total === 1 ? '' : 's'}
                  {': '}
                  {formatStatusCounts(chain.statuses)}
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
  const watch = summary.watch;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Watch subscriptions</CardTitle>
        <CardDescription>
          Server-side address watching (watch_subscriptions table, read directly), with each
          subscription&apos;s webhook delivery flag.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {'error' in watch ? (
          <UnavailableSection
            hint="Watch status unavailable — the watch_subscriptions table could not be read (migrations apply at server boot; restart the backend, and check the server logs if this persists)."
            onRetry={onRetry}
          />
        ) : watch.subscriptions.length === 0 ? (
          <p className={emptyNote}>No watch subscriptions on this backend.</p>
        ) : (
          <ul className={sectionList}>
            {watch.subscriptions.map(sub => (
              <li key={`${sub.chainId}:${sub.address}`} className={sectionRow}>
                <span className={mono}>
                  chain {formatNumber(sub.chainId)}
                  {' · '}
                  {sub.address}
                </span>
                <span>{sub.webhookConfigured ? 'webhook configured' : 'no webhook'}</span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function RateLimitCard({ summary, onRetry }: { summary: OpsSummary; onRetry: () => void }) {
  const rateLimit = summary.rateLimit;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Rate limiting</CardTitle>
        <CardDescription>
          In-process token-bucket totals since the backend started, aggregated per bucket — no
          per-client data exists in this snapshot.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {'error' in rateLimit ? (
          <UnavailableSection hint="Rate-limit status unavailable." onRetry={onRetry} />
        ) : rateLimit.buckets.length === 0 ? (
          <p className={emptyNote}>No rate limiters registered.</p>
        ) : (
          <DataTable>
            <thead>
              <tr>
                <th scope="col">Bucket</th>
                <th scope="col">Capacity</th>
                <th scope="col">Rate</th>
                <th scope="col">Hits</th>
                <th scope="col">Rejected</th>
              </tr>
            </thead>
            <tbody>
              {rateLimit.buckets.map(bucket => (
                <tr key={bucket.name}>
                  <td className={mono}>{bucket.name}</td>
                  <td className={mono}>{formatNumber(bucket.capacity)}</td>
                  <td className={mono}>{formatNumber(bucket.requestsPerMinute)}/min</td>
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
  const deepScan = summary.deepScan;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Address deep scans</CardTitle>
        <CardDescription>
          Persistent, resumable transaction-discovery walks (address_scan_jobs table), counted by
          status.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {'error' in deepScan ? (
          <UnavailableSection
            hint="Deep-scan status unavailable — the address_scan_jobs table could not be read."
            onRetry={onRetry}
          />
        ) : deepScan.total === 0 ? (
          <p className={emptyNote}>No deep-scan jobs recorded.</p>
        ) : (
          <p className={sectionRow}>
            <span>
              {formatNumber(deepScan.total)} job{deepScan.total === 1 ? '' : 's'}
              {': '}
            </span>
            <span>{formatStatusCounts(deepScan.byStatus)}</span>
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function BackupCard() {
  return (
    <Card className={fullRow}>
      <CardHeader>
        <CardTitle>Backup &amp; durability</CardTitle>
        <CardDescription>
          Server data and browser-local data are different things and back up differently.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <p className={gateText}>
          <strong>Server data</strong> lives in one DuckDB under data/: contract sources, storage
          layouts, indexed events and ranges, address labels, watch subscriptions, custom chains,
          RPC configs, the signature cache and the count-bounded browse cache. Event indexes are
          hours of compute: stop the server and copy the data/ directory for a cold backup.
        </p>
        <p className={gateText}>
          <strong>Browser-local data</strong> lives in this browser only: theme, value unit, IPFS
          gateway, custom ABIs, search history and chain bookkeeping. It exports — together with
          server labels, custom chains and RPC endpoint overrides — from Settings → Backup &amp;
          restore. The dev-chain reset flow clears the chain’s cached
          rows (sources, layouts, browse cache) AND its index (events, ranges, deep-scan rows);
          caches refetch and the index rebuilds by re-indexing.
        </p>
      </CardContent>
    </Card>
  );
}

export function uninstallErrorText(error: unknown): string {
  const gate = adminGateFromError(error);
  if (gate === 'unauthorized') {
    return 'The server requires an admin token for this action. Set it in the RPC/settings modal (⚙) and retry.';
  }
  if (gate !== null) {
    return 'This backend has no ADMIN_TOKEN configured, so it rejects every uninstall request by design — erasing all server data fails closed, and the server cannot authorize anyone. Start the server with ADMIN_TOKEN set and reload this page, or run my-block-explorer uninstall in a terminal (it deletes the same files).';
  }
  const wait = rateLimitWaitSeconds(error);
  if (wait !== null) return `Too many requests — retry after ${wait}s.`;
  if (isBackendUnreachable(error)) {
    return 'The backend is unreachable — it may already be shutting down. Nothing was confirmed.';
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
      toast.danger('Erasure scheduled — the backend is shutting down and exits after deleting.', {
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
        <CardTitle>Uninstall — erase server data</CardTitle>
        <CardDescription>
          The in-server equivalent of <code>my-block-explorer uninstall</code>: deletes every file
          this explorer wrote and exits the backend process. Requires the server&apos;s admin token
          (fails closed without one) and a typed confirmation.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <p className={gateText}>
          Removes the main DuckDB (verified sources, labels, custom chains, RPC configs, indexed
          events), the per-chain event databases, the solc cache and the IDE scratch dir.
          Browser-local data (theme, IPFS gateway, custom ABIs, search history) is not touched —
          clear site data to remove those. The watchlist and address annotations ARE server data,
          so erasing the database removes them too. Nothing happens until you confirm.
        </p>
        <div className={refreshRow}>
          <Button variant="danger" size="sm" onClick={openDialog} data-testid="uninstall-button">
            Erase server data…
          </Button>
        </div>
      </CardContent>

      <Dialog
        open={openControl}
        onClose={() => setOpen(false)}
        title="Erase server data"
        className={uninstallDialog}
      >
        {phase === 'accepted' ? (
          <div data-testid="uninstall-accepted">
            <p className={uninstallNote}>
              Erasure scheduled — the backend is shutting down: it closes its databases, deletes the
              files listed above and exits. This page goes offline within seconds; restart later
              with <code>npx my-block-explorer</code>.
            </p>
            <div className={uninstallActions}>
              <Button variant="outline" size="sm" onClick={() => setOpen(false)}>
                Close
              </Button>
            </div>
          </div>
        ) : phase === 'loading' ? (
          <p className={uninstallNote} data-testid="uninstall-loading">
            Enumerating what would be deleted…
          </p>
        ) : (
          <div data-testid="uninstall-confirm">
            {error !== null && (
              <div role="alert" data-testid="uninstall-error" className={uninstallNote}>
                {error}{' '}
                <Button variant="outline" size="sm" onClick={() => void loadPreview()}>
                  Retry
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
                        {formatFileSize(target.bytes)} · {formatNumber(target.files)}{' '}
                        {target.files === 1 ? 'file' : 'files'}
                      </span>
                    </div>
                  ))}
                  {missing.map(target => (
                    <div key={target.path} className={cx(uninstallRow, uninstallMissing)}>
                      <span>{target.label}</span>
                      <span>not present</span>
                    </div>
                  ))}
                </div>
                <p className={uninstallTotal}>
                  {existing.length === 0
                    ? 'Nothing to delete — no explorer data exists on disk.'
                    : `Total: ${formatFileSize(preview.existingBytes)} across ${formatNumber(preview.existingFiles)} files.`}
                </p>
              </>
            )}
            <p className={uninstallNote}>
              The backend process exits right after erasing — every panel on this page goes
              offline. This cannot be undone.
            </p>
            <label className={uninstallNote} htmlFor="uninstall-confirm-input">
              Type <code>{UNINSTALL_CONFIRM_PHRASE}</code> to confirm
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
                Cancel
              </Button>
              <Button
                variant="danger"
                size="sm"
                disabled={typed !== UNINSTALL_CONFIRM_PHRASE || existing.length === 0}
                loading={phase === 'executing'}
                onClick={() => void execute()}
                data-testid="uninstall-execute"
              >
                Erase everything
              </Button>
            </div>
          </div>
        )}
      </Dialog>
    </Card>
  );
}

export default function Ops() {
  const { navChainId, handleNavChainChange } = useChainlessNav();

  const summary = useOpsSummary();
  const retry = () => void summary.refetch();

  const { handleRetryConnection, retryingConnection } = useReconnectRefetch(() =>
    void summary.refetch(),
  );

  const copyDiagnostics = async () => {
    if (summary.data === undefined) return;
    await toastCopy(JSON.stringify(buildOpsDiagnostics(summary.data), null, 2), {
      copied: 'Diagnostics copied to clipboard',
      failed: 'Failed to copy diagnostics',
    });
  };

  const gate = adminGateFromError(summary.error);

  return (
    <>
      <TopNavigation currentChainId={navChainId} onChainChange={handleNavChainChange} />
      <PageContainer>
        <PageHeader
          title="Ops Dashboard"
          chainInfo="Operator overview of this backend — storage, indexing, watch subscriptions, deep scans and rate limiting. Not chain-scoped: it reads the main DuckDB and the data/ directory, like the SQL console."
        />
        {gate !== null ? (
          <OpsGateCard gate={gate} />
        ) : summary.error !== undefined ? (
          <div className={pageError} role="alert">
            <AdminErrorNotice
              error={summary.error}
              onRetryConnection={() => void handleRetryConnection()}
              retryConnectionPending={retryingConnection}
              rateCopy="the ops summary allows 6 requests per minute."
              fallbackCopy="Failed to load the ops summary."
            />
          </div>
        ) : summary.data === undefined ? (
          <Card>
            <CardContent>
              <p className={emptyNote}>Loading the ops summary…</p>
            </CardContent>
          </Card>
        ) : (
          <>
            <div className={grid}>
              <Card className={fullRow}>
                <CardHeader>
                  <CardTitle>Backend</CardTitle>
                  <CardDescription>
                    This snapshot came from the backend itself; it auto-refreshes every 30 seconds
                    while this tab is visible.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <dl className={metaGrid}>
                    <div className={metaItem}>
                      <dt className={metaLabel}>Version</dt>
                      <dd className={metaValue}>{summary.data.meta.version}</dd>
                    </div>
                    <div className={metaItem}>
                      <dt className={metaLabel}>Uptime</dt>
                      <dd className={metaValue}>
                        {formatDuration(summary.data.meta.uptimeSeconds)}
                      </dd>
                    </div>
                    <div className={metaItem}>
                      <dt className={metaLabel}>Snapshot taken</dt>
                      <dd className={metaValue}>{summary.data.meta.timestamp}</dd>
                    </div>
                  </dl>
                  <div className={refreshRow}>
                    <Button variant="outline" size="sm" onClick={retry} loading={summary.fetching}>
                      Refresh
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => void copyDiagnostics()}>
                      Copy diagnostics
                    </Button>
                    <span className={refreshHint}>
                      {summary.fetching ? 'Refreshing…' : 'Auto-refresh: 30s while visible'}
                    </span>
                  </div>
                </CardContent>
              </Card>

              <StorageCard summary={summary.data} onRetry={retry} />
              <IndexingCard summary={summary.data} onRetry={retry} />
              <WatchCard summary={summary.data} onRetry={retry} />
              <RateLimitCard summary={summary.data} onRetry={retry} />
              <DeepScanCard summary={summary.data} onRetry={retry} />
              <BackupCard />
              <UninstallCard />
            </div>
          </>
        )}
      </PageContainer>
    </>
  );
}
