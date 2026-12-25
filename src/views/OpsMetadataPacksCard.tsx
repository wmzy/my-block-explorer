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
import { t, tPlural, useLocale } from '@/i18n';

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
function metadataPackErrorText(error: unknown, action?: string): string {
  if (error instanceof ApiError && error.status === 403) {
    return t('ops.packs.error.adminToken', {
      action: action ?? t('ops.packs.action.install'),
    });
  }
  const wait = rateLimitWaitSeconds(error);
  if (wait !== null) return t('ops.error.tooManyRequests', { seconds: wait });
  if (isBackendUnreachable(error)) {
    return t('ops.packs.error.unreachable');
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
  const chains =
    chainIds.length > 0 ? ` · ${t('ops.packs.chainList', { chains: chainIds.join(', ') })}` : '';
  return `${tPlural('ops.packs.datasets', count, { num: formatNumber(count) })}${chains}`;
}

function packStatusText(pack: MetadataPackStatus): string {
  if (!pack.installed) {
    return pack.inCatalog
      ? t('ops.packs.status.notInstalled')
      : t('ops.packs.status.notInstalledLeft');
  }
  const parts = [t('ops.packs.status.installed')];
  if (pack.itemCount !== null) {
    parts.push(
      tPlural('ops.packs.status.items', pack.itemCount, {
        num: formatNumber(pack.itemCount),
      }),
    );
  }
  const updated = formatIso(pack.updatedAt ?? pack.installedAt);
  if (updated !== null) parts.push(t('ops.packs.status.updated', { date: updated }));
  if (!pack.inCatalog) parts.push(t('ops.packs.status.leftCatalog'));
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
  useLocale();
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
          <dt className={metaLabel}>{t('ops.packs.field.source')}</dt>
          <dd className={metaValue}>
            <a href={pack.sourceUrl} target="_blank" rel="noreferrer">
              {pack.source}
            </a>
          </dd>
        </div>
        <div className={metaItem}>
          <dt className={metaLabel}>{t('ops.packs.field.license')}</dt>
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
          <dt className={metaLabel}>{t('ops.packs.field.datasets')}</dt>
          <dd className={metaValue} title={pack.datasets.map(dataset => dataset.label).join(', ')}>
            {datasetSummary(pack)}
          </dd>
        </div>
        {pack.installed && pack.itemCount !== null && (
          <div className={metaItem}>
            <dt className={metaLabel}>{t('ops.packs.field.items')}</dt>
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
            {pack.installed ? t('ops.packs.reinstall') : t('ops.packs.install')}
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
            {t('ops.packs.remove')}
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
  useLocale();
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
        note: t('ops.packs.installed', {
          name: result.pack.name,
          accepted: formatNumber(result.accepted),
          skipped: formatNumber(result.skipped),
          duration: formatNumber(result.durationMs),
        }),
        datasets: result.datasets.map(dataset =>
          t('ops.packs.datasetLine', {
            label: dataset.label,
            accepted: formatNumber(dataset.accepted),
            skipped: formatNumber(dataset.skipped),
          }),
        ),
      });
      await packsQuery.refetch();
    } catch (error) {
      setOutcome(pack.id, {
        error: metadataPackErrorText(error, t('ops.packs.action.install')),
      });
    } finally {
      setBusy(null);
    }
  };

  const runRemove = async (pack: MetadataPackStatus) => {
    setBusy({ packId: pack.id, action: 'remove' });
    setOutcome(pack.id, {});
    try {
      await removeMetadataPack(pack.id);
      setOutcome(pack.id, { note: t('ops.packs.removed', { name: pack.name }) });
      await packsQuery.refetch();
    } catch (error) {
      setOutcome(pack.id, {
        error: metadataPackErrorText(error, t('ops.packs.action.remove')),
      });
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
      setLabelsOutcome({ note: t('ops.labels.downloaded'), invalid: [] });
    } catch (error) {
      setLabelsError(metadataPackErrorText(error, t('ops.packs.action.exportLabels')));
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
      const invalid = result.invalidRows
        .slice(0, 3)
        .map(row => t('ops.labels.invalidLine', { line: row.line, reason: row.reason }));
      const extra = result.invalid - invalid.length;
      if (extra > 0)
        invalid.push(
          tPlural('ops.labels.moreInvalid', extra, { num: formatNumber(extra) }),
        );
      setLabelsOutcome({
        note: t('ops.labels.imported', {
          imported: formatNumber(result.imported),
          invalid: formatNumber(result.invalid),
        }),
        invalid,
      });
    } catch (error) {
      setLabelsError(metadataPackErrorText(error, t('ops.packs.action.importLabels')));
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
          <CardTitle>{t('ops.packs.title')}</CardTitle>
          <CardDescription>{t('ops.packs.description')}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className={stack}>
            {packsQuery.error !== undefined && (
              <div className={unavailableBox} role="alert" data-testid="ops-packs-unavailable">
                <p className={unavailableText}>
                  {t('ops.packs.unavailable', {
                    error: metadataPackErrorText(
                      packsQuery.error,
                      t('ops.packs.action.load'),
                    ),
                  })}
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void packsQuery.refetch()}
                  loading={packsQuery.fetching}
                >
                  {t('ops.packs.retry')}
                </Button>
              </div>
            )}
            {packs === undefined ? (
              packsQuery.error === undefined ? (
                <p className={emptyNote}>{t('ops.packs.loading')}</p>
              ) : null
            ) : packs.length === 0 ? (
              <p className={emptyNote}>{t('ops.packs.empty')}</p>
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
              <h4 className={sectionTitle}>{t('ops.labels.title')}</h4>
              <p className={sectionHint}>{t('ops.labels.hint')}</p>
              <div className={packActions}>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void runExportCsv()}
                  loading={labelsBusy === 'export'}
                  disabled={labelsBusy !== null || actionBusy}
                  data-testid="labels-csv-export"
                >
                  {t('ops.labels.exportButton')}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={openCsvPicker}
                  loading={labelsBusy === 'import'}
                  disabled={labelsBusy !== null || actionBusy}
                  data-testid="labels-csv-import-button"
                >
                  {t('ops.labels.importButton')}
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
