import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { SegmentedProgressBar } from '../ui/SegmentedProgressBar';
import { LoadingState } from '../ui/LoadingState';
import { ErrorState } from '../ui/ErrorState';
import { toast } from 'haze-ui';
import { get, post, del } from '@/util/http';
import { ApiError } from '@/util/apiError';
import { formatNumber } from '@/util/format';
import { parseStrictInteger } from '@/util/validation';
import { useEventRanges } from '@/services/eventsRanges';
import { useGenerationGuard } from '@/util/useGenerationGuard';
import { describeApiError } from '@/util/adminGate';
import { t, useLocale } from '@/i18n';
import { richMessage } from '@/i18n/rich';
import {
  CATCHUP_ACTION_LOADING,
  quickCreateToast,
  type QuickCreateResponse,
} from './indexingRangeManager/quickCreate';
import {
  estimateRangeEta,
  formatEtaDuration,
  recordEtaSample,
  type EtaTracker,
} from './indexingRangeManager/eta';
import {
  CHECKPOINTED_RANGE_STATUSES,
  furthestIndexedBlock,
  toModelIndexingRange,
} from './indexingRangeManager/rangeModel';
import { findFirstOverlap, overlapWarningText, quickModeBounds } from './indexingRangeManager/overlap';
import {
  actionButtonStyles,
  addFormStyles,
  containerStyles,
  directionBadgeStyles,
  emptyStateStyles,
  headerStyles,
  inputGroupStyles,
  quickActionsStyles,
  quickButtonStyles,
  rangeInfoStyles,
  rangeItemStyles,
  rangeListStyles,
  stalenessBannerStyles,
  stalenessDotStyles,
  statusBadgeStyles,
  warningStyles,
} from './indexingRangeManager/styles';
import type {
  AddRangeForm,
  IndexingRange,
  OverlapGate,
  QuickCreateForm,
  QuickMode,
} from './indexingRangeManager/types';
import type { RangeDirection, RangeOverlap, RangeStatus } from '@/types/indexingRange';

export { furthestIndexedBlock } from './indexingRangeManager/rangeModel';
export { estimateRangeEta, formatEtaDuration, recordEtaSample } from './indexingRangeManager/eta';
export type { EtaSample, EtaTracker } from './indexingRangeManager/eta';

type Props = {
  chainId: number;
  contractAddress: `0x${string}`;
  creationBlock?: number | null;
  abi?: unknown[];
  onRefresh?: () => void;
};

const defaultFormState: AddRangeForm = {
  fromBlock: '',
  toBlock: '',
  direction: 'forward',
};

const defaultQuickFormState: QuickCreateForm = {
  mode: 'recent',
  blockCount: '1000',
};

const IndexingRangeManager: React.FC<Props> = ({
  chainId,
  contractAddress,
  creationBlock,
  abi,
  onRefresh,
}) => {
  useLocale();
  const [showAddForm, setShowAddForm] = useState(false);
  const [formState, setFormState] = useState<AddRangeForm>(defaultFormState);
  const [quickFormState, setQuickFormState] = useState<QuickCreateForm>(defaultQuickFormState);
  const [overlaps, setOverlaps] = useState<RangeOverlap[]>([]);
  const [actionLoading, setActionLoading] = useState<number | null>(null);
  const [headBlock, setHeadBlock] = useState(0);
  const [pausingRangeIds, setPausingRangeIds] = useState<ReadonlySet<number>>(() => new Set());
  const [overlapGate, setOverlapGate] = useState<OverlapGate | null>(null);
  const [fullHistoryGate, setFullHistoryGate] = useState<{ spanBlocks: number } | null>(null);
  const [fullHistoryConfirmed, setFullHistoryConfirmed] = useState(false);
  const [truncatedNotice, setTruncatedNotice] = useState<number | null>(null);

  const creationBlockNumber = creationBlock ?? 0;
  const hasKnownCreationBlock = creationBlockNumber > 0;
  const quickUrl = `/api/chains/${chainId}/contracts/${contractAddress}/events/ranges/quick`;

  const rangesQuery = useEventRanges(chainId, contractAddress);
  const { refetch: refetchRanges } = rangesQuery;
  const ranges = useMemo(
    () => (rangesQuery.data?.ranges ?? []).map(toModelIndexingRange),
    [rangesQuery.data],
  );
  const maxRangeToBlock = ranges.length > 0 ? Math.max(...ranges.map(r => Number(r.toBlock))) : 0;
  const loading = rangesQuery.data === undefined && rangesQuery.error === undefined;
  const loadFailed = rangesQuery.error !== undefined && rangesQuery.data === undefined;

  useEffect(() => {
    setPausingRangeIds(prev => {
      if (prev.size === 0) return prev;
      const next = new Set<number>();
      for (const id of prev) {
        const range = ranges.find(r => r.rangeId === id);
        if (range?.status === 'indexing') next.add(id);
      }
      return next;
    });
  }, [ranges]);

  const headGuard = useGenerationGuard();
  useEffect(() => {
    if (ranges.length === 0) return;
    const requestId = headGuard.claim();
    get<{ latestBlock?: number }>(
      `/api/chains/${chainId}/contracts/${contractAddress}/events/indexing-status`,
    )
      .then(status => {
        if (headGuard.isCurrent(requestId)) setHeadBlock(status.latestBlock ?? 0);
      })
      .catch(() => {
        // keep the last known head
      });
    return () => {
      headGuard.invalidate();
    };
  }, [ranges, chainId, contractAddress, headGuard]);

  const etaTrackersRef = useRef<Map<number, EtaTracker>>(new Map());
  useEffect(() => {
    const now = Date.now();
    for (const range of ranges) {
      etaTrackersRef.current.set(
        range.rangeId,
        recordEtaSample(etaTrackersRef.current.get(range.rangeId), range, now),
      );
    }
    for (const id of [...etaTrackersRef.current.keys()]) {
      if (!ranges.some(range => range.rangeId === id)) etaTrackersRef.current.delete(id);
    }
  }, [ranges]);
  const rangeEtaText = (range: IndexingRange): string | null => {
    if (range.status !== 'indexing') return null;
    const eta = estimateRangeEta(etaTrackersRef.current.get(range.rangeId)?.samples ?? [], range);
    return eta === null
      ? null
      : t('contractEvents.ranges.etaRemaining', { eta: formatEtaDuration(eta.remainingMs) });
  };
  const maxCurrentBlock = furthestIndexedBlock(ranges);
  const stalenessGap =
    headBlock > 0 && maxCurrentBlock !== null ? Math.max(0, headBlock - maxCurrentBlock) : null;
  const handleAddRange = useCallback(
    async (confirmOverlap = false) => {
      const validBlockTags = ['latest', 'finalized', 'safe', 'earliest'];
      const fromBlockValue = formState.fromBlock.toLowerCase();
      const toBlockValue = formState.toBlock.toLowerCase();

      const isFromTag = validBlockTags.includes(fromBlockValue);
      const isToTag = validBlockTags.includes(toBlockValue);

      const fromBlock = isFromTag ? fromBlockValue : parseStrictInteger(formState.fromBlock);
      const toBlock = isToTag ? toBlockValue : parseStrictInteger(formState.toBlock);

      if (!isFromTag && fromBlock === null) {
        toast.danger(t('contractEvents.ranges.toast.invalidBlock'));
        return;
      }
      if (!isToTag && toBlock === null) {
        toast.danger(t('contractEvents.ranges.toast.invalidBlock'));
        return;
      }
      if (!isFromTag && !isToTag && (fromBlock as number) >= (toBlock as number)) {
        toast.danger(t('contractEvents.ranges.toast.fromBeforeTo'));
        return;
      }
      if (!isFromTag && hasKnownCreationBlock && (fromBlock as number) < creationBlockNumber) {
        toast.danger(
          t('contractEvents.ranges.toast.beforeCreation', { block: creationBlockNumber }),
        );
        return;
      }
      if (!isFromTag && !isToTag && !confirmOverlap) {
        const overlapping = findFirstOverlap(ranges, fromBlock as number, toBlock as number);
        if (overlapping) {
          setOverlapGate({ source: 'manual', range: overlapping });
          return;
        }
      }
      setActionLoading(-1);
      try {
        const data = await post<{
          overlaps?: RangeOverlap[];
          message?: string;
          error?: string;
          truncatedToBlock?: number;
        }>(`/api/chains/${chainId}/contracts/${contractAddress}/events/ranges`, {
          fromBlock: isFromTag ? fromBlockValue : fromBlock,
          toBlock: isToTag ? toBlockValue : toBlock,
          direction: formState.direction,
        });
        setFormState(defaultFormState);
        setShowAddForm(false);
        setTruncatedNotice(
          typeof data.truncatedToBlock === 'number' ? data.truncatedToBlock : null,
        );
        await refetchRanges();
        if (data.overlaps && data.overlaps.length > 0) {
          setOverlaps(data.overlaps);
        }
        onRefresh?.();
      } catch (error) {
        console.error('Failed to add range:', error);
        toast.danger(describeApiError(error, t('contractEvents.ranges.toast.failedAdd')));
      } finally {
        setActionLoading(null);
        setOverlapGate(null);
      }
    },
    [
      chainId,
      contractAddress,
      formState,
      ranges,
      creationBlockNumber,
      hasKnownCreationBlock,
      refetchRanges,
      onRefresh,
    ],
  );
  const runQuickCreate = useCallback(
    async (mode: QuickMode, blockCount: number | undefined, loadingSentinel: number) => {
      if (mode === 'all' && !fullHistoryConfirmed) {
        if (fullHistoryGate !== null) {
          return false;
        }
        const fromAll = creationBlockNumber > 0 ? creationBlockNumber : 0;
        if (headBlock > 0 && headBlock - fromAll > 1_000_000) {
          setFullHistoryGate({ spanBlocks: headBlock - fromAll });
          return false;
        }
      }
      setActionLoading(loadingSentinel);
      try {
        const data = await post<QuickCreateResponse>(quickUrl, {
          mode,
          blockCount,
          abi,
          ...(mode === 'all' && fullHistoryConfirmed ? { confirmFullHistory: true } : {}),
        });
        await refetchRanges();
        quickCreateToast(data);
        setFullHistoryGate(null);
        setFullHistoryConfirmed(false);
        onRefresh?.();
        return true;
      } catch (error) {
        if (
          mode === 'all' &&
          error instanceof ApiError &&
          (error.details as { reason?: string } | undefined)?.reason === 'full-history-unconfirmed'
        ) {
          const details = error.details as { spanBlocks?: number } | undefined;
          setFullHistoryGate({ spanBlocks: details?.spanBlocks ?? 0 });
          return false;
        }
        console.error('Failed to create range:', error);
        toast.danger(describeApiError(error, t('contractEvents.ranges.toast.failedCreate')));
        return false;
      } finally {
        setActionLoading(null);
      }
    },
    [
      abi,
      quickUrl,
      refetchRanges,
      onRefresh,
      creationBlockNumber,
      headBlock,
      fullHistoryGate,
      fullHistoryConfirmed,
    ],
  );
  const handleQuickCreate = useCallback(
    async (confirmOverlap = false) => {
      const { mode, blockCount } = quickFormState;
      const needsBlockCount = ['recent', 'first', 'continue'].includes(mode);
      const blockCountNum = needsBlockCount ? parseStrictInteger(blockCount) : 0;

      if (needsBlockCount && (blockCountNum === null || blockCountNum <= 0)) {
        toast.danger(t('contractEvents.ranges.toast.invalidBlockCount'));
        return;
      }
      const effectiveBlockCount = needsBlockCount ? (blockCountNum as number) : undefined;

      if (!confirmOverlap) {
        const bounds = quickModeBounds(
          mode,
          effectiveBlockCount,
          creationBlockNumber,
          headBlock,
        );
        const overlapping = bounds ? findFirstOverlap(ranges, bounds.from, bounds.to) : null;
        if (overlapping) {
          setOverlapGate({ source: 'quick', range: overlapping });
          return;
        }
      }

      const created = await runQuickCreate(mode, effectiveBlockCount, -2);
      setOverlapGate(null);
      if (created) {
        setQuickFormState(defaultQuickFormState);
      }
    },
    [quickFormState, ranges, creationBlockNumber, headBlock, runQuickCreate],
  );
  const handleCatchupToHead = useCallback(async () => {
    await runQuickCreate('catchup', undefined, CATCHUP_ACTION_LOADING);
  }, [runQuickCreate]);
  const handleStartIndexing = useCallback(
    async (rangeId: number) => {
      setActionLoading(rangeId);
      try {
        await post(
          `/api/chains/${chainId}/contracts/${contractAddress}/events/ranges/${rangeId}/start`,
          { abi },
        );
        toast.success(t('contractEvents.ranges.toast.indexingStarted'));
        await refetchRanges();
      } catch (error) {
        console.error('Failed to start indexing:', error);
        toast.danger(describeApiError(error, t('contractEvents.ranges.toast.failedStart')));
      } finally {
        setActionLoading(null);
      }
    },
    [chainId, contractAddress, abi, refetchRanges],
  );
  const handlePauseIndexing = useCallback(
    async (rangeId: number) => {
      setPausingRangeIds(prev => new Set(prev).add(rangeId));
      setActionLoading(rangeId);
      try {
        await post(
          `/api/chains/${chainId}/contracts/${contractAddress}/events/ranges/${rangeId}/pause`,
          {},
        );
        await refetchRanges();
      } catch (error) {
        setPausingRangeIds(prev => {
          if (!prev.has(rangeId)) return prev;
          const next = new Set(prev);
          next.delete(rangeId);
          return next;
        });
        console.error('Failed to pause indexing:', error);
        toast.danger(describeApiError(error, t('contractEvents.ranges.toast.failedPause')));
      } finally {
        setActionLoading(null);
      }
    },
    [chainId, contractAddress, refetchRanges],
  );
  const handleResumeIndexing = useCallback(
    async (rangeId: number) => {
      setActionLoading(rangeId);
      try {
        await post(
          `/api/chains/${chainId}/contracts/${contractAddress}/events/ranges/${rangeId}/resume`,
          { abi },
        );
        toast.success(t('contractEvents.ranges.toast.indexingResumed'));
        await refetchRanges();
      } catch (error) {
        console.error('Failed to resume indexing:', error);
        toast.danger(describeApiError(error, t('contractEvents.ranges.toast.failedResume')));
      } finally {
        setActionLoading(null);
      }
    },
    [chainId, contractAddress, abi, refetchRanges],
  );
  const handleDeleteRange = useCallback(
    async (rangeId: number) => {
      // eslint-disable-next-line no-alert
      if (!window.confirm(t('contractEvents.ranges.toast.confirmDelete'))) return;
      setActionLoading(rangeId);
      try {
        await del(`/api/chains/${chainId}/contracts/${contractAddress}/events/ranges/${rangeId}`);
        await refetchRanges();
        onRefresh?.();
      } catch (error) {
        console.error('Failed to delete range:', error);
        toast.danger(describeApiError(error, t('contractEvents.ranges.toast.failedDelete')));
      } finally {
        setActionLoading(null);
      }
    },
    [chainId, contractAddress, refetchRanges, onRefresh],
  );
  const resetOverlapGate = useCallback((source: OverlapGate['source']) => {
    setOverlapGate(prev => (prev?.source === source ? null : prev));
  }, []);
  const resetFullHistoryGate = useCallback(() => {
    setFullHistoryGate(null);
    setFullHistoryConfirmed(false);
  }, []);
  const manualSubmitLabel = (): string => {
    if (actionLoading === -1) return t('contractEvents.ranges.action.adding');
    if (overlapGate?.source === 'manual') return t('contractEvents.ranges.action.createAnyway');
    return t('contractEvents.ranges.action.addRange');
  };
  const quickSubmitLabel = (): string => {
    if (actionLoading === -2) return t('contractEvents.ranges.action.creating');
    if (overlapGate?.source === 'quick') return t('contractEvents.ranges.action.createAnyway');
    return t('contractEvents.ranges.action.create');
  };
  const coveredBlocksOf = (range: IndexingRange): number => {
    if (range.currentBlock === null || range.currentBlock === undefined) return 0;
    const from = Number(range.fromBlock);
    const to = Number(range.toBlock);
    const spanBlocks = to - from + 1;
    if (spanBlocks <= 0) return 0;
    const current = Math.min(Math.max(Number(range.currentBlock), from), to);
    const covered =
      range.direction === 'backward' ? to - current + 1 : current - from + 1;
    return Math.min(spanBlocks, covered);
  };
  const calculateProgress = (range: IndexingRange): number => {
    const totalBlocks = Number(range.toBlock) - Number(range.fromBlock) + 1;
    if (totalBlocks <= 0) return 0;
    return Math.round((coveredBlocksOf(range) / totalBlocks) * 100);
  };
  const getStatusLabel = (status: RangeStatus): string => {
    const labels: Record<RangeStatus, string> = {
      pending: t('contractEvents.ranges.status.pending'),
      indexing: t('contractEvents.ranges.status.indexing'),
      paused: t('contractEvents.ranges.status.paused'),
      completed: t('contractEvents.ranges.status.completed'),
      error: t('contractEvents.ranges.status.error'),
    };
    return labels[status] || status;
  };
  const renderRangeActions = (range: IndexingRange) => {
    const isLoading = actionLoading === range.rangeId;
    const isPausing = pausingRangeIds.has(range.rangeId);
    const canStart = range.status === 'pending';
    const canPause = range.status === 'indexing';
    const canResume = range.status === 'paused' || range.status === 'error';
    const canDelete = range.status !== 'indexing';
    const resumeLabel =
      range.status === 'error'
        ? t('contractEvents.ranges.action.resumeFromCheckpoint')
        : t('contractEvents.ranges.action.resume');
    return (
      <div style={{ display: 'flex', gap: '8px' }}>
        {canStart && (
          <button
            className={`${actionButtonStyles} primary`}
            onClick={() => handleStartIndexing(range.rangeId)}
            disabled={isLoading}
          >
            {isLoading
              ? t('contractEvents.ranges.action.starting')
              : t('contractEvents.ranges.action.start')}
          </button>
        )}
        {canPause && (
          <button
            className={actionButtonStyles}
            onClick={() => handlePauseIndexing(range.rangeId)}
            disabled={isLoading || isPausing}
          >
            {isLoading || isPausing
              ? t('contractEvents.ranges.action.pausing')
              : t('contractEvents.ranges.action.pause')}
          </button>
        )}
        {canResume && (
          <button
            className={`${actionButtonStyles} primary`}
            onClick={() => handleResumeIndexing(range.rangeId)}
            disabled={isLoading}
          >
            {isLoading ? t('contractEvents.ranges.action.resuming') : resumeLabel}
          </button>
        )}
        {canDelete && (
          <button
            className={`${actionButtonStyles} danger`}
            onClick={() => handleDeleteRange(range.rangeId)}
            disabled={isLoading}
          >
            {t('contractEvents.ranges.action.delete')}
          </button>
        )}
      </div>
    );
  };
  if (loading) {
    return (
      <div className={containerStyles}>
        <div className={headerStyles}>
          <h3>{t('contractEvents.ranges.title')}</h3>
        </div>
        <LoadingState />
      </div>
    );
  }
  if (loadFailed) {
    return (
      <div className={containerStyles}>
        <div className={headerStyles}>
          <h3>{t('contractEvents.ranges.title')}</h3>
        </div>
        <ErrorState
          message={t('contractEvents.ranges.loadFailed', {
            error: rangesQuery.error?.message ?? t('contractEvents.ranges.unknownError'),
          })}
          onRetry={() => void refetchRanges()}
        />
      </div>
    );
  }
  return (
    <div className={containerStyles}>
      <div className={headerStyles}>
        <h3>{t('contractEvents.ranges.title')}</h3>
        <span className="creation-info">
          {hasKnownCreationBlock
            ? t('contractEvents.ranges.createdAt', {
                block: formatNumber(creationBlockNumber),
              })
            : t('contractEvents.ranges.creationBlockUnknown')}
        </span>
        <div style={{ display: 'flex', gap: '8px', marginLeft: 'auto' }}>
          {ranges.length > 0 && headBlock > maxRangeToBlock && (
            <button
              className={`${actionButtonStyles} primary`}
              onClick={handleCatchupToHead}
              disabled={actionLoading !== null}
              title={t('contractEvents.ranges.catchupTitle', {
                from: formatNumber(maxRangeToBlock),
                head: formatNumber(headBlock),
              })}
            >
              {actionLoading === CATCHUP_ACTION_LOADING
                ? t('contractEvents.ranges.catchingUp')
                : t('contractEvents.ranges.catchup')}
            </button>
          )}
          <button
            className={actionButtonStyles}
            onClick={() => {
              setShowAddForm(!showAddForm);
              setOverlapGate(null);
            }}
          >
            {showAddForm
              ? t('contractEvents.ranges.cancel')
              : t('contractEvents.ranges.addRange')}
          </button>
        </div>
      </div>
      {maxCurrentBlock === null ? (
        ranges.length > 0 ? (
          <div className={stalenessBannerStyles}>
            <span className={stalenessDotStyles} />
            {t('contractEvents.ranges.nothingIndexed')}
          </div>
        ) : null
      ) : (
        stalenessGap !== null && (
          <div className={stalenessBannerStyles}>
            <span className={stalenessDotStyles} />
            {stalenessGap === 0
              ? t('contractEvents.ranges.upToDate')
              : t('contractEvents.ranges.behindHead', {
                  block: formatNumber(maxCurrentBlock),
                  gap: formatNumber(stalenessGap),
                })}
          </div>
        )
      )}
      {ranges.length > 0 && (
        <SegmentedProgressBar
          segments={ranges.map(r => ({
            rangeId: r.rangeId,
            fromBlock: Number(r.fromBlock),
            toBlock: Number(r.toBlock),
            currentBlock: r.currentBlock !== null ? Number(r.currentBlock) : null,
            status: r.status,
            progress: calculateProgress(r),
          }))}
        />
      )}
      {overlaps.length > 0 && (
        <div className={warningStyles}>
          {richMessage('contractEvents.ranges.overlapWarning', {
            warning: <strong>{t('contractEvents.ranges.warningLabel')}</strong>,
          })}
          <ul style={{ margin: '8px 0 0', paddingLeft: '16px' }}>
            {overlaps.map(o => (
              <li key={o.rangeId}>
                {t('contractEvents.ranges.overlapItem', {
                  id: o.rangeId,
                  start: formatNumber(o.overlapStart),
                  end: formatNumber(o.overlapEnd),
                })}
                <button
                  style={{
                    marginLeft: '8px',
                    padding: '2px 8px',
                    background: 'none',
                    border: 'none',
                    color: 'var(--haze-color-warning)',
                    cursor: 'pointer',
                  }}
                  onClick={() => setOverlaps([])}
                >
                  {t('contractEvents.ranges.dismiss')}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {truncatedNotice !== null && (
        <div className={warningStyles} role="alert">
          {t('contractEvents.ranges.truncatedNotice', {
            head: formatNumber(truncatedNotice),
          })}
        </div>
      )}
      {fullHistoryGate !== null && (
        <div className={warningStyles} role="alert">
          {t('contractEvents.ranges.fullHistoryGate', {
            millions: Math.round(fullHistoryGate.spanBlocks / 1_000_000),
            blocks: formatNumber(fullHistoryGate.spanBlocks),
          })}
          <label
            style={{
              display: 'flex',
              gap: '8px',
              alignItems: 'center',
              marginTop: '8px',
              cursor: 'pointer',
            }}
          >
            <input
              type="checkbox"
              checked={fullHistoryConfirmed}
              onChange={e => setFullHistoryConfirmed(e.target.checked)}
            />
            {t('contractEvents.ranges.fullHistoryConfirm')}
          </label>
        </div>
      )}
      {ranges.length === 0 ? (
        <div className={emptyStateStyles}>
          <p>{t('contractEvents.ranges.empty')}</p>
          <div style={{ display: 'flex', gap: '8px', justifyContent: 'center', marginTop: '12px' }}>
            <button
              className={`${actionButtonStyles} primary`}
              onClick={() => void runQuickCreate('all', undefined, -2)}
              disabled={actionLoading !== null}
            >
              {actionLoading === -2
                ? t('contractEvents.ranges.starting')
                : t('contractEvents.ranges.indexEverything')}
            </button>
            <button
              className={quickButtonStyles}
              onClick={() => void runQuickCreate('recent', 1000, -2)}
              disabled={actionLoading !== null}
              title={t('contractEvents.ranges.indexRecentTitle')}
            >
              {t('contractEvents.ranges.indexRecent')}
            </button>
          </div>
        </div>
      ) : (
        <div className={rangeListStyles}>
          {ranges.map(range => {
            const etaText = rangeEtaText(range);
            return (
              <div key={range.rangeId} className={rangeItemStyles}>
                <div className={rangeInfoStyles}>
                  <div className="range-blocks">
                    <span className={statusBadgeStyles} data-status={range.status}>
                      {getStatusLabel(range.status)}
                    </span>
                    <span className={directionBadgeStyles}>
                      {range.direction === 'forward' ? (
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
                          <path d="M5 12l12M19 12" />
                        </svg>
                      ) : (
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
                          <path d="M19 12l5 12" />
                        </svg>
                      )}
                      <span>
                        {range.direction === 'forward'
                          ? t('contractEvents.ranges.forward')
                          : t('contractEvents.ranges.backward')}
                      </span>
                    </span>
                    <span style={{ marginLeft: '8px' }}>
                      #{formatNumber(range.fromBlock)} - {formatNumber(range.toBlock)}
                    </span>
                  </div>
                  <div className="range-progress">
                    {CHECKPOINTED_RANGE_STATUSES.has(range.status) &&
                      range.currentBlock !== null &&
                      range.currentBlock !== undefined && (
                      <>
                        {t('contractEvents.ranges.progressPct', {
                          pct: calculateProgress(range),
                        })}
                        {range.direction === 'forward'
                          ? `(${formatNumber(range.currentBlock)} / ${formatNumber(range.toBlock)})`
                          : `(${formatNumber(range.fromBlock)} / ${formatNumber(range.currentBlock)})`}
                        {etaText !== null && ` — ${etaText}`}
                      </>
                    )}
                    {range.totalEventsIndexed > 0 && (
                      <span>
                        {t('contractEvents.ranges.eventsIndexed', {
                          count: formatNumber(range.totalEventsIndexed),
                        })}
                      </span>
                    )}
                    {range.errorMessage && (
                      <span style={{ color: 'var(--haze-color-danger)' }}>
                        {range.errorMessage}
                      </span>
                    )}
                  </div>
                </div>
                {renderRangeActions(range)}
              </div>
            );
          })}
        </div>
      )}
      {showAddForm && (
        <>
          <div className={quickActionsStyles}>
            <span
              style={{
                fontSize: '12px',
                color: 'var(--haze-color-info)',
                fontWeight: 500,
                marginRight: '8px',
              }}
            >
              {t('contractEvents.ranges.quickCreate')}
            </span>
            <button
              className={quickButtonStyles}
              onClick={() => {
                setQuickFormState({ mode: 'all', blockCount: '' });
                resetOverlapGate('quick');
                resetFullHistoryGate();
              }}
              disabled={actionLoading !== null}
            >
              {t('contractEvents.ranges.indexAll')}
            </button>
            <button
              className={quickButtonStyles}
              onClick={() => {
                setQuickFormState({ mode: 'recent', blockCount: '1000' });
                resetOverlapGate('quick');
                resetFullHistoryGate();
              }}
              disabled={actionLoading !== null}
            >
              {t('contractEvents.ranges.recentBlocks')}
            </button>
            <button
              className={quickButtonStyles}
              onClick={() => {
                setQuickFormState({ mode: 'first', blockCount: '1000' });
                resetOverlapGate('quick');
                resetFullHistoryGate();
              }}
              disabled={actionLoading !== null || !hasKnownCreationBlock}
              title={
                hasKnownCreationBlock
                  ? undefined
                  : t('contractEvents.ranges.creationBlockUnknownTitle')
              }
            >
              {t('contractEvents.ranges.firstBlocks')}
            </button>
            <button
              className={quickButtonStyles}
              onClick={() => {
                setQuickFormState({ mode: 'continue', blockCount: '1000' });
                resetOverlapGate('quick');
                resetFullHistoryGate();
              }}
              disabled={actionLoading !== null || ranges.length === 0}
              title={
                ranges.length === 0 ? t('contractEvents.ranges.noPreviousRange') : undefined
              }
            >
              {t('contractEvents.ranges.continue')}
            </button>
            {quickFormState.mode !== 'all' && (
              <div className={inputGroupStyles} style={{ marginLeft: '8px' }}>
                <input
                  type="number"
                  placeholder={t('contractEvents.ranges.countPlaceholder')}
                  value={quickFormState.blockCount}
                  onChange={e => {
                    setQuickFormState({ ...quickFormState, blockCount: e.target.value });
                    resetOverlapGate('quick');
                  }}
                  style={{ width: '80px' }}
                  min={1}
                />
              </div>
            )}
            <button
              className={`${actionButtonStyles} primary`}
              onClick={() => void handleQuickCreate(overlapGate?.source === 'quick')}
              disabled={
                actionLoading !== null ||
                (quickFormState.mode !== 'all' && !quickFormState.blockCount)
              }
              style={{ marginLeft: 'auto' }}
            >
              {quickSubmitLabel()}
            </button>
          </div>
          {overlapGate?.source === 'quick' && (
            <div className={warningStyles} role="alert">
              {overlapWarningText(overlapGate.range)}
            </div>
          )}
          <div className={addFormStyles}>
            <div className={inputGroupStyles}>
              <label>{t('contractEvents.ranges.fromBlock')}</label>
              <input
                type="text"
                placeholder={
                  hasKnownCreationBlock
                    ? creationBlockNumber.toString()
                    : t('contractEvents.ranges.fromBlockPlaceholder')
                }
                value={formState.fromBlock}
                onChange={e => {
                  setFormState({ ...formState, fromBlock: e.target.value });
                  resetOverlapGate('manual');
                }}
              />
            </div>
            <div className={inputGroupStyles}>
              <label>{t('contractEvents.ranges.toBlock')}</label>
              <input
                type="text"
                placeholder={
                  headBlock > 0
                    ? headBlock.toString()
                    : t('contractEvents.ranges.toBlockPlaceholder')
                }
                value={formState.toBlock}
                onChange={e => {
                  setFormState({ ...formState, toBlock: e.target.value });
                  resetOverlapGate('manual');
                }}
              />
            </div>
            <div className={inputGroupStyles}>
              <label>{t('contractEvents.ranges.direction')}</label>
              <select
                value={formState.direction}
                onChange={e => {
                  setFormState({ ...formState, direction: e.target.value as RangeDirection });
                  resetOverlapGate('manual');
                }}
              >
                <option value="forward">{t('contractEvents.ranges.directionForward')}</option>
                <option value="backward">{t('contractEvents.ranges.directionBackward')}</option>
              </select>
            </div>
            <button
              className={`${actionButtonStyles} primary`}
              onClick={() => void handleAddRange(overlapGate?.source === 'manual')}
              disabled={actionLoading !== null || !formState.fromBlock || !formState.toBlock}
            >
              {manualSubmitLabel()}
            </button>
          </div>
          {overlapGate?.source === 'manual' && (
            <div className={warningStyles} role="alert">
              {overlapWarningText(overlapGate.range)}
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default IndexingRangeManager;
