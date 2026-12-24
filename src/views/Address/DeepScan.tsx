import { css } from '@linaria/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useControl } from 'react-use-control';
import { Alert, Input } from 'haze-ui';

import { Button } from '@/components/ui/Button';
import { LoadingState } from '@/components/ui/LoadingState';
import { SegmentedProgressBar, type SegmentStatus } from '@/components/ui/SegmentedProgressBar';
import {
  estimateRangeEta,
  formatEtaDuration,
  recordEtaSample,
  type EtaSample,
  type EtaTracker,
} from '@/components/events/IndexingRangeManager';
import { ApiError } from '@/util/apiError';
import { formatNumber } from '@/util/format';
import {
  catchupScanJob,
  deleteScanJob,
  pauseScanJob,
  resumeScanJob,
  scanJobFromTxPayload,
  startScanJob,
  useScanJob,
  type ScanJob,
  type ScanJobStatus,
} from '@/services/addressScan';
import { parseScanStartBlock } from '@/views/Address/scanStartBlock';
import { describeApiError } from '@/util/adminGate';
import { t, useLocale } from '@/i18n';

const isScanConflict = (error: unknown): error is ApiError =>
  error instanceof ApiError && error.status === 400 && error.code === 'scan_conflict';

const isAlreadyCaughtUp = (error: unknown): error is ApiError =>
  error instanceof ApiError && error.status === 400 && error.code === 'already_caught_up';

const STATUS_LINE_KEY = {
  pending: 'addressScan.status.pending',
  running: 'addressScan.status.running',
  paused: 'addressScan.status.paused',
  error: 'addressScan.status.error',
  complete: 'addressScan.status.complete',
} as const satisfies Record<ScanJobStatus, string>;

// Resolved at call time: a module-scope string table would freeze the import-time locale.
const statusLine = (status: ScanJobStatus): string => t(STATUS_LINE_KEY[status]);

const SEGMENT_STATUS: Record<ScanJobStatus, SegmentStatus> = {
  pending: 'pending',
  running: 'indexing',
  paused: 'paused',
  error: 'error',
  complete: 'completed',
};

const toRangeStatus = (status: ScanJobStatus): EtaTracker['status'] => {
  if (status === 'running') return 'indexing';
  if (status === 'complete') return 'completed';
  return status;
};

export const recordScanEtaSample = (
  tracker: EtaTracker | undefined,
  job: ScanJob | undefined,
  now: number,
): EtaTracker =>
  recordEtaSample(
    tracker,
    {
      status: job === undefined ? 'paused' : toRangeStatus(job.status),
      direction: 'forward',
      currentBlock: job === undefined ? null : BigInt(job.cursorBlock),
    },
    now,
  );

export const estimateScanEta = (
  samples: readonly EtaSample[],
  job: ScanJob,
): { blocksPerSec: number; remainingMs: number } | null =>
  estimateRangeEta(samples, {
    fromBlock: BigInt(job.fromBlock),
    toBlock: BigInt(job.toBlock),
    direction: 'forward',
    currentBlock: BigInt(job.cursorBlock),
  });

type ScanAction = 'start' | 'force-start' | 'pause' | 'resume' | 'catchup' | 'delete';

const panelStyle = css`
  border: 1px solid var(--haze-color-border);
  border-radius: 8px;
  background: var(--haze-color-bg-subtle);
  padding: var(--haze-space-4);
  margin-bottom: var(--haze-space-4);
`;

const titleRowStyle = css`
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--haze-space-2);

  @media (max-width: 768px) {
    flex-wrap: wrap;
  }
`;

const titleStyle = css`
  margin: 0;
  font-size: 1rem;
  font-weight: 600;
`;

const mutedStyle = css`
  margin: var(--haze-space-2) 0 0;
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
`;

const startRowStyle = css`
  display: flex;
  align-items: center;
  gap: var(--haze-space-2);
  margin-top: var(--haze-space-3);

  @media (max-width: 640px) {
    flex-wrap: wrap;
  }
`;

const fromBlockInputStyle = css`
  input {
    width: 220px;
    font-family: var(--haze-font-mono);
  }
`;

const tracesToggleStyle = css`
  display: inline-flex;
  align-items: center;
  gap: var(--haze-space-1);
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
  cursor: pointer;
  user-select: none;
`;

const actionsRowStyle = css`
  display: flex;
  align-items: center;
  gap: var(--haze-space-2);
  margin-top: var(--haze-space-3);
  flex-wrap: wrap;
`;

const statusLineStyle = css`
  margin: var(--haze-space-2) 0 0;
  font-size: var(--haze-text-sm);
`;

const metaLineStyle = css`
  margin: var(--haze-space-1) 0 0;
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text-muted);
`;

const completeLineStyle = css`
  margin: var(--haze-space-2) 0 0;
  padding: var(--haze-space-2) var(--haze-space-3);
  border-radius: 6px;
  border: 1px solid var(--haze-color-success);
  background: color-mix(in srgb, var(--haze-color-success) 10%, transparent);
  font-size: var(--haze-text-sm);
`;

const hintListStyle = css`
  margin: var(--haze-space-2) 0 0;
  padding-left: 18px;
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);

  li + li {
    margin-top: 4px;
  }
`;

const progressBarWrapStyle = css`
  margin-top: var(--haze-space-3);
`;

const blockStyle = css`
  margin-top: var(--haze-space-2);
`;

type DeepScanProps = {
  chainId: number;
  address: string;
  txPayload: unknown;
};

// Client-authored catch-up notices are stored as message keys so a live language
// switch re-renders the mounted notice.
type CatchupNoticeKey = 'addressScan.catchingUp' | 'addressScan.alreadyAtChainHead';

export function DeepScan({ chainId, address, txPayload }: DeepScanProps) {
  useLocale();
  const scan = useScanJob(chainId, address);
  const payloadJob = useMemo(() => scanJobFromTxPayload(txPayload), [txPayload]);

  const job: ScanJob | null | undefined = scan.data !== undefined ? scan.data : payloadJob;

  const etaTrackerRef = useRef<EtaTracker | undefined>(undefined);
  const [eta, setEta] = useState<{ blocksPerSec: number; remainingMs: number } | null>(null);
  const jobForSampling = job ?? undefined;
  useEffect(() => {
    if (jobForSampling === undefined) {
      etaTrackerRef.current = undefined;
      setEta(null);
      return;
    }
    etaTrackerRef.current = recordScanEtaSample(etaTrackerRef.current, jobForSampling, Date.now());
    setEta(estimateScanEta(etaTrackerRef.current.samples, jobForSampling));
  }, [jobForSampling, scan.dataUpdatedAt]);

  const [action, setAction] = useState<ScanAction | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [conflictMessage, setConflictMessage] = useState<string | null>(null);
  const [catchupNotice, setCatchupNotice] = useState<CatchupNoticeKey | null>(null);
  const [fromBlockInput, , fromBlockControl] = useControl('');
  const [includeTraces, setIncludeTraces] = useState(false);

  const liveStatus = scan.data?.status;
  useEffect(() => {
    if (liveStatus === 'pending' || liveStatus === 'running') setCatchupNotice(null);
  }, [liveStatus]);

  const startBlock = parseScanStartBlock(fromBlockInput);
  const fromBlockValid = startBlock.ok;
  const parsedFrom: number | 'earliest' = startBlock.ok ? startBlock.value : 'earliest';

  const runAction = (kind: ScanAction, invoke: () => Promise<unknown>, fallback: string): void => {
    setAction(kind);
    setActionError(null);
    setConflictMessage(null);
    setCatchupNotice(null);
    invoke()
      .then(() => scan.refetch())
      .catch((error: unknown) => {
        if (kind === 'start' && isScanConflict(error)) {
          setConflictMessage(error.message);
        }
        else if (kind === 'catchup' && isAlreadyCaughtUp(error)) {
          setCatchupNotice('addressScan.alreadyAtChainHead');
        } else {
          setActionError(describeApiError(error, fallback));
        }
      })
      .finally(() => setAction(null));
  };

  const start = (force: boolean): void => {
    runAction(
      force ? 'force-start' : 'start',
      () =>
        startScanJob(chainId, address, {
          ...(parsedFrom === 'earliest' ? {} : { fromBlock: parsedFrom }),
          ...(force ? { force: true } : {}),
          ...(includeTraces ? { includeTraces: true } : {}),
        }),
      t('addressScan.startFailed'),
    );
  };

  const catchup = (): void => {
    runAction(
      'catchup',
      async () => {
        const updated = await catchupScanJob(chainId, address);
        if (updated !== null) setCatchupNotice('addressScan.catchingUp');
      },
      t('addressScan.catchupFailed'),
    );
  };

  if (job === undefined) {
    if (scan.error !== undefined) {
      return (
        <section className={panelStyle} data-testid="deep-scan-panel">
          <h3 className={titleStyle}>{t('addressScan.title')}</h3>
          <div className={blockStyle}>
            <Alert variant="warning">
              {t('addressScan.statusUnavailable', { message: scan.error.message })}
            </Alert>
          </div>
        </section>
      );
    }
    return (
      <section className={panelStyle} data-testid="deep-scan-panel">
        <LoadingState message={t('addressScan.checking')} />
      </section>
    );
  }

  if (job === null) {
    return (
      <section className={panelStyle} data-testid="deep-scan-panel">
        <div className={titleRowStyle}>
          <h3 className={titleStyle}>{t('addressScan.title')}</h3>
        </div>
        <p className={statusLineStyle}>{t('addressScan.intro')}</p>
        <div className={startRowStyle}>
          <Input
            className={fromBlockInputStyle}
            aria-label={t('addressScan.startBlockLabel')}
            placeholder={t('addressScan.startBlockPlaceholder')}
            inputMode="numeric"
            value={fromBlockControl}
            disabled={action !== null}
          />
          <Button
            size="sm"
            onClick={() => start(false)}
            disabled={!fromBlockValid}
            loading={action === 'start'}
            data-testid="deep-scan-start"
          >
            {t('addressScan.start')}
          </Button>
          <label className={tracesToggleStyle}>
            <input
              type="checkbox"
              checked={includeTraces}
              onChange={e => setIncludeTraces(e.target.checked)}
              disabled={action !== null}
              data-testid="deep-scan-include-traces"
            />
            {t('addressScan.includeTraces')}
          </label>
          {!fromBlockValid && (
            <span className={mutedStyle}>{t('addressScan.startBlockInvalid')}</span>
          )}
        </div>
        {conflictMessage !== null && (
          <div className={blockStyle} data-testid="deep-scan-conflict">
            <Alert variant="warning">
              <p>{conflictMessage}</p>
              <p>{t('addressScan.conflictNote')}</p>
              <Button
                variant="danger"
                size="sm"
                onClick={() => start(true)}
                loading={action === 'force-start'}
                data-testid="deep-scan-force-restart"
              >
                {t('addressScan.forceRestart')}
              </Button>
            </Alert>
          </div>
        )}
        <ul className={hintListStyle}>
          <li>{t('addressScan.hint.nonGenesis')}</li>
          <li>{t('addressScan.hint.traces')}</li>
          <li>{t('addressScan.hint.archiveRpc')}</li>
          <li>{t('addressScan.hint.backendLifetime')}</li>
        </ul>
        {actionError !== null && (
          <div className={blockStyle} data-testid="deep-scan-action-error">
            <Alert variant="danger">{actionError}</Alert>
          </div>
        )}
      </section>
    );
  }

  const progressPercent =
    job.blocksTotal > 0 ? Math.min(100, (job.blocksWalked / job.blocksTotal) * 100) : 0;

  return (
    <section className={panelStyle} data-testid="deep-scan-panel">
      <div className={titleRowStyle}>
        <h3 className={titleStyle}>{t('addressScan.title')}</h3>
        <span className={metaLineStyle} data-testid="deep-scan-status">
          {statusLine(job.status)}
        </span>
      </div>
      <div className={progressBarWrapStyle}>
        <SegmentedProgressBar
          segments={[
            {
              rangeId: 0,
              fromBlock: job.fromBlock,
              toBlock: job.toBlock,
              currentBlock: job.cursorBlock,
              status: SEGMENT_STATUS[job.status],
              progress: progressPercent,
            },
          ]}
        />
      </div>
      <p className={metaLineStyle} data-testid="deep-scan-progress">
        {t('addressScan.progress', {
          walked: formatNumber(job.blocksWalked),
          total: formatNumber(job.blocksTotal),
          percent: progressPercent.toFixed(1),
          cursor: formatNumber(job.cursorBlock),
        })}
      </p>
      <p className={metaLineStyle} data-testid="deep-scan-txs">
        {t('addressScan.txsFound', { count: formatNumber(job.txsFound) })}
      </p>
      {job.tracesRequested && (
        <p className={metaLineStyle} data-testid="deep-scan-traces">
          {job.tracesSupported === false
            ? t('addressScan.tracesUnavailable')
            : t('addressScan.tracesRecorded', { count: formatNumber(job.tracesRecorded) })}
        </p>
      )}
      <p className={metaLineStyle} data-testid="deep-scan-eta">
        {eta === null
          ? t('addressScan.etaUnknown')
          : t('addressScan.eta', {
              duration: formatEtaDuration(eta.remainingMs),
              rate: eta.blocksPerSec.toFixed(1),
            })}
      </p>
      <div className={actionsRowStyle}>
        {job.status === 'running' && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              runAction('pause', () => pauseScanJob(chainId, address), t('addressScan.pauseFailed'))}
            loading={action === 'pause'}
            data-testid="deep-scan-pause"
          >
            {t('addressScan.pause')}
          </Button>
        )}
        {(job.status === 'paused' || job.status === 'error') && (
          <Button
            size="sm"
            onClick={() =>
              runAction(
                'resume',
                () => resumeScanJob(chainId, address),
                t('addressScan.resumeFailed'),
              )}
            loading={action === 'resume'}
            data-testid="deep-scan-resume"
          >
            {t('addressScan.resume')}
          </Button>
        )}
        {(job.status === 'complete' || job.status === 'paused' || job.status === 'error') && (
          <Button
            variant="secondary"
            size="sm"
            onClick={catchup}
            loading={action === 'catchup'}
            data-testid="deep-scan-catchup"
          >
            {t('addressScan.catchup')}
          </Button>
        )}
        <Button
          variant="ghost"
          size="sm"
          title={t('addressScan.deleteTitle')}
          onClick={() =>
            runAction(
              'delete',
              () => deleteScanJob(chainId, address),
              t('addressScan.deleteFailed'),
            )}
          loading={action === 'delete'}
          data-testid="deep-scan-delete"
        >
          {t('addressScan.delete')}
        </Button>
      </div>
      {catchupNotice !== null && (
        <p className={mutedStyle} data-testid="deep-scan-catchup-notice">
          {t(catchupNotice)}
        </p>
      )}
      {job.status === 'error' && job.errorMessage !== null && (
        <div className={blockStyle} data-testid="deep-scan-error">
          <Alert variant="danger">{job.errorMessage}</Alert>
        </div>
      )}
      {job.status === 'complete' && job.coverage === 'complete' && (
        <p className={completeLineStyle} data-testid="deep-scan-complete">
          {t('addressScan.completeLine', { toBlock: formatNumber(job.toBlock) })}
        </p>
      )}
      {job.status === 'complete' && job.coverage === null && (
        <p className={mutedStyle}>
          {t('addressScan.finishedPartial', {
            fromBlock: formatNumber(job.fromBlock),
            toBlock: formatNumber(job.toBlock),
          })}
        </p>
      )}
      {actionError !== null && (
        <div className={blockStyle} data-testid="deep-scan-action-error">
          <Alert variant="danger">{actionError}</Alert>
        </div>
      )}
    </section>
  );
}
