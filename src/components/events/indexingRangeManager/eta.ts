import type { RangeDirection, RangeStatus } from '@/types/indexingRange';
import { t } from '@/i18n';

export type EtaSample = { readonly t: number; readonly block: number };

export type EtaTracker = { readonly status: RangeStatus; readonly samples: readonly EtaSample[] };

type EtaRangeShape = {
  fromBlock: bigint;
  toBlock: bigint;
  direction: RangeDirection;
  currentBlock: bigint | null;
};

const MAX_ETA_SAMPLES = 20;
const ETA_MIN_SPAN_MS = 6_000;
const ETA_MAX_REMAINING_MS = 30 * 24 * 60 * 60 * 1_000;
const ETA_MAX_BLOCKS_PER_SEC = 5_000;

export const recordEtaSample = (
  tracker: EtaTracker | undefined,
  range: { status: RangeStatus; direction: RangeDirection; currentBlock: bigint | null },
  now: number,
): EtaTracker => {
  if (range.status !== 'indexing' || range.currentBlock === null) {
    return { status: range.status, samples: [] };
  }
  const block = Number(range.currentBlock);
  if (tracker?.status !== 'indexing') {
    return { status: 'indexing', samples: [{ t: now, block }] };
  }
  const last = tracker.samples[tracker.samples.length - 1];
  if (
    last !== undefined &&
    (range.direction === 'forward' ? block < last.block : block > last.block)
  ) {
    return { status: 'indexing', samples: [{ t: now, block }] };
  }
  if (last?.block === block) {
    return tracker;
  }
  const next = [...tracker.samples, { t: now, block }];
  return { status: 'indexing', samples: next.slice(-MAX_ETA_SAMPLES) };
};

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

export const formatEtaDuration = (ms: number): string => {
  const totalSeconds = Math.round(ms / 1_000);
  if (totalSeconds < 90) {
    return t('time.duration.seconds', { seconds: Math.max(totalSeconds, 1) });
  }
  const totalMinutes = Math.round(totalSeconds / 60);
  if (totalMinutes < 90) return t('time.duration.minutesOnly', { minutes: totalMinutes });
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours < 36) {
    return minutes > 0
      ? t('time.duration.hoursMinutes', { hours, minutes })
      : t('time.duration.hoursOnly', { hours });
  }
  const days = Math.floor(hours / 24);
  const restHours = hours % 24;
  return restHours > 0
    ? t('time.duration.daysHours', { days, hours: restHours })
    : t('time.duration.daysOnly', { days });
};
