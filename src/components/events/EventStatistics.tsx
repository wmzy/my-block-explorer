import { useState, useEffect, useCallback, useRef } from 'react';
import { css, cx } from '@linaria/core';
import type { Address } from 'viem';
import { get } from '@/util/http';
import { formatNumber } from '@/util/format';
import {
  EVENT_RANGES_POLL_INTERVAL,
  useEventRanges,
} from '@/services/eventsRanges';
import { useGenerationGuard } from '@/util/useGenerationGuard';
import { t, useLocale } from '@/i18n';

type IndexingStatus = {
  chainId: number;
  contractAddress: Address;
  status: 'idle' | 'indexing' | 'error';
  creationBlock: number;
  lastIndexedBlock: number;
  latestBlock: number;
  totalEventsIndexed: number;
  eventTypes: string[];
  errorMessage?: string;
};

type EventStatisticsProps = {
  chainId: number;
  contractAddress: Address;
  className?: string;
  onRefresh?: () => void;
  onEventsUpdated?: () => void;
};

type RangeStatus = 'pending' | 'indexing' | 'paused' | 'completed' | 'error';
type RangeDirection = 'forward' | 'backward';

type IndexingRangeSummary = {
  fromBlock: number | string;
  toBlock: number | string;
  currentBlock: number | string | null;
  status: RangeStatus;
  direction: RangeDirection;
};

type IndexingCoverage = {
  coveredBlocks: number;
  spanBlocks: number;
  coverage: number;
};

const CHECKPOINTED_STATUSES: ReadonlySet<RangeStatus> = new Set(['indexing', 'paused', 'error']);

export const computeIndexingCoverage = (ranges: IndexingRangeSummary[]): IndexingCoverage => {
  if (ranges.length === 0) return { coveredBlocks: 0, spanBlocks: 0, coverage: 0 };

  const spanStart = Math.min(...ranges.map(r => Number(r.fromBlock)));
  const spanEnd = Math.max(...ranges.map(r => Number(r.toBlock)));
  const spanBlocks = spanEnd - spanStart + 1;
  if (spanBlocks <= 0) return { coveredBlocks: 0, spanBlocks: 0, coverage: 0 };

  const intervals: Array<[number, number]> = [];
  for (const range of ranges) {
    const from = Number(range.fromBlock);
    const to = Number(range.toBlock);
    if (range.status === 'completed') {
      intervals.push([from, to]);
    } else if (CHECKPOINTED_STATUSES.has(range.status) && range.currentBlock !== null) {
      const current = Math.min(Math.max(Number(range.currentBlock), from), to);
      intervals.push(range.direction === 'backward' ? [current, to] : [from, current]);
    }
  }

  intervals.sort((a, b) => a[0] - b[0]);
  let coveredBlocks = 0;
  let mergedEnd: number | null = null;
  for (const [start, end] of intervals) {
    if (mergedEnd === null || start > mergedEnd) {
      coveredBlocks += end - start + 1;
      mergedEnd = end;
    } else if (end > mergedEnd) {
      coveredBlocks += end - mergedEnd;
      mergedEnd = end;
    }
  }

  return {
    coveredBlocks,
    spanBlocks,
    coverage: Math.min(100, (coveredBlocks / spanBlocks) * 100),
  };
};

const barStyle = css`
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 10px 16px;
  background: var(--haze-color-bg-subtle);
  border: 1px solid var(--haze-color-border);
  border-radius: 8px;
  margin-bottom: 16px;
  font-size: 13px;
  color: var(--haze-color-text-secondary);
  flex-wrap: wrap;
`;

const metricStyle = css`
  display: flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
`;

const metricValueStyle = css`
  font-weight: 600;
  color: var(--haze-color-text);
`;

const coverageScopeStyle = css`
  font-size: 11px;
  color: var(--haze-color-text-secondary);
`;

const separatorStyle = css`
  width: 1px;
  height: 16px;
  background: var(--haze-color-border);
`;

const progressWrapperStyle = css`
  flex: 1;
  min-width: 120px;
  display: flex;
  align-items: center;
  gap: 8px;
`;

const progressTrackStyle = css`
  flex: 1;
  height: 4px;
  background: var(--haze-color-bg-muted);
  border-radius: 2px;
  overflow: hidden;
`;

const progressFillStyle = css`
  height: 100%;
  background: linear-gradient(90deg, var(--haze-color-primary), var(--haze-color-primary-active));
  border-radius: 2px;
  transition: width 0.3s ease;
`;

const statusDotStyle = css`
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex-shrink: 0;
`;

const refreshBtnStyle = css`
  background: none;
  border: none;
  cursor: pointer;
  padding: 2px 6px;
  border-radius: 4px;
  font-size: 14px;
  color: var(--haze-color-text-secondary);
  &:hover {
    background: var(--haze-color-bg-muted);
  }
`;

const errorTextStyle = css`
  color: var(--haze-color-danger);
  font-size: 12px;
`;

const EventStatistics = ({
  chainId,
  contractAddress,
  className,
  onRefresh,
  onEventsUpdated,
}: EventStatisticsProps) => {
  useLocale();
  const [stats, setStats] = useState<IndexingStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [statusFailed, setStatusFailed] = useState(false);
  const prevEventsRef = useRef(0);
  const statusGuard = useGenerationGuard();
  const identityRef = useRef(`${chainId}:${contractAddress}`);

  if (identityRef.current !== `${chainId}:${contractAddress}`) {
    identityRef.current = `${chainId}:${contractAddress}`;
    statusGuard.invalidate();
    prevEventsRef.current = 0;
  }

  const rangesQuery = useEventRanges(chainId, contractAddress, stats?.status === 'indexing');
  const { refetch: refetchRanges, fetching: rangesFetching } = rangesQuery;
  const ranges = rangesQuery.data?.ranges ?? [];

  const fetchStatus = useCallback(async () => {
    const requestId = statusGuard.claim();
    const isCurrent = () => statusGuard.isCurrent(requestId);
    try {
      setLoading(true);
      const status = await get<IndexingStatus>(
        `/api/chains/${chainId}/contracts/${contractAddress}/events/indexing-status`,
      );
      if (!isCurrent()) return;
      setStats(status);
      setStatusFailed(false);
      if (status.totalEventsIndexed > prevEventsRef.current) {
        prevEventsRef.current = status.totalEventsIndexed;
        onEventsUpdated?.();
      }
    } catch {
      if (isCurrent()) setStatusFailed(true);
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [chainId, contractAddress, onEventsUpdated, statusGuard]);

  useEffect(() => {
    fetchStatus();
    return () => {
      statusGuard.invalidate();
    };
  }, [fetchStatus, statusGuard]);

  const anyRangeIndexing = ranges.some(r => r.status === 'indexing');

  useEffect(() => {
    if (stats?.status !== 'indexing' && !anyRangeIndexing) return;

    const id = setInterval(fetchStatus, EVENT_RANGES_POLL_INTERVAL);
    return () => clearInterval(id);
  }, [stats?.status, anyRangeIndexing, fetchStatus]);

  const handleRefresh = useCallback(() => {
    fetchStatus();
    void refetchRanges();
    onRefresh?.();
  }, [fetchStatus, refetchRanges, onRefresh]);

  const busy = loading || rangesFetching;

  if (!stats && !statusFailed) return null;

  const coverage = computeIndexingCoverage(ranges);

  const statusColor =
    stats?.status === 'indexing'
      ? 'var(--haze-color-info)'
      : stats?.status === 'error'
        ? 'var(--haze-color-danger)'
        : 'var(--haze-color-success)';

  return (
    <div className={cx(barStyle, className)}>
      <div className={metricStyle}>
        {stats ? (
          <>
            <span className={statusDotStyle} style={{ background: statusColor }} />
            <span className={metricValueStyle}>
              {stats.status === 'indexing'
                ? t('contractEvents.stats.indexing')
                : stats.status === 'error'
                  ? t('contractEvents.stats.error')
                  : t('contractEvents.stats.idle')}
            </span>
          </>
        ) : (
          <span className={errorTextStyle}>{t('contractEvents.stats.unavailable')}</span>
        )}
      </div>

      <div className={separatorStyle} />

      <div className={metricStyle}>
        {t('contractEvents.stats.coverage')}
        <span className={metricValueStyle}>
          {formatNumber(coverage.coveredBlocks)} /{formatNumber(coverage.spanBlocks)}
        </span>
        ({coverage.coverage.toFixed(1)}
        %)
        <span className={coverageScopeStyle}>{t('contractEvents.stats.coverageScope')}</span>
      </div>

      <div className={progressWrapperStyle}>
        <div className={progressTrackStyle}>
          <div className={progressFillStyle} style={{ width: `${coverage.coverage}%` }} />
        </div>
      </div>

      <div className={separatorStyle} />

      <div className={metricStyle}>
        {t('contractEvents.stats.events')}
        <span className={metricValueStyle}>
          {stats ? formatNumber(stats.totalEventsIndexed || 0) : '—'}
        </span>
      </div>

      <div className={separatorStyle} />

      <div className={metricStyle}>
        {t('contractEvents.stats.types')}
        <span className={metricValueStyle}>{stats ? stats.eventTypes?.length || 0 : '—'}</span>
      </div>

      {stats?.errorMessage && (
        <>
          <div className={separatorStyle} />
          <span className={errorTextStyle}>{stats.errorMessage}</span>
        </>
      )}

      <button
        className={refreshBtnStyle}
        onClick={handleRefresh}
        disabled={busy}
        title={t('contractEvents.stats.refreshTitle')}
      >
        {busy ? '...' : '↻'}
      </button>
    </div>
  );
};

export default EventStatistics;
