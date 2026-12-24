import { createRpcClient } from '@/util/realTimeData';
import { formatNumber } from '@/util/format';
import { isMethodUnsupportedMessage } from '@/util/errorHandler';
import { t } from '@/i18n';

import { bindQueryFn, createQueryCache } from '@/util/useQuery';
import { GWEI } from '@/util/units';

import { createPolledQueryHook, type PolledQueryResult } from './polledQuery';

export const GAS_HISTORY_BLOCK_COUNT = 120;

const GAS_HISTORY_INTERVAL = 60_000;

const TIER_SAMPLE_BLOCKS = 10;

const TIER_PERCENTILE_COUNT = 3;

export type GasTiers = {
  slow: number;
  standard: number;
  fast: number;
};

export type GasTierInclusionEstimates = {
  sampleBlocks: number;
  slow: number | undefined;
  standard: number | undefined;
  fast: number | undefined;
};

export type GasHistorySnapshot = {
  chainId: number;
  baseFeeGwei: number[];
  oldestBlock: number;
  newestBlock: number;
  currentBaseFeeGwei: number;
  averageBaseFeeGwei: number;
  tiers: GasTiers | null;
  tierInclusionBlocks: GasTierInclusionEstimates | null;
};

export type GasUnavailableReason =
  'unsupported-chain' | 'method-not-supported' | 'no-base-fee-data' | 'fetch-failed';

export type GasHistoryResult =
  | { status: 'ok'; chainId: number; snapshot: GasHistorySnapshot }
  | { status: 'unavailable'; chainId: number; reason: GasUnavailableReason };

type FeeHistoryLike = {
  oldestBlock: bigint;
  baseFeePerGas: readonly bigint[];
  gasUsedRatio?: readonly number[];
  reward?: readonly (readonly bigint[])[];
};

export function weiToGwei(wei: bigint): number {
  return Number(wei) / GWEI;
}

export function hexWeiToGwei(hex: `0x${string}`): number {
  return weiToGwei(BigInt(hex));
}

export function formatGwei(value: number): string {
  if (!Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  const digits = abs >= 100 ? 1 : abs >= 1 ? 2 : 4;
  const fixed = value.toFixed(digits);
  return fixed.includes('.') ? fixed.replace(/0+$/, '').replace(/\.$/, '') : fixed;
}

export function gasWindowLabel(oldestBlock: number, newestBlock: number): string {
  const count = newestBlock - oldestBlock + 1;
  if (count <= 0) return t('home.gas.windowNoBlocks');
  const key = count === 1 ? 'home.gas.window.one' : 'home.gas.window.other';
  return t(key, {
    count: formatNumber(count),
    oldest: formatNumber(oldestBlock),
    newest: formatNumber(newestBlock),
  });
}

function usableRewardSample(
  rewards: readonly (readonly bigint[])[] | undefined,
  sampleBlocks: number,
): readonly (readonly bigint[])[] | null {
  if (!rewards || rewards.length === 0) return null;
  const start = Math.max(0, rewards.length - sampleBlocks);
  const sample = rewards
    .slice(start)
    .filter(entry => !!entry && entry.length >= TIER_PERCENTILE_COUNT);
  return sample.length > 0 ? sample : null;
}

// Column-wise sum of the sample's percentile triples (one sum per tier).
function tierSums(sample: readonly (readonly bigint[])[]): [bigint, bigint, bigint] {
  const sums: [bigint, bigint, bigint] = [0n, 0n, 0n];
  for (const entry of sample) {
    for (let i = 0; i < TIER_PERCENTILE_COUNT; i += 1) {
      sums[i] += entry[i];
    }
  }
  return sums;
}

export function extractTiers(
  rewards: readonly (readonly bigint[])[] | undefined,
  sampleBlocks = TIER_SAMPLE_BLOCKS,
): GasTiers | null {
  const sample = usableRewardSample(rewards, sampleBlocks);
  if (!sample) return null;
  const sums = tierSums(sample);
  const blocks = sample.length;
  const average = (total: bigint) => weiToGwei(total) / blocks;
  return { slow: average(sums[0]), standard: average(sums[1]), fast: average(sums[2]) };
}

export function estimateInclusionBlocks(
  paidTips: readonly bigint[],
  tipWei: bigint,
): number | undefined {
  if (paidTips.length === 0) return undefined;
  let included = 0;
  for (const paid of paidTips) {
    if (paid <= tipWei) included += 1;
  }
  if (included === 0) return undefined;
  const sampleSize = paidTips.length;
  if (included === sampleSize) return 1;
  return Math.floor((sampleSize + included - 1) / included);
}

export function estimateTierInclusion(
  rewards: readonly (readonly bigint[])[] | undefined,
  sampleBlocks = TIER_SAMPLE_BLOCKS,
): GasTierInclusionEstimates | null {
  const sample = usableRewardSample(rewards, sampleBlocks);
  if (!sample) return null;
  const sums = tierSums(sample);
  const blocks = BigInt(sample.length);
  const paidTips = sample.map(entry => entry[1]);
  return {
    sampleBlocks: sample.length,
    slow: estimateInclusionBlocks(paidTips, sums[0] / blocks),
    standard: estimateInclusionBlocks(paidTips, sums[1] / blocks),
    fast: estimateInclusionBlocks(paidTips, sums[2] / blocks),
  };
}

export function buildSparklinePath(
  series: readonly number[],
  width = 240,
  height = 48,
  pad = 4,
): string {
  if (series.length === 0) return '';
  let min = series[0];
  let max = series[0];
  for (const value of series) {
    if (value < min) min = value;
    if (value > max) max = value;
  }
  const span = max - min;
  const usable = height - 2 * pad;
  const yFor = (value: number): number => {
    const normalized = span > 0 ? (value - min) / span : 0.5;
    const y = pad + (1 - normalized) * usable;
    return Math.min(height, Math.max(0, y));
  };
  const points = series.length === 1 ? [series[0], series[0]] : [...series];
  const xDenominator = Math.max(1, points.length - 1);
  return points
    .map((value, index) => {
      const x = ((index / xDenominator) * width).toFixed(2);
      const y = yFor(value).toFixed(2);
      return `${index === 0 ? 'M' : 'L'}${x},${y}`;
    })
    .join(' ');
}

export function buildGasHistory(
  chainId: number,
  feeHistory: FeeHistoryLike,
  requestedBlockCount = GAS_HISTORY_BLOCK_COUNT,
): GasHistoryResult {
  const raw = feeHistory.baseFeePerGas;
  const windowed = raw.length === requestedBlockCount + 1 ? raw.slice(0, -1) : raw;
  const series = windowed.map(weiToGwei);
  if (series.length === 0 || series.every(value => value <= 0)) {
    return { status: 'unavailable', chainId, reason: 'no-base-fee-data' };
  }
  const oldestBlock = Number(feeHistory.oldestBlock);
  const newestBlock = oldestBlock + series.length - 1;
  const sum = series.reduce((total, value) => total + value, 0);
  return {
    status: 'ok',
    chainId,
    snapshot: {
      chainId,
      baseFeeGwei: series,
      oldestBlock,
      newestBlock,
      currentBaseFeeGwei: series[series.length - 1] ?? 0,
      averageBaseFeeGwei: sum / series.length,
      tiers: extractTiers(feeHistory.reward),
      tierInclusionBlocks: estimateTierInclusion(feeHistory.reward),
    },
  };
}

export function classifyGasFailure(error: unknown): GasUnavailableReason {
  return isMethodUnsupportedMessage(error) ? 'method-not-supported' : 'fetch-failed';
}

export async function fetchGasHistory(chainId: number): Promise<GasHistoryResult> {
  if (!(chainId > 0)) {
    return { status: 'unavailable', chainId, reason: 'unsupported-chain' };
  }
  try {
    const client = await createRpcClient(chainId);
    const feeHistory = await client.getFeeHistory({
      blockCount: GAS_HISTORY_BLOCK_COUNT,
      rewardPercentiles: [25, 50, 75],
    });
    return buildGasHistory(chainId, feeHistory);
  } catch (error) {
    return { status: 'unavailable', chainId, reason: classifyGasFailure(error) };
  }
}

const gasHistoryCache = createQueryCache<GasHistoryResult, [number]>('gas-history');

const queryGasHistory = bindQueryFn(fetchGasHistory, gasHistoryCache);

const useGasHistoryQuery = createPolledQueryHook({
  queryFn: queryGasHistory,
  interval: GAS_HISTORY_INTERVAL,
});

export function useGasHistory(chainId: number): PolledQueryResult<GasHistoryResult> {
  return useGasHistoryQuery([chainId]);
}
