import { useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { css, cx } from '@linaria/core';

import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import {
  installMetadataPack,
  removeMetadataPack,
  useMetadataPacks,
} from '@/services/metadataPacks';
import { downloadLabelsCsv, importLabelsCsv } from '@/services/labels';
import type { MetadataPackStatus } from '@/types/metadata';
import { rateLimitWaitSeconds } from '@/util/adminGate';
import { ApiError } from '@/util/apiError';
import { errorMessage } from '@/util/errorHandler';
import { formatDateTime, formatNumber } from '@/util/format';
import { isBackendUnreachable } from '@/util/http';

const fullRow = css`
  grid-column: 1 / -1;
`;

const stack = css`
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-4);
`;

const packList = css`
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-4);
`;

const packRow = css`
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-md, 8px);
  padding: var(--haze-space-4);
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-2);
`;

const packHead = css`
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--haze-space-2);
`;

const packName = css`
  margin: 0;
  font-size: var(--haze-text-base, 1rem);
  font-weight: var(--haze-weight-semibold);
`;

const packStatus = css`
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text-muted);
`;

const packDescription = css`
  margin: 0;
  font-size: var(--haze-text-sm);
  line-height: var(--haze-leading-relaxed);
`;

const metaGrid = css`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: var(--haze-space-2) var(--haze-space-4);
  margin: 0;
`;

const metaItem = css`
  min-width: 0;
`;

const metaLabel = css`
  font-size: var(--haze-text-xs);
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--haze-color-text-muted);
  margin: 0 0 var(--haze-space-1);
`;

const metaValue = css`
  margin: 0;
  font-size: var(--haze-text-sm);
  overflow-wrap: anywhere;
`;

const packNotes = css`
  margin: 0;
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text-muted);
  line-height: var(--haze-leading-relaxed);
`;

const packActions = css`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--haze-space-2);
`;

const packNote = css`
  margin: 0;
  font-size: var(--haze-text-sm);
  line-height: var(--haze-leading-relaxed);
  color: var(--haze-color-text);
`;

const packError = css`
  margin: 0;
  font-size: var(--haze-text-sm);
  line-height: var(--haze-leading-relaxed);
  color: var(--haze-color-danger);
`;

const datasetLine = css`
  display: block;
  color: var(--haze-color-text-muted);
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

const sectionBlock = css`
  border-top: 1px solid var(--haze-color-border);
  padding-top: var(--haze-space-4);
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-2);
`;

const sectionTitle = css`
  margin: 0;
  font-size: var(--haze-text-base, 1rem);
  font-weight: var(--haze-weight-semibold);
`;

const sectionHint = css`
  margin: 0;
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text-muted);
  line-height: var(--haze-leading-relaxed);
`;

const invalidList = css`
  margin: var(--haze-space-1) 0 0;
  padding-left: var(--haze-space-5, 1.25rem);
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
`;

const hiddenInput = css`
  display: none;
`;

type PackOutcome = {
  note?: string;
  datasets?: string[];
  error?: string;
};

type LabelsOutcome = {
  note: string;
  invalid: string[];
};

/**
 * Maps a metadata-pack / labels-CSV failure to operator copy: 403 points at the admin
 * token setting, 429 explains the wait, unreachable explains the backend, else the
 * error's own message.
 */
function metadataPackErrorText(error: unknown, action = 'install packs'): string {
  if (error instanceof ApiError && error.status === 403) {
    return `Set the admin token in ⚙ RPC settings to ${action}`;
  }
  const wait = rateLimitWaitSeconds(error);
  if (wait !== null) return `Too many requests — retry after ${wait}s.`;
  if (isBackendUnreachable(error)) {
    return 'The backend is unreachable — check that it is running and connected.';
  }
  return errorMessage(error);
}

const formatIso = (iso: string | null): string | null => {
  if (iso === null) return null;
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? iso : formatDateTime(parsed);
};

function datasetSummary(pack: MetadataPackStatus): string {
  const count = pack.datasets.length;
  const chainIds = Array.from(
    new Set(
      pack.datasets
        .map(dataset => dataset.chainId)
        .filter((chainId): chainId is number => chainId !== undefined),
    ),
  ).sort((a, b) => a - b);
  const chains = chainIds.length > 0 ? ` · chain ${chainIds.join(', ')}` : '';
  return `${formatNumber(count)} dataset${count === 1 ? '' : 's'}${chains}`;
}

function packStatusText(pack: MetadataPackStatus): string {
  if (!pack.installed) {
    return pack.inCatalog ? 'Not installed' : 'Not installed — no longer in the catalog';
  }
  const parts = ['Installed'];
  if (pack.itemCount !== null) {
    parts.push(`${formatNumber(pack.itemCount)} item${pack.itemCount === 1 ? '' : 's'}`);
  }
  const updated = formatIso(pack.updatedAt ?? pack.installedAt);
  if (updated !== null) parts.push(`updated ${updated}`);
  if (!pack.inCatalog) parts.push('no longer in the catalog');
  return parts.join(' · ');
}

function PackRow({
  pack,
  busyAction,
  disabled,
  outcome,
  onInstall,
  onRemove,
}: {
  pack: MetadataPackStatus;
  busyAction: 'install' | 'remove' | null;
  disabled: boolean;
  outcome: PackOutcome | undefined;
  onInstall: () => void;
  onRemove: () => void;
}) {
  return (
    <li className={packRow} data-testid="ops-pack-row" data-pack-id={pack.id}>
      <div className={packHead}>
        <h4 className={packName}>{pack.name}</h4>
        <span className={packStatus} data-testid="ops-pack-status">
          {packStatusText(pack)}
        </span>
      </div>
      <p className={packDescription}>{pack.description}</p>
      <dl className={metaGrid}>
        <div className={metaItem}>
          <dt className={metaLabel}>Source</dt>
          <dd className={metaValue}>
            <a href={pack.sourceUrl} target="_blank" rel="noreferrer">
              {pack.source}
            </a>
          </dd>
        </div>
        <div className={metaItem}>
          <dt className={metaLabel}>License</dt>
          <dd className={metaValue}>
            {pack.licenseUrl === undefined ? (
              pack.license
            ) : (
              <a href={pack.licenseUrl} target="_blank" rel="noreferrer">
                {pack.license}
              </a>
            )}
          </dd>
        </div>
        <div className={metaItem}>
          <dt className={metaLabel}>Datasets</dt>
          <dd className={metaValue} title={pack.datasets.map(dataset => dataset.label).join(', ')}>
            {datasetSummary(pack)}
          </dd>
        </div>
        {pack.installed && pack.itemCount !== null && (
          <div className={metaItem}>
            <dt className={metaLabel}>Items</dt>
            <dd className={metaValue}>{formatNumber(pack.itemCount)}</dd>
          </div>
        )}
      </dl>
      <p className={packNotes}>{pack.notes}</p>
      <div className={packActions}>
        {pack.inCatalog && (
          <Button
            variant="primary"
            size="sm"
            onClick={onInstall}
            loading={busyAction === 'install'}
            disabled={disabled}
            data-testid="ops-pack-install"
          >
            {pack.installed ? 'Reinstall' : 'Install'}
          </Button>
        )}
        {pack.installed && (
          <Button
            variant="outline"
            size="sm"
            onClick={onRemove}
            loading={busyAction === 'remove'}
            disabled={disabled}
            data-testid="ops-pack-remove"
          >
            Remove
          </Button>
        )}
      </div>
      {outcome?.note !== undefined && (
        <div className={packNote} data-testid="ops-pack-note">
          <span>{outcome.note}</span>
          {outcome.datasets?.map(line => (
            <span key={line} className={datasetLine}>
              {line}
            </span>
          ))}
        </div>
      )}
      {outcome?.error !== undefined && (
        <p className={packError} role="alert" data-testid="ops-pack-error">
          {outcome.error}
        </p>
      )}
    </li>
  );
}

export function MetadataPacksCard({ className }: { className?: string }) {
  const packsQuery = useMetadataPacks();
  const [busy, setBusy] = useState<{ packId: string; action: 'install' | 'remove' } | null>(null);
  const [outcomes, setOutcomes] = useState<Record<string, PackOutcome>>({});
  const [labelsBusy, setLabelsBusy] = useState<'export' | 'import' | null>(null);
  const [labelsOutcome, setLabelsOutcome] = useState<LabelsOutcome | null>(null);
  const [labelsError, setLabelsError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const setOutcome = (packId: string, outcome: PackOutcome) => {
    setOutcomes(previous => ({ ...previous, [packId]: outcome }));
  };

  const runInstall = async (pack: MetadataPackStatus) => {
    setBusy({ packId: pack.id, action: 'install' });
    setOutcome(pack.id, {});
    try {
      const result = await installMetadataPack(pack.id);
      setOutcome(pack.id, {
        note: `Installed ${result.pack.name} — ${formatNumber(result.accepted)} items accepted, ${formatNumber(result.skipped)} skipped (${formatNumber(result.durationMs)} ms).`,
        datasets: result.datasets.map(
          dataset =>
            `${dataset.label}: ${formatNumber(dataset.accepted)} accepted, ${formatNumber(dataset.skipped)} skipped`,
        ),
      });
      await packsQuery.refetch();
    } catch (error) {
      setOutcome(pack.id, { error: metadataPackErrorText(error, 'install packs') });
    } finally {
      setBusy(null);
    }
  };

  const runRemove = async (pack: MetadataPackStatus) => {
    setBusy({ packId: pack.id, action: 'remove' });
    setOutcome(pack.id, {});
    try {
      await removeMetadataPack(pack.id);
      setOutcome(pack.id, { note: `Removed ${pack.name} — its data is gone from this backend.` });
      await packsQuery.refetch();
    } catch (error) {
      setOutcome(pack.id, { error: metadataPackErrorText(error, 'remove packs') });
    } finally {
      setBusy(null);
    }
  };

  const runExportCsv = async () => {
    setLabelsBusy('export');
    setLabelsOutcome(null);
    setLabelsError(null);
    try {
      await downloadLabelsCsv();
      setLabelsOutcome({ note: 'Labels CSV downloaded.', invalid: [] });
    } catch (error) {
      setLabelsError(metadataPackErrorText(error, 'export labels'));
    } finally {
      setLabelsBusy(null);
    }
  };

  const openCsvPicker = () => {
    fileInputRef.current?.click();
  };

  const runImportCsv = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Clear the input so picking the same file again still fires a change event.
    event.target.value = '';
    if (file === undefined) return;
    setLabelsBusy('import');
    setLabelsOutcome(null);
    setLabelsError(null);
    try {
      const text = await file.text();
      const result = await importLabelsCsv(text);
      const invalid = result.invalidRows.slice(0, 3).map(row => `line ${row.line}: ${row.reason}`);
      const extra = result.invalid - invalid.length;
      if (extra > 0)
        invalid.push(`…and ${formatNumber(extra)} more invalid row${extra === 1 ? '' : 's'}`);
      setLabelsOutcome({
        note: `Imported ${formatNumber(result.imported)} label(s) — ${formatNumber(result.invalid)} invalid row(s) skipped`,
        invalid,
      });
    } catch (error) {
      setLabelsError(metadataPackErrorText(error, 'import labels'));
    } finally {
      setLabelsBusy(null);
    }
  };

  const packs = packsQuery.data?.packs;
  const actionBusy = busy !== null;

  return (
    <div className={cx(fullRow, className)} data-testid="ops-metadata-packs-card">
      <Card>
        <CardHeader>
          <CardTitle>Metadata packs</CardTitle>
          <CardDescription>
            Catalog-only distribution: the app ships only the catalog below. No pack data is
            downloaded automatically — a pack's datasets are fetched from its source and imported on
            the server only when you click Install.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className={stack}>
            {packsQuery.error !== undefined && (
              <div className={unavailableBox} role="alert" data-testid="ops-packs-unavailable">
                <p className={unavailableText}>
                  Metadata packs unavailable —{' '}
                  {metadataPackErrorText(packsQuery.error, 'load packs')}
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void packsQuery.refetch()}
                  loading={packsQuery.fetching}
                >
                  Retry packs
                </Button>
              </div>
            )}
            {packs === undefined ? (
              packsQuery.error === undefined ? (
                <p className={emptyNote}>Loading metadata packs…</p>
              ) : null
            ) : packs.length === 0 ? (
              <p className={emptyNote}>No metadata packs are known to this backend.</p>
            ) : (
              <ul className={packList}>
                {packs.map(pack => (
                  <PackRow
                    key={pack.id}
                    pack={pack}
                    busyAction={busy?.packId === pack.id ? busy.action : null}
                    disabled={actionBusy || labelsBusy !== null}
                    outcome={outcomes[pack.id]}
                    onInstall={() => void runInstall(pack)}
                    onRemove={() => void runRemove(pack)}
                  />
                ))}
              </ul>
            )}

            <section className={sectionBlock}>
              <h4 className={sectionTitle}>Labels CSV</h4>
              <p className={sectionHint}>
                Export every address label on this backend as CSV, or import a CSV whose header
                includes chainId and address (optional label, note). Imported rows become your own
                user labels. Both directions require the admin token when the server has ADMIN_TOKEN
                set.
              </p>
              <div className={packActions}>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void runExportCsv()}
                  loading={labelsBusy === 'export'}
                  disabled={labelsBusy !== null || actionBusy}
                  data-testid="labels-csv-export"
                >
                  Export labels CSV
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={openCsvPicker}
                  loading={labelsBusy === 'import'}
                  disabled={labelsBusy !== null || actionBusy}
                  data-testid="labels-csv-import-button"
                >
                  Import labels CSV…
                </Button>
                <input
                  ref={fileInputRef}
                  className={hiddenInput}
                  type="file"
                  accept=".csv,text/csv"
                  onChange={event => void runImportCsv(event)}
                  data-testid="labels-csv-import"
                />
              </div>
              {labelsOutcome !== null && (
                <div className={packNote} data-testid="labels-csv-note">
                  <span>{labelsOutcome.note}</span>
                  {labelsOutcome.invalid.length > 0 && (
                    <ul className={invalidList}>
                      {labelsOutcome.invalid.map(line => (
                        <li key={line}>{line}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
              {labelsError !== null && (
                <p className={packError} role="alert" data-testid="labels-csv-error">
                  {labelsError}
                </p>
              )}
            </section>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
