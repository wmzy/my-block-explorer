import type { RangeDirection, RangeStatus } from './types';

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
