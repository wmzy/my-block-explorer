import { formatNumber } from '@/util/format';
import { t } from '@/i18n';

import type { IndexingRange, QuickMode } from './types';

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

export const overlapWarningText = (range: IndexingRange): string =>
  t('contractEvents.ranges.overlapExisting', {
    id: range.rangeId,
    from: formatNumber(range.fromBlock),
    to: formatNumber(range.toBlock),
  });

export const quickModeBounds = (
  mode: QuickMode,
  blockCount: number | undefined,
  creationBlockNumber: number,
  headBlock: number,
): { from: number; to: number } | null => {
  if (mode === 'catchup' || mode === 'continue') return null;
  if (mode === 'all') {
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
