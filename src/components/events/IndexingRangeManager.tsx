import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { css } from '@linaria/core';
import { SegmentedProgressBar } from '../ui/SegmentedProgressBar';
import { LoadingState } from '../ui/LoadingState';
import { ErrorState } from '../ui/ErrorState';
import { toast } from 'haze-ui';
import { get, post, del } from '@/util/http';
import { ApiError } from '@/util/apiError';
import { formatNumber } from '@/util/format';
import { parseStrictInteger } from '@/util/validation';
import { useEventRanges, type EventRangeRow } from '@/services/eventsRanges';
import { useGenerationGuard } from '@/util/useGenerationGuard';

const containerStyles = css`
  background: var(--haze-color-bg);
  border: 1px solid var(--haze-color-border);
  border-radius: 8px;
  padding: 20px;
  margin-bottom: 20px;
`;

const headerStyles = css`
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 16px;

  /* Narrow screens: heading, creation note, and action buttons stack
     instead of squeezing into one ~340px row. */
  @media (max-width: 768px) {
    flex-wrap: wrap;
    gap: 8px;
  }

  h3 {
    margin: 0;
    font-size: 18px;
    font-weight: 600;
    color: var(--haze-color-text);
  }

  .creation-info {
    font-size: 13px;
    color: var(--haze-color-text-muted);
  }
`;

const rangeListStyles = css`
  display: flex;
  flex-direction: column;
  gap: 12px;
`;

const rangeItemStyles = css`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  background: var(--haze-color-bg-subtle);
  border: 1px solid var(--haze-color-border);
  border-radius: 6px;

  &:hover {
    background: var(--haze-color-bg-muted);
  }

  /* Narrow screens: range facts and their action buttons cannot share one
     ~340px row — facts stack above the buttons (which then get the full
     row width for their long labels). */
  @media (max-width: 768px) {
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
  }
`;

const rangeInfoStyles = css`
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 1;

  .range-blocks {
    display: flex;
    align-items: center;
    gap: 8px;
    font-family: 'SF Mono', Monaco, monospace;
    font-size: 13px;
  }

  .range-progress {
    font-size: 12px;
    color: var(--haze-color-text-muted);
  }
`;

const statusBadgeStyles = css`
  display: inline-block;
  padding: 2px 8px;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 500;
  text-transform: uppercase;

  &.pending {
    background: var(--haze-color-warning-subtle);
    color: var(--haze-color-warning);
  }

  &.indexing {
    background: var(--haze-color-info-subtle);
    color: var(--haze-color-info);
  }

  &.paused {
    background: var(--haze-color-bg-muted);
    color: var(--haze-color-text-secondary);
  }

  &.completed {
    background: var(--haze-color-success-subtle);
    color: var(--haze-color-success);
  }

  &.error {
    background: var(--haze-color-danger-subtle);
    color: var(--haze-color-danger);
  }
`;

const directionBadgeStyles = css`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 6px;
  background: var(--haze-color-bg-muted);
  border-radius: 4px;
  font-size: 11px;
  color: var(--haze-color-text);

  svg {
    width: 12px;
    height: 12px;
  }
`;

const stalenessBannerStyles = css`
  display: flex;
  align-items: center;
  gap: var(--haze-space-2, 8px);
  margin-bottom: 12px;
  padding: var(--haze-space-2, 8px) var(--haze-space-3, 12px);
  font-size: var(--haze-text-sm, 13px);
  color: var(--haze-color-text-secondary);
  background: var(--haze-color-bg-subtle);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-md, 6px);
`;

const stalenessDotStyles = css`
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
  background: var(--haze-color-warning);
`;

const actionButtonStyles = css`
  padding: 6px 12px;
  border: 1px solid var(--haze-color-border);
  border-radius: 4px;
  background: var(--haze-color-bg);
  color: var(--haze-color-text);
  font-size: 12px;
  cursor: pointer;
  transition: all 0.2s;

  &:hover:not(:disabled) {
    background: var(--haze-color-bg-muted);
    border-color: var(--haze-color-border-hover);
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  &.primary {
    background: var(--haze-color-primary);
    border-color: var(--haze-color-primary);
    color: var(--haze-color-text-inverse);

    &:hover:not(:disabled) {
      background: var(--haze-color-primary-hover);
    }
  }

  &.danger {
    background: var(--haze-color-danger);
    border-color: var(--haze-color-danger);
    color: var(--haze-color-text-inverse);

    &:hover:not(:disabled) {
      background: var(--haze-color-danger-hover);
    }
  }
`;

const addFormStyles = css`
  display: flex;
  gap: 12px;
  align-items: flex-end;
  padding: 16px;
  background: var(--haze-color-bg-subtle);
  border: 1px solid var(--haze-color-border);
  border-radius: 6px;
  margin-top: 16px;

  /* Narrow screens: from/to/direction fields wrap onto their own rows,
     each field taking the full row width (the 120px desktop slivers are
     unusable for 8-digit block numbers on a phone). */
  @media (max-width: 768px) {
    flex-wrap: wrap;

    input,
    select,
    button {
      width: 100%;
    }
  }
`;

const quickActionsStyles = css`
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  padding: 12px 16px;
  background: var(--haze-color-info-subtle);
  border: 1px solid var(--haze-color-border);
  border-radius: 6px;
  margin-top: 16px;
`;

const quickButtonStyles = css`
  padding: 6px 12px;
  border: 1px solid var(--haze-color-info);
  border-radius: 4px;
  background: var(--haze-color-bg);
  color: var(--haze-color-info);
  font-size: 12px;
  cursor: pointer;
  transition: all 0.2s;

  &:hover:not(:disabled) {
    background: var(--haze-color-info-subtle);
    border-color: var(--haze-color-info-hover);
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
`;

const inputGroupStyles = css`
  display: flex;
  flex-direction: column;
  gap: 4px;

  label {
    font-size: 12px;
    font-weight: 500;
    color: var(--haze-color-text);
  }

  input,
  select {
    padding: 8px 12px;
    border: 1px solid var(--haze-color-border);
    border-radius: 4px;
    font-size: 13px;
    width: 120px;

    &:focus {
      outline: none;
      border-color: var(--haze-color-primary);
      box-shadow: 0 0 0 2px var(--haze-color-focus-ring);
    }
  }
`;

const warningStyles = css`
  padding: 12px 16px;
  background: var(--haze-color-warning-subtle);
  border: 1px solid var(--haze-color-warning);
  border-radius: 6px;
  margin-top: 12px;
  font-size: 13px;
  color: var(--haze-color-warning);

  strong {
    font-weight: 600;
  }
`;

const emptyStateStyles = css`
  text-align: center;
  padding: 24px;
  color: var(--haze-color-text-muted);
  font-size: 14px;
`;

type RangeStatus = 'pending' | 'indexing' | 'paused' | 'completed' | 'error';
type RangeDirection = 'forward' | 'backward';

type IndexingRange = {
  chainId: number;
  address: `0x${string}`;
  rangeId: number;
  fromBlock: bigint;
  toBlock: bigint;
  direction: RangeDirection;
  currentBlock: bigint | null;
  status: RangeStatus;
  totalEventsIndexed: number;
  errorMessage: string | null;
  priority: number;
  // ISO strings on the wire (bigintJsonResponse serializes the persisted
  // model); Date objects still arrive from raw test fixtures. Unused for
  // rendering — kept for model completeness.
  createdAt: string | Date | null;
  updatedAt: string | Date | null;
};

// Wire row → the bigint range model every helper below (overlap precheck,
// ETA samplers, coverage folds) is typed against. BigInt() accepts the
// wire's decimal strings, plain numbers, and the bigint values raw test
// fixtures hand back alike.
const toModelIndexingRange = (row: EventRangeRow): IndexingRange => ({
  chainId: row.chainId,
  address: row.address as IndexingRange['address'],
  rangeId: row.rangeId,
  fromBlock: BigInt(row.fromBlock),
  toBlock: BigInt(row.toBlock),
  direction: row.direction,
  currentBlock: row.currentBlock === null ? null : BigInt(row.currentBlock),
  status: row.status,
  totalEventsIndexed: row.totalEventsIndexed,
  errorMessage: row.errorMessage,
  priority: row.priority,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
});

// Statuses that keep a walked-block checkpoint (currentBlock persists; both
// start and resume continue from it). Their walked blocks are indexed and
// queryable, so both the per-range progress line and the coverage metric in
// EventStatistics count them — same set, same semantics.
const CHECKPOINTED_RANGE_STATUSES: ReadonlySet<RangeStatus> = new Set([
  'indexing',
  'paused',
  'error',
]);

// Furthest block any range has actually indexed, for the staleness banner.
// A range counts only when it holds real walked data, mirroring the
// coverage intervals EventStatistics unions: a completed range covers its
// full span; a checkpointed range (indexing/paused/error) covers the side
// its direction has walked, up to currentBlock clipped into the bounds (a
// backward walk covers [current, to], so its furthest block is toBlock).
// Pending ranges have walked nothing (currentBlock null) and contribute
// nothing — folding them in as 0 is the old lie that rendered
// 'Indexed through block 0' for an all-pending list. Null = nothing
// indexed yet. The parameter is the structural minimum the fold reads, so
// tests can pass trimmed fixtures.
export const furthestIndexedBlock = (
  ranges: readonly {
    fromBlock: bigint;
    toBlock: bigint;
    direction: RangeDirection;
    currentBlock: bigint | null;
    status: RangeStatus;
  }[],
): number | null => {
  let furthest: number | null = null;
  for (const range of ranges) {
    const from = Number(range.fromBlock);
    const to = Number(range.toBlock);
    let coveredThrough: number | null = null;
    if (range.status === 'completed') {
      coveredThrough = to;
    } else if (CHECKPOINTED_RANGE_STATUSES.has(range.status) && range.currentBlock !== null) {
      const current = Math.min(Math.max(Number(range.currentBlock), from), to);
      coveredThrough = range.direction === 'backward' ? to : current;
    }
    if (coveredThrough !== null && (furthest === null || coveredThrough > furthest)) {
      furthest = coveredThrough;
    }
  }
  return furthest;
};

type Overlap = {
  rangeId: number;
  fromBlock: bigint;
  toBlock: bigint;
  overlapStart: bigint;
  overlapEnd: bigint;
};

type Props = {
  chainId: number;
  contractAddress: `0x${string}`;
  creationBlock?: number | null;
  abi?: unknown[];
  onRefresh?: () => void;
};

type AddRangeForm = {
  fromBlock: string;
  toBlock: string;
  direction: RangeDirection;
};

type QuickMode = 'all' | 'recent' | 'first' | 'continue' | 'catchup';

type QuickCreateForm = {
  mode: QuickMode;
  blockCount: string;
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

// Client-side overlap precheck -------------------------------------------
//
// Integer interval intersection against the already-loaded ranges: the
// classic `from <= existing.to && to >= existing.from` test. IndexingRange
// bounds are always concrete bigints (the persisted model has no null or
// open-ended bounds — block tags only exist pre-submit), so Number() is
// safe here. Returns the FIRST overlapping range in list order; listing
// one in the warning is enough.
const findFirstOverlap = (
  ranges: readonly IndexingRange[],
  from: number,
  to: number,
): IndexingRange | null => {
  for (const existing of ranges) {
    if (from <= Number(existing.toBlock) && to >= Number(existing.fromBlock)) {
      return existing;
    }
  }
  return null;
};

// Pre-submit warning copy shown while the overlap gate is armed (bounds
// formatted like every other block number in the view).
const overlapWarningText = (range: IndexingRange): string =>
  `Overlaps existing range #${range.rangeId} (${formatNumber(range.fromBlock)}–${formatNumber(range.toBlock)}) — events in the overlap will be indexed twice`;

// A would-be range that overlaps an already-loaded one, pending an explicit
// second click. `source` picks which form's submit button relabels to
// 'Create anyway' and which input changes reset the gate.
type OverlapGate = {
  source: 'manual' | 'quick';
  range: IndexingRange;
};

// Client-side mirror of the backend quick-mode bounds (EventIndexingService
// createRangeAll/Recent/First/Continue), used ONLY for the overlap
// precheck — the POST payloads stay exactly as before. Returns null when a
// mode is exempt from the gate or its bounds cannot be approximated
// client-side (those submits rely on the server-side post-hoc overlap
// warning):
// - 'catchup' and 'continue' are never gated: both start at the FURTHEST
//   existing toBlock INCLUSIVE (same semantics, see createRangeContinue/
//   createRangeCatchup), so the would-be range can only ever re-touch that
//   single boundary block — any overlap the gate could find is exactly one
//   block wide by construction (max(toBlock) bounds every existing range),
//   and warning 'events will be indexed twice' about it would be false
//   alarm on every legitimate continue/catch-up.
// - 'recent' IS gated: the backend window is [head - count, head], which
//   routinely overlaps catchup ranges or any range reaching near the head
//   — it is not overlap-free by design.
// 'first' with unknown creation 400s server-side; the First Blocks button
// is pre-disabled for that case and nothing needs gating client-side.
// - 'recent' with unknown head cannot be approximated client-side.
const quickModeBounds = (
  mode: QuickMode,
  blockCount: number | undefined,
  creationBlockNumber: number,
  headBlock: number,
): { from: number; to: number } | null => {
  if (mode === 'catchup' || mode === 'continue') return null;
  if (mode === 'all') {
    // Unknown creation indexes from genesis; an unknown head leaves the
    // upper bound open-ended ('latest' is at or beyond every existing
    // toBlock), so any existing range still intersects.
    return {
      from: creationBlockNumber,
      to: headBlock > 0 ? headBlock : Number.MAX_SAFE_INTEGER,
    };
  }
  if (mode === 'recent') {
    if (headBlock <= 0 || blockCount === undefined) return null;
    return {
      from: headBlock >= blockCount ? headBlock - blockCount : 0,
      to: headBlock,
    };
  }
  if (mode === 'first') {
    if (creationBlockNumber <= 0 || blockCount === undefined) return null;
    return { from: creationBlockNumber, to: creationBlockNumber + blockCount };
  }
  return null;
};

// actionLoading sentinels for the form-level actions: -1 manual add, -2
// quick create, -3 catch-up-to-head. Range rows use their rangeId.
const CATCHUP_ACTION_LOADING = -3;

// Mutating indexing actions answer a missing browser token with a raw 403
// body ('Invalid admin token.') that offers no path forward. This suffix
// points at where the token lives, mirroring the clear-cache notice in the
// Contract view.
export const ADMIN_TOKEN_GUIDANCE = 'Set it via ⚙️ RPC → Admin token (stored in this browser)';

// Toast copy for a failed mutating action: 403s carry the admin-token
// guidance, other API errors surface verbatim, non-API errors fall back to
// the action-specific message.
export const describeMutationError = (error: unknown, fallback: string): string => {
  if (error instanceof ApiError) {
    return error.status === 403 ? `${error.message} — ${ADMIN_TOKEN_GUIDANCE}` : error.message;
  }
  return fallback;
};

// Response of POST /ranges/quick: the created range's bounds plus whether
// the backend's auto-start actually kicked indexing off (and why not).
// truncatedToBlock is present when the backend clamped the toBlock to the
// chain head.
type QuickCreateResponse = {
  rangeId?: number;
  fromBlock?: number | string;
  toBlock?: number | string;
  truncatedToBlock?: number;
  started?: boolean;
  startError?: string;
};

// Success copy for the quick modes: they create AND auto-start, so the
// toast says "indexing started" only when the backend actually did. A
// clamped toBlock is appended so the created bounds are never a surprise.
const quickCreateToast = (data: QuickCreateResponse): void => {
  const blocks = `blocks ${
    data.fromBlock === undefined ? '?' : formatNumber(data.fromBlock)
  } - ${data.toBlock === undefined ? '?' : formatNumber(data.toBlock)}`;
  const truncated =
    data.truncatedToBlock !== undefined
      ? ` — toBlock exceeds chain head ${formatNumber(data.truncatedToBlock)} — truncated`
      : '';
  if (data.started) {
    toast.success(`Indexing started: ${blocks}${truncated}`);
    return;
  }
  toast.success(
    `Range created: ${blocks}${data.startError ? ` — not started: ${data.startError}` : ''}${truncated}`,
  );
};

// Indexing-rate ETA sampling ---------------------------------------------
//
// The 3s range poll doubles as a speedometer: each poll records one
// {t, block} observation per actively indexing range, and the slope across
// the sample window extrapolates the remaining walk time. Both steps are
// pure functions so the sampling rules (status-flip reset, walk-regression
// reset, plausibility ceilings) stay unit-testable without React.

export type EtaSample = { readonly t: number; readonly block: number };

export type EtaTracker = { readonly status: RangeStatus; readonly samples: readonly EtaSample[] };

export type EtaRangeShape = {
  fromBlock: bigint;
  toBlock: bigint;
  direction: RangeDirection;
  currentBlock: bigint | null;
};

// Rolling sample window: ~1 minute of history at the 3s poll — long enough
// to smooth batch-shaped bursts, short enough to react to rate changes.
const MAX_ETA_SAMPLES = 20;
// Under this observation span the slope is burst noise, not a rate.
const ETA_MIN_SPAN_MS = 6_000;
// Beyond this the honest answer is "too slow to promise a date", not a date.
const ETA_MAX_REMAINING_MS = 30 * 24 * 60 * 60 * 1_000;
// Sustained walk speeds above this are checkpoint jumps misread as rate
// (no RPC-backed indexer walks thousands of blocks per second).
const ETA_MAX_BLOCKS_PER_SEC = 5_000;

// Fold one polled observation into the tracker. Pure: returns the next
// tracker instead of mutating, so the rules are directly testable.
export const recordEtaSample = (
  tracker: EtaTracker | undefined,
  range: { status: RangeStatus; direction: RangeDirection; currentBlock: bigint | null },
  now: number,
): EtaTracker => {
  if (range.status !== 'indexing' || range.currentBlock === null) {
    // Paused/errored/completed: keep no samples but remember the status so
    // the resume is detected as a flip on the way back in.
    return { status: range.status, samples: [] };
  }
  const block = Number(range.currentBlock);
  if (tracker?.status !== 'indexing') {
    // First observation ever, or a flip back to indexing (e.g. resume after
    // pause): the earlier rate window is void, restart from this point.
    return { status: 'indexing', samples: [{ t: now, block }] };
  }
  const last = tracker.samples[tracker.samples.length - 1];
  if (
    last !== undefined &&
    (range.direction === 'forward' ? block < last.block : block > last.block)
  ) {
    // The walk moved against the range direction: the checkpoint was reset
    // (range re-created from scratch). The old samples would poison the
    // slope, so the window restarts here too.
    return { status: 'indexing', samples: [{ t: now, block }] };
  }
  if (last?.block === block) {
    // No news this tick: keep the window as is (duplicate observations
    // would stretch the span without adding walked blocks).
    return tracker;
  }
  const next = [...tracker.samples, { t: now, block }];
  return { status: 'indexing', samples: next.slice(-MAX_ETA_SAMPLES) };
};

// Extrapolate the remaining walk time from the sampled rate. Null means
// "no honest estimate" — every early exit is a reason not to promise a
// date: too few samples, too short a window, no forward progress, an
// implausible burst rate, a finished/overshot walk, or a wait beyond the
// 30-day ceiling.
export const estimateRangeEta = (
  samples: readonly EtaSample[],
  range: EtaRangeShape,
): { blocksPerSec: number; remainingMs: number } | null => {
  if (range.currentBlock === null || samples.length < 2) return null;
  const first = samples[0];
  const last = samples[samples.length - 1];
  const spanMs = last.t - first.t;
  if (spanMs < ETA_MIN_SPAN_MS) return null;
  const walked =
    range.direction === 'forward' ? last.block - first.block : first.block - last.block;
  if (walked <= 0) return null;
  const blocksPerSec = walked / (spanMs / 1_000);
  if (!Number.isFinite(blocksPerSec) || blocksPerSec > ETA_MAX_BLOCKS_PER_SEC) return null;
  const current = Number(range.currentBlock);
  const remainingBlocks =
    range.direction === 'forward'
      ? Number(range.toBlock) - current
      : current - Number(range.fromBlock);
  if (remainingBlocks <= 0) return null;
  const remainingMs = (remainingBlocks / blocksPerSec) * 1_000;
  if (!Number.isFinite(remainingMs) || remainingMs > ETA_MAX_REMAINING_MS) return null;
  return { blocksPerSec, remainingMs };
};

// Compact duration for the ETA suffix. Coarse buckets keep the promise
// honest ("~2h 15m", never "~2h 15m 4s"); the leading "~" is composed by
// the caller next to the explicit "(est.)" marker.
export const formatEtaDuration = (ms: number): string => {
  const totalSeconds = Math.round(ms / 1_000);
  if (totalSeconds < 90) return `${Math.max(totalSeconds, 1)}s`;
  const totalMinutes = Math.round(totalSeconds / 60);
  if (totalMinutes < 90) return `${totalMinutes}m`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours < 36) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  const days = Math.floor(hours / 24);
  const restHours = hours % 24;
  return restHours > 0 ? `${days}d ${restHours}h` : `${days}d`;
};

export const IndexingRangeManager: React.FC<Props> = ({
  chainId,
  contractAddress,
  creationBlock,
  abi,
  onRefresh,
}) => {
  const [showAddForm, setShowAddForm] = useState(false);
  const [formState, setFormState] = useState<AddRangeForm>(defaultFormState);
  const [quickFormState, setQuickFormState] = useState<QuickCreateForm>(defaultQuickFormState);
  const [overlaps, setOverlaps] = useState<Overlap[]>([]);
  const [actionLoading, setActionLoading] = useState<number | null>(null);
  const [headBlock, setHeadBlock] = useState(0);
  // Ranges whose pause was requested but whose polled status has not
  // flipped away from 'indexing' yet (the backend pauses between batches).
  const [pausingRangeIds, setPausingRangeIds] = useState<ReadonlySet<number>>(() => new Set());
  // Client-side overlap precheck: while set, the matching form's submit is
  // gated behind an explicit 'Create anyway' second click.
  const [overlapGate, setOverlapGate] = useState<OverlapGate | null>(null);
  // Full-history gate (quick mode 'all' only): armed when the would-be
  // span exceeds ~1M blocks — either computed locally from the known head,
  // or mirrored from the backend's 'full-history-unconfirmed' 400 when the
  // local head is unknown (cold start with no ranges never fetches
  // indexing-status). While armed and unchecked, 'all' submits are blocked.
  const [fullHistoryGate, setFullHistoryGate] = useState<{ spanBlocks: number } | null>(null);
  const [fullHistoryConfirmed, setFullHistoryConfirmed] = useState(false);
  // Head of the last manual add whose numeric toBlock the backend clamped.
  const [truncatedNotice, setTruncatedNotice] = useState<number | null>(null);

  // creationBlock may be null/undefined/0 when the backend could not
  // determine it — that must render as "unknown", never as block #0.
  const creationBlockNumber = creationBlock ?? 0;
  const hasKnownCreationBlock = creationBlockNumber > 0;
  const quickUrl = `/api/chains/${chainId}/contracts/${contractAddress}/events/ranges/quick`;

  // Ranges data: the shared query-cache service (services/eventsRanges.ts)
  // — one cache entry and ONE 3s poll loop shared with EventStatistics
  // (the service module owns the single-flight coordinator; this
  // component's own gate — poll while any range is indexing — is exactly
  // what the hook derives from its data, so no extra input is needed).
  // Race safety is native to the query layer: every run claims a monotonic
  // sequence and a settle older than an already-applied claim (contract
  // switch, superseded tick, mutation refetch) is discarded — the guard
  // this component used to hand-roll.
  const rangesQuery = useEventRanges(chainId, contractAddress);
  const { refetch: refetchRanges } = rangesQuery;
  const ranges = useMemo(
    () => (rangesQuery.data?.ranges ?? []).map(toModelIndexingRange),
    [rangesQuery.data],
  );
  const maxRangeToBlock = ranges.length > 0 ? Math.max(...ranges.map(r => Number(r.toBlock))) : 0;
  // Initial-load gate: true until a payload has landed for THESE args (a
  // cold mount renders "Loading..." and a landed payload renders).
  const loading = rangesQuery.data === undefined && rangesQuery.error === undefined;
  // A settled error with no payload is a FAILED read (invariant 9): it
  // renders an error state with retry — never the "nothing configured"
  // empty state, which is a verdict the failed read cannot support.
  const loadFailed = rangesQuery.error !== undefined && rangesQuery.data === undefined;

  // Fold the transient 'Pausing…' set against every fresh ranges payload
  // (mount fetch, shared 3s tick, and mutation refetches all land here):
  // drop an id once its range is no longer 'indexing' (paused, errored, or
  // the range is gone).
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

  // Chain head for the staleness banner and Catch up to head: refreshed
  // alongside every fresh ranges payload, the same cadence the old chained
  // fetch had. When the head is unknown (RPC unavailable) the banner
  // simply stays hidden — a failure keeps the last known head. The shared
  // generation guard kills a head fetch whose payload was superseded
  // (contract switch mid-flight), so a stale head cannot land on the new
  // contract.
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

  // ETA speedometer state: per-rangeId sample windows harvested from the
  // shared ranges poll (every fresh payload — mount, tick, refetch — lands
  // in `ranges`). A ref, not state — the samples are derived input for the
  // next render, and re-rendering on every observation would buy nothing.
  const etaTrackersRef = useRef<Map<number, EtaTracker>>(new Map());
  // One observation per range per poll commit. The ETA rendered by this
  // commit uses the window as of the PREVIOUS tick (the ref updates after
  // render); a one-tick lag on the rate is immaterial next to its 3s poll
  // granularity.
  useEffect(() => {
    const now = Date.now();
    for (const range of ranges) {
      etaTrackersRef.current.set(
        range.rangeId,
        recordEtaSample(etaTrackersRef.current.get(range.rangeId), range, now),
      );
    }
    // Trackers of deleted ranges must not leak into a later range that
    // happens to reuse the id.
    for (const id of [...etaTrackersRef.current.keys()]) {
      if (!ranges.some(range => range.rangeId === id)) etaTrackersRef.current.delete(id);
    }
  }, [ranges]);
  // ETA suffix for a range's progress line. Only actively indexing ranges
  // get one — a paused range keeps its Progress line but has no live rate,
  // and a stale pre-pause rate would be a lie.
  const rangeEtaText = (range: IndexingRange): string | null => {
    if (range.status !== 'indexing') return null;
    const eta = estimateRangeEta(etaTrackersRef.current.get(range.rangeId)?.samples ?? [], range);
    return eta === null ? null : `~${formatEtaDuration(eta.remainingMs)} remaining (est.)`;
  };
  // Data-staleness banner: how far the furthest indexed block trails the
  // chain head. The gap line is hidden when the head is unknown (RPC
  // unavailable); an all-pending list (ranges exist, nothing indexed yet)
  // renders its own honest banner below instead of a fabricated
  // 'Indexed through block 0'.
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

      // Strict decimal parse, matching the query-param discipline
      // (parseStrictInteger): parseInt accepted a valid prefix and
      // ignored the rest, so '4e4' became block 40000 and '200abc'
      // became block 200 — a range created at boundaries the user never
      // typed. Junk is rejected exactly like a bad block tag.
      const fromBlock = isFromTag ? fromBlockValue : parseStrictInteger(formState.fromBlock);
      const toBlock = isToTag ? toBlockValue : parseStrictInteger(formState.toBlock);

      if (!isFromTag && fromBlock === null) {
        toast.danger('Please enter valid block numbers or tags (latest, finalized, safe, earliest)');
        return;
      }
      if (!isToTag && toBlock === null) {
        toast.danger('Please enter valid block numbers or tags (latest, finalized, safe, earliest)');
        return;
      }
      if (!isFromTag && !isToTag && (fromBlock as number) >= (toBlock as number)) {
        toast.danger('From block must be less than to block');
        return;
      }
      if (!isFromTag && hasKnownCreationBlock && (fromBlock as number) < creationBlockNumber) {
        toast.danger(`From block cannot be before contract creation block (${creationBlockNumber})`);
        return;
      }
      // Client-side overlap precheck against the already-loaded list: the
      // first submit only reveals the warning and relabels the submit button
      // to 'Create anyway'; the second click (confirmOverlap) runs the POST.
      // Tagged bounds ('latest', …) cannot be resolved to a stable integer
      // client-side, so they skip the gate and rely on the server-side
      // post-hoc overlap warning.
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
          overlaps?: Overlap[];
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
        // Surface a clamped toBlock as an inline notice (cleared when the
        // next add resolves — with null when that one was not truncated).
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
        toast.danger(describeMutationError(error, 'Failed to add range'));
      } finally {
        setActionLoading(null);
        // The submit resolved — drop any armed confirmation so the form
        // returns to its one-click baseline.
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
  // Shared runner for every quick-create entry point (the quick form's
  // Create button, Catch up to head, and the empty-state one-clicks): POST
  // /ranges/quick — the backend creates the range AND auto-starts it in
  // the background, so the 3s polling shows live progress with no second
  // click. Returns whether the request succeeded so callers can reset
  // their form state selectively.
  const runQuickCreate = useCallback(
    async (mode: QuickMode, blockCount: number | undefined, loadingSentinel: number) => {
      // Full-history gate (mode 'all' only): indexing from genesis (or an
      // early creation block) to a distant head is an hours-to-days
      // commitment. Block the submit until the warning's checkbox is
      // ticked — armed either locally (known head, span > 1M blocks) or by
      // the backend's 'full-history-unconfirmed' 400 (unknown local head:
      // a cold start with no ranges never fetches indexing-status, so the
      // first POST doubles as the probe).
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
        // A successful create disarms the gate — the next 'all' submit
        // starts from a clean baseline.
        setFullHistoryGate(null);
        setFullHistoryConfirmed(false);
        onRefresh?.();
        return true;
      } catch (error) {
        // Backend-armed full-history gate: mirror the span facts from the
        // error's details channel and block without a toast — the inline
        // warning IS the message.
        if (
          mode === 'all' &&
          error instanceof ApiError &&
          (error.details as { reason?: string } | undefined)?.reason === 'full-history-unconfirmed'
        ) {
          const details = error.details as { spanBlocks?: number } | undefined;
          setFullHistoryGate({ spanBlocks: details?.spanBlocks ?? 0 });
          return false;
        }
        // 403 admin-token errors and contract 400s like 'No previous range
        // found. Cannot catch up.' surface verbatim via ApiError.
        console.error('Failed to create range:', error);
        toast.danger(describeMutationError(error, 'Failed to create range'));
        return false;
      } finally {
        setActionLoading(null);
      }
    },
    [
      // quickUrl already derives from chainId + contractAddress, so the
      // callback re-creates on either change through it.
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
      // Strict parse: '1e3' is not the block count 1000, and '10k' is not
      // 10 — parseInt's prefix acceptance turned junk into a real scan
      // span behind a green submit.
      const blockCountNum = needsBlockCount ? parseStrictInteger(blockCount) : 0;

      if (needsBlockCount && (blockCountNum === null || blockCountNum <= 0)) {
        toast.danger('Please enter a valid block count');
        return;
      }
      // Narrowed to a real span for every downstream use (the guard above
      // returned on every null path).
      const effectiveBlockCount = needsBlockCount ? (blockCountNum as number) : undefined;

      // Same client-side overlap precheck as the manual form, mirroring the
      // backend's quick-mode bounds (see quickModeBounds). Exempt or
      // non-computable modes return null and POST directly.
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
      // runQuickCreate never throws (it catches internally), so the gate
      // always clears once the submit resolves.
      setOverlapGate(null);
      if (created) {
        setQuickFormState(defaultQuickFormState);
      }
    },
    [quickFormState, ranges, creationBlockNumber, headBlock, runQuickCreate],
  );
  // One-click catch-up: the backend quick mode 'catchup' creates a range
  // from the furthest existing toBlock (inclusive) to the current head and
  // auto-starts it like every quick mode.
  const handleCatchupToHead = useCallback(async () => {
    await runQuickCreate('catchup', undefined, CATCHUP_ACTION_LOADING);
  }, [runQuickCreate]);
  const handleStartIndexing = useCallback(
    async (rangeId: number) => {
      setActionLoading(rangeId);
      try {
        // The backend acknowledges with 202 and indexes in the background;
        // the 3s polling below picks up progress.
        await post(
          `/api/chains/${chainId}/contracts/${contractAddress}/events/ranges/${rangeId}/start`,
          { abi },
        );
        toast.success('Indexing started');
        await refetchRanges();
      } catch (error) {
        console.error('Failed to start indexing:', error);
        toast.danger(describeMutationError(error, 'Failed to start indexing'));
      } finally {
        setActionLoading(null);
      }
    },
    [chainId, contractAddress, abi, refetchRanges],
  );
  const handlePauseIndexing = useCallback(
    async (rangeId: number) => {
      // The pause route returns immediately; the job finishes its current
      // batch first. Keep a transient 'Pausing…' state until the polled
      // range status actually flips away from 'indexing'.
      setPausingRangeIds(prev => new Set(prev).add(rangeId));
      setActionLoading(rangeId);
      try {
        await post(
          `/api/chains/${chainId}/contracts/${contractAddress}/events/ranges/${rangeId}/pause`,
          {},
        );
        await refetchRanges();
      } catch (error) {
        // Pause did not take effect — clear the transient state so the
        // button does not stay stuck on 'Pausing…'.
        setPausingRangeIds(prev => {
          if (!prev.has(rangeId)) return prev;
          const next = new Set(prev);
          next.delete(rangeId);
          return next;
        });
        console.error('Failed to pause indexing:', error);
        toast.danger(describeMutationError(error, 'Failed to pause indexing'));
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
        // The backend acknowledges with 202 and indexes in the background;
        // the 3s polling below picks up progress.
        await post(
          `/api/chains/${chainId}/contracts/${contractAddress}/events/ranges/${rangeId}/resume`,
          { abi },
        );
        toast.success('Indexing resumed');
        await refetchRanges();
      } catch (error) {
        console.error('Failed to resume indexing:', error);
        toast.danger(describeMutationError(error, 'Failed to resume indexing'));
      } finally {
        setActionLoading(null);
      }
    },
    [chainId, contractAddress, abi, refetchRanges],
  );
  const handleDeleteRange = useCallback(
    async (rangeId: number) => {
      // eslint-disable-next-line no-alert
      if (!window.confirm('Are you sure you want to delete this range?')) return;
      setActionLoading(rangeId);
      try {
        await del(`/api/chains/${chainId}/contracts/${contractAddress}/events/ranges/${rangeId}`);
        await refetchRanges();
        onRefresh?.();
      } catch (error) {
        console.error('Failed to delete range:', error);
        toast.danger(describeMutationError(error, 'Failed to delete range'));
      } finally {
        setActionLoading(null);
      }
    },
    [chainId, contractAddress, refetchRanges, onRefresh],
  );
  // Editing the gated form (or switching quick mode) invalidates the armed
  // confirmation: the next submit re-runs the precheck.
  const resetOverlapGate = useCallback((source: OverlapGate['source']) => {
    setOverlapGate(prev => (prev?.source === source ? null : prev));
  }, []);
  // Switching quick modes (or a successful create) drops the full-history
  // gate: the span facts belong to the 'all' submit that armed them.
  const resetFullHistoryGate = useCallback(() => {
    setFullHistoryGate(null);
    setFullHistoryConfirmed(false);
  }, []);
  // Submit-button labels: while the overlap gate is armed for a form, its
  // submit button relabels to 'Create anyway' (the second click runs the
  // original submit).
  const manualSubmitLabel = (): string => {
    if (actionLoading === -1) return 'Adding...';
    if (overlapGate?.source === 'manual') return 'Create anyway';
    return 'Add Range';
  };
  const quickSubmitLabel = (): string => {
    if (actionLoading === -2) return 'Creating...';
    if (overlapGate?.source === 'quick') return 'Create anyway';
    return 'Create';
  };
  // How many blocks of `range` are actually indexed, from the walked
  // checkpoint. InCLUSIVE, clipped into the range bounds and saturated at
  // the full span — the two corrections the old arithmetic lacked, and the
  // exact semantics computeIndexingCoverage (EventStatistics) already
  // uses for its coverage union:
  //
  //  - the walk checkpoints the LAST COVERED block, so a completed range
  //    reads +1 (a 0-block range is 1 covered block; the backend's
  //    `currentBlock - fromBlock` claimed 0);
  //  - the walk steps by BATCH_SIZE, so the final checkpoint can sit past
  //    the end bound (last full batch below 100, then a clamped one) —
  //    unbounded, that rendered e.g. 199% for a completed range.
  const coveredBlocksOf = (range: IndexingRange): number => {
    // Presence, not truthiness: `currentBlock` is `bigint | null`, and 0n
    // is a real walked position (a backward range that reached genesis),
    // not "progress unknown".
    if (range.currentBlock === null || range.currentBlock === undefined) return 0;
    const from = Number(range.fromBlock);
    const to = Number(range.toBlock);
    const spanBlocks = to - from + 1;
    if (spanBlocks <= 0) return 0;
    const current = Math.min(Math.max(Number(range.currentBlock), from), to);
    // A forward walk covers fromBlock..current; a backward one covers
    // current..toBlock.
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
      pending: 'Pending',
      indexing: 'Indexing',
      paused: 'Paused',
      completed: 'Completed',
      error: 'Error',
    };
    return labels[status] || status;
  };
  const renderRangeActions = (range: IndexingRange) => {
    const isLoading = actionLoading === range.rangeId;
    const isPausing = pausingRangeIds.has(range.rangeId);
    // One primary action per state. Error ranges keep their checkpoint —
    // both the start and resume endpoints continue from currentBlock — so
    // a single Resume (with an explicit continuation label) replaces the
    // old ambiguous Start + Resume pair. There is no restart-from-scratch
    // backend endpoint, so none is offered.
    const canStart = range.status === 'pending';
    const canPause = range.status === 'indexing';
    const canResume = range.status === 'paused' || range.status === 'error';
    const canDelete = range.status !== 'indexing';
    const resumeLabel = range.status === 'error' ? 'Resume (continues from checkpoint)' : 'Resume';
    return (
      <div style={{ display: 'flex', gap: '8px' }}>
        {canStart && (
          <button
            className={`${actionButtonStyles} primary`}
            onClick={() => handleStartIndexing(range.rangeId)}
            disabled={isLoading}
          >
            {isLoading ? 'Starting...' : 'Start'}
          </button>
        )}
        {canPause && (
          <button
            className={actionButtonStyles}
            onClick={() => handlePauseIndexing(range.rangeId)}
            disabled={isLoading || isPausing}
          >
            {isLoading || isPausing ? 'Pausing...' : 'Pause'}
          </button>
        )}
        {canResume && (
          <button
            className={`${actionButtonStyles} primary`}
            onClick={() => handleResumeIndexing(range.rangeId)}
            disabled={isLoading}
          >
            {isLoading ? 'Resuming...' : resumeLabel}
          </button>
        )}
        {canDelete && (
          <button
            className={`${actionButtonStyles} danger`}
            onClick={() => handleDeleteRange(range.rangeId)}
            disabled={isLoading}
          >
            Delete
          </button>
        )}
      </div>
    );
  };
  if (loading) {
    return (
      <div className={containerStyles}>
        <div className={headerStyles}>
          <h3>Event Indexing Ranges</h3>
        </div>
        {/* Shared panel loading primitive (the StoragePanel round-8
            precedent) — the bare-text hand-roll carried no rationale. */}
        <LoadingState />
      </div>
    );
  }
  if (loadFailed) {
    // Same frame as the loading state, so a failed read never shares the
    // panel with "Nothing indexed yet" or the add-range controls.
    return (
      <div className={containerStyles}>
        <div className={headerStyles}>
          <h3>Event Indexing Ranges</h3>
        </div>
        <ErrorState
          message={`Failed to load indexing ranges: ${
            rangesQuery.error?.message ?? 'unknown error'
          }`}
          onRetry={() => void refetchRanges()}
        />
      </div>
    );
  }
  return (
    <div className={containerStyles}>
      <div className={headerStyles}>
        <h3>Event Indexing Ranges</h3>
        <span className="creation-info">
          {hasKnownCreationBlock
            ? `Contract created at block #${formatNumber(creationBlockNumber)}`
            : 'Contract creation block: unknown'}
        </span>
        <div style={{ display: 'flex', gap: '8px', marginLeft: 'auto' }}>
          {ranges.length > 0 && headBlock > maxRangeToBlock && (
            <button
              className={`${actionButtonStyles} primary`}
              onClick={handleCatchupToHead}
              disabled={actionLoading !== null}
              title={`Catch up from block ${formatNumber(maxRangeToBlock)} to the head (${formatNumber(headBlock)})`}
            >
              {actionLoading === CATCHUP_ACTION_LOADING ? 'Catching up...' : 'Catch up to head'}
            </button>
          )}
          <button
            className={actionButtonStyles}
            onClick={() => {
              setShowAddForm(!showAddForm);
              // Closing (or reopening) the form drops any armed
              // confirmation — the reopened form starts from its baseline.
              setOverlapGate(null);
            }}
          >
            {showAddForm ? 'Cancel' : '+ Add Range'}
          </button>
        </div>
      </div>
      {maxCurrentBlock === null ? (
        ranges.length > 0 ? (
          <div className={stalenessBannerStyles}>
            <span className={stalenessDotStyles} />
            Nothing indexed yet — start a range
          </div>
        ) : null
      ) : (
        stalenessGap !== null && (
          <div className={stalenessBannerStyles}>
            <span className={stalenessDotStyles} />
            {stalenessGap === 0
              ? 'Up to date'
              : `Indexed through block ${formatNumber(maxCurrentBlock)} - ${formatNumber(stalenessGap)} blocks behind head`}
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
          <strong>Warning:</strong> Some existing ranges overlap with the range. Events in
          overlapping blocks will be re-indexed:
          <ul style={{ margin: '8px 0 0', paddingLeft: '16px' }}>
            {overlaps.map(o => (
              <li key={o.rangeId}>
                Range #{o.rangeId}: blocks {formatNumber(o.overlapStart)} -{' '}
                {formatNumber(o.overlapEnd)}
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
                  Dismiss
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {truncatedNotice !== null && (
        <div className={warningStyles} role="alert">
          toBlock exceeds chain head {formatNumber(truncatedNotice)} — truncated
        </div>
      )}
      {fullHistoryGate !== null && (
        // Shared by both 'all' entry points (the empty-state Index
        // everything button and the quick form's Index All mode): while
        // armed and unchecked, runQuickCreate blocks the submit.
        <div className={warningStyles} role="alert">
          Full history spans about {Math.round(fullHistoryGate.spanBlocks / 1_000_000)}M blocks (
          {formatNumber(fullHistoryGate.spanBlocks)}) — indexing may take hours to days.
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
            I understand — index full history
          </label>
        </div>
      )}
      {ranges.length === 0 ? (
        <div className={emptyStateStyles}>
          <p>No indexing ranges configured. Add a range to start indexing events.</p>
          {/* Cold-start one-clicks: the quick form below '+ Add Range' is
              the manual path; these run the backend's quick modes (which
              create AND auto-start) without opening it. */}
          <div style={{ display: 'flex', gap: '8px', justifyContent: 'center', marginTop: '12px' }}>
            <button
              className={`${actionButtonStyles} primary`}
              onClick={() => void runQuickCreate('all', undefined, -2)}
              disabled={actionLoading !== null}
            >
              {actionLoading === -2 ? 'Starting...' : 'Index everything'}
            </button>
            <button
              className={quickButtonStyles}
              onClick={() => void runQuickCreate('recent', 1000, -2)}
              disabled={actionLoading !== null}
              title="Create and start a range covering the most recent 1,000 blocks"
            >
              Index recent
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
                      <span>{range.direction === 'forward' ? 'Forward' : 'Backward'}</span>
                    </span>
                    <span style={{ marginLeft: '8px' }}>
                      #{formatNumber(range.fromBlock)} - {formatNumber(range.toBlock)}
                    </span>
                  </div>
                  <div className="range-progress">
                    {/* Walked progress shows for every checkpointed status —
                        indexing, paused, and errored ranges all keep their
                        currentBlock, those blocks are indexed and queryable,
                        and EventStatistics counts them as covered. The ETA
                        suffix is indexing-only (live rate) and only once the
                        sampled window supports one; nothing renders while
                        the estimate is still forming. */}
                    {CHECKPOINTED_RANGE_STATUSES.has(range.status) &&
                      range.currentBlock !== null &&
                      range.currentBlock !== undefined && (
                      <>
                        Progress: {calculateProgress(range)}%
                        {range.direction === 'forward'
                          ? `(${formatNumber(range.currentBlock)} / ${formatNumber(range.toBlock)})`
                          : `(${formatNumber(range.fromBlock)} / ${formatNumber(range.currentBlock)})`}
                        {etaText !== null && ` — ${etaText}`}
                      </>
                    )}
                    {range.totalEventsIndexed > 0 && (
                      <span>{formatNumber(range.totalEventsIndexed)} events indexed</span>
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
              Quick Create:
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
              Index All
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
              Recent Blocks
            </button>
            <button
              className={quickButtonStyles}
              onClick={() => {
                setQuickFormState({ mode: 'first', blockCount: '1000' });
                resetOverlapGate('quick');
                resetFullHistoryGate();
              }}
              disabled={actionLoading !== null || !hasKnownCreationBlock}
              title={hasKnownCreationBlock ? undefined : 'Contract creation block unknown'}
            >
              First Blocks
            </button>
            <button
              className={quickButtonStyles}
              onClick={() => {
                setQuickFormState({ mode: 'continue', blockCount: '1000' });
                resetOverlapGate('quick');
                resetFullHistoryGate();
              }}
              disabled={actionLoading !== null || ranges.length === 0}
              title={ranges.length === 0 ? 'No previous range yet' : undefined}
            >
              Continue
            </button>
            {quickFormState.mode !== 'all' && (
              <div className={inputGroupStyles} style={{ marginLeft: '8px' }}>
                <input
                  type="number"
                  placeholder="Count"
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
              <label>From Block</label>
              <input
                type="text"
                placeholder={
                  hasKnownCreationBlock
                    ? creationBlockNumber.toString()
                    : 'start block (or earliest)'
                }
                value={formState.fromBlock}
                onChange={e => {
                  setFormState({ ...formState, fromBlock: e.target.value });
                  resetOverlapGate('manual');
                }}
              />
            </div>
            <div className={inputGroupStyles}>
              <label>To Block</label>
              <input
                type="text"
                placeholder={headBlock > 0 ? headBlock.toString() : 'latest, finalized, safe'}
                value={formState.toBlock}
                onChange={e => {
                  setFormState({ ...formState, toBlock: e.target.value });
                  resetOverlapGate('manual');
                }}
              />
            </div>
            <div className={inputGroupStyles}>
              <label>Direction</label>
              <select
                value={formState.direction}
                onChange={e => {
                  setFormState({ ...formState, direction: e.target.value as RangeDirection });
                  resetOverlapGate('manual');
                }}
              >
                <option value="forward">Forward (old to new)</option>
                <option value="backward">Backward (new to old)</option>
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
