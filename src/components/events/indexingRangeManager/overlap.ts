import { formatNumber } from '@/util/format';

import type { IndexingRange, QuickMode } from './types';

// Client-side overlap precheck -------------------------------------------
//
// Integer interval intersection against the already-loaded ranges: the
// classic `from <= existing.to && to >= existing.from` test. IndexingRange
// bounds are always concrete bigints (the persisted model has no null or
// open-ended bounds — block tags only exist pre-submit), so Number() is
// safe here. Returns the FIRST overlapping range in list order; listing
// one in the warning is enough.
export const findFirstOverlap = (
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
export const overlapWarningText = (range: IndexingRange): string =>
  `Overlaps existing range #${range.rangeId} (${formatNumber(range.fromBlock)}–${formatNumber(range.toBlock)}) — events in the overlap will be indexed twice`;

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
export const quickModeBounds = (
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
