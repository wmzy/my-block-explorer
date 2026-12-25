import { createRpcClient } from '@/util/realTimeData';
import { formatNumber } from '@/util/format';
import { flattenErrorMessage, isMethodUnsupportedMessage, isMethodUnsupportedText } from '@/util/errorHandler';
import { MS_PER_DAY } from '@/util/time';
import { t } from '@/i18n';

import { bindQueryFn, createQueryCache } from '@/util/useQuery';
import { GWEI } from '@/util/units';

import { createPolledQueryHook, type PolledQueryResult } from './polledQuery';

export const CHART_DAY_COUNT = 30;

export const MAX_BOUNDARY_PROBES = 40;

const INITIAL_FEE_CHUNK_BLOCKS = 4096;
const MIN_FEE_CHUNK_BLOCKS = 64;

const FEE_DAY_CONCURRENCY = 3;

export const TX_SAMPLES_PER_DAY = 16;

export const TX_SAMPLE_BUDGET = 512;

const TX_SAMPLE_CONCURRENCY = 4;

const CHARTS_POLL_INTERVAL = 60_000;

export type BlockHeaderLike = {
  timestamp: number;
  gasUsed: bigint;
  baseFeePerGas: bigint | null;
};

export type DayBoundary = {
  dayStart: number;
  block: number;
  timestamp: number;
  gasUsed: bigint;
  baseFeePerGas: bigint | null;
};

export type BlocksPerDayPoint = { dayStart: number; blocks: number };

export type DailyGasPoint = {
  dayStart: number;
  startBlock: number;
  endBlockExclusive: number;
  coveredBlocks: number;
  firstCoveredBlock: number;
  lastCoveredBlock: number;
  avgBaseFeeGwei: number;
  avgPriorityFeeGwei: number | null;
  complete: boolean;
};

type FeeWindowSample = {
  oldestBlock: number;
  baseFeePerGas: readonly bigint[];
  reward?: readonly (readonly bigint[])[];
};

export type ChartsUnavailableReason =
  'unsupported-chain' | 'rpc-error' | 'method-not-supported' | 'insufficient-history';

export type GasChartUnavailableReason =
  'rpc-cap' | 'method-not-supported' | 'pre-eip-1559' | 'rpc-error';

export type TxChartUnavailableReason = 'method-not-supported' | 'rpc-error';

export type TxPerDayPoint = {
  dayStart: number;
  transactions: number;
  samples: number;
  blocksInDay: number;
};

export type ChartsSnapshot = {
  chainId: number;
  dayKey: string;
  computedAt: number;
  headBlock: number;
  gridDayStarts: number[];
  blocksPerDay: BlocksPerDayPoint[];
  boundaryHeaders: DayBoundary[];
  gasDaily: DailyGasPoint[];
  gasCoveredBlocks: number;
  gasExpectedBlocks: number;
  txPerDay: TxPerDayPoint[];
  txSamplesPerDay: number;
};

export type ChartsResult =
  | {
    status: 'ok';
    chainId: number;
    snapshot: ChartsSnapshot;
    gasUnavailableReason: GasChartUnavailableReason | null;
    txUnavailableReason: TxChartUnavailableReason | null;
  }
  | { status: 'unavailable'; chainId: number; reason: ChartsUnavailableReason };

export function utcDayStart(ms: number): number {
  return Math.floor(ms / MS_PER_DAY) * MS_PER_DAY;
}

export function utcDayKey(ms: number): string {
  return new Date(utcDayStart(ms)).toISOString().slice(0, 10);
}

export function chartCacheKey(chainId: number, dayKey: string): string {
  return `chart-stats:${chainId}:${dayKey}`;
}

export function boundaryDayStarts(nowMs: number, dayCount = CHART_DAY_COUNT): number[] {
  const today = utcDayStart(nowMs);
  return Array.from(
    { length: dayCount + 1 },
    (_, index) => today - (dayCount - index) * MS_PER_DAY,
  );
}

export async function findDayBoundary(
  probe: (block: number) => Promise<BlockHeaderLike | null>,
  dayStart: number,
  floor: number,
  ceiling: number,
  maxProbes = MAX_BOUNDARY_PROBES,
): Promise<DayBoundary | null> {
  const target = Math.floor(dayStart / 1000);
  if (!(ceiling > floor)) return null;
  let budget = maxProbes;
  const ask = async (block: number): Promise<BlockHeaderLike | null> => {
    if (budget <= 0) return null;
    budget -= 1;
    return probe(block);
  };
  const ceilingHeader = await ask(ceiling);
  if (ceilingHeader === null || ceilingHeader.timestamp < target) return null;
  let hi = ceiling;
  let hiHeader = ceilingHeader;
  let lo = Math.max(1, floor);
  const floorHeader = await ask(lo);
  if (floorHeader === null) return null;
  if (floorHeader.timestamp >= target) {
    return lo === 1 ? { dayStart, block: 1, ...floorHeader } : null;
  }
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    const header = await ask(mid);
    if (header === null) return null;
    if (header.timestamp >= target) {
      hi = mid;
      hiHeader = header;
    } else {
      lo = mid;
    }
  }
  return { dayStart, block: hi, ...hiHeader };
}

export function deriveBlocksPerDay(
  boundaries: ReadonlyMap<number, DayBoundary>,
  gridDayStarts: readonly number[],
): BlocksPerDayPoint[] {
  const points: BlocksPerDayPoint[] = [];
  for (const dayStart of gridDayStarts) {
    const start = boundaries.get(dayStart);
    const next = boundaries.get(dayStart + MS_PER_DAY);
    if (start === undefined || next === undefined) continue;
    const blocks = next.block - start.block;
    if (blocks <= 0) continue;
    points.push({ dayStart, blocks });
  }
  return points;
}

export function realFeeWindowLength(returnedLength: number, requestedCount: number): number {
  if (returnedLength === requestedCount + 1) return requestedCount;
  return Math.min(returnedLength, requestedCount);
}

export function aggregateDailyGas(
  dayStart: number,
  startBlock: number,
  endBlockExclusive: number,
  windows: readonly FeeWindowSample[],
): DailyGasPoint | null {
  const seen = new Set<number>();
  let baseFeeSumWei = 0n;
  let rewardSumWei = 0n;
  let covered = 0;
  let rewarded = 0;
  let firstBlock = startBlock;
  let lastBlock = startBlock;
  for (const window of windows) {
    const count = window.baseFeePerGas.length;
    for (let i = 0; i < count; i += 1) {
      const block = window.oldestBlock + i;
      if (block < startBlock || block >= endBlockExclusive || seen.has(block)) continue;
      seen.add(block);
      covered += 1;
      baseFeeSumWei += window.baseFeePerGas[i];
      if (block < firstBlock || covered === 1) firstBlock = block;
      if (block > lastBlock || covered === 1) lastBlock = block;
      const reward = window.reward?.[i];
      if (reward !== undefined && reward.length > 0) {
        rewarded += 1;
        rewardSumWei += reward[0];
      }
    }
  }
  if (covered === 0) return null;
  return {
    dayStart,
    startBlock,
    endBlockExclusive,
    coveredBlocks: covered,
    firstCoveredBlock: firstBlock,
    lastCoveredBlock: lastBlock,
    avgBaseFeeGwei: Number(baseFeeSumWei) / covered / GWEI,
    avgPriorityFeeGwei: rewarded > 0 ? Number(rewardSumWei) / rewarded / GWEI : null,
    complete: covered === endBlockExclusive - startBlock,
  };
}

export function gasCoverageLabel(
  snapshot: Pick<ChartsSnapshot, 'gasDaily' | 'gasCoveredBlocks' | 'gasExpectedBlocks'>,
): string | null {
  const points = snapshot.gasDaily;
  if (points.length === 0) return null;
  const first = points[0];
  const last = points[points.length - 1];
  const params = {
    covered: formatNumber(snapshot.gasCoveredBlocks),
    expected: formatNumber(snapshot.gasExpectedBlocks),
    first: formatNumber(first.firstCoveredBlock),
    last: formatNumber(last.lastCoveredBlock),
  };
  if (snapshot.gasExpectedBlocks > 0) {
    return t('charts.gas.coverageLabelPct', {
      ...params,
      pct: ((snapshot.gasCoveredBlocks / snapshot.gasExpectedBlocks) * 100).toFixed(1),
    });
  }
  return t('charts.gas.coverageLabel', params);
}

export function txSamplesForDays(dayCount: number): number {
  if (dayCount <= 0) return 0;
  return Math.min(TX_SAMPLES_PER_DAY, Math.floor(TX_SAMPLE_BUDGET / dayCount));
}

export function sampledTxPositions(
  startBlock: number,
  endBlockExclusive: number,
  count: number,
): number[] {
  const span = endBlockExclusive - startBlock;
  if (span <= 0 || count <= 0) return [];
  const take = Math.min(count, span);
  const positions: number[] = [];
  for (let i = 0; i < take; i += 1) {
    positions.push(startBlock + Math.floor(((i + 0.5) * span) / take));
  }
  return positions;
}

export function extrapolateSampledTransactions(
  dayStart: number,
  blocksInDay: number,
  resolved: ReadonlyArray<{ block: number; transactions: number }>,
  minSamples: number,
): TxPerDayPoint | null {
  if (blocksInDay <= 0 || resolved.length < Math.max(1, minSamples)) return null;
  const sum = resolved.reduce((total, sample) => total + sample.transactions, 0);
  return {
    dayStart,
    transactions: Math.round((sum * blocksInDay) / resolved.length),
    samples: resolved.length,
    blocksInDay,
  };
}

export function txSamplingLabel(
  snapshot: Pick<ChartsSnapshot, 'txPerDay' | 'txSamplesPerDay'>,
): string | null {
  if (snapshot.txPerDay.length === 0) return null;
  return t('charts.tx.samplingLabel', { samples: snapshot.txSamplesPerDay });
}

const RPC_WINDOW_CAP_PATTERN =
  /(too large|exceed|limit|range too|maximum|too many|block count|block range)/i;

export function classifyChartsFailure(error: unknown): 'method-not-supported' | 'rpc-error' {
  return isMethodUnsupportedMessage(error) ? 'method-not-supported' : 'rpc-error';
}

type ChartClient = {
  getBlockNumber(): Promise<bigint>;
  getBlock(args: { blockNumber: bigint }): Promise<{
    timestamp: bigint;
    gasUsed: bigint;
    baseFeePerGas: bigint | null;
  }>;
  getFeeHistory(args: {
    blockCount: number;
    blockNumber?: bigint;
    rewardPercentiles: number[];
  }): Promise<{
    oldestBlock: bigint;
    baseFeePerGas: readonly bigint[];
    gasUsedRatio?: readonly number[];
    reward?: readonly (readonly bigint[])[];
  }>;
  getBlockTransactionCount(args: { blockNumber: bigint }): Promise<number>;
};

const headerOf = (block: {
  timestamp: bigint;
  gasUsed: bigint;
  baseFeePerGas: bigint | null;
}): BlockHeaderLike => ({
  timestamp: Number(block.timestamp),
  gasUsed: block.gasUsed,
  baseFeePerGas: block.baseFeePerGas,
});

const providerFeeCeilings = new Map<number, number>();

type DayGasOutcome = { point: DailyGasPoint | null; reason: GasChartUnavailableReason | null };

async function fetchDayGas(
  client: ChartClient,
  chainId: number,
  dayStart: number,
  startBlock: number,
  endBlockExclusive: number,
): Promise<DayGasOutcome> {
  let cursor = startBlock;
  const windows: FeeWindowSample[] = [];
  for (;;) {
    const cap = providerFeeCeilings.get(chainId) ?? INITIAL_FEE_CHUNK_BLOCKS;
    const want = Math.min(cap, endBlockExclusive - cursor);
    if (want <= 0) break;
    let history: Awaited<ReturnType<ChartClient['getFeeHistory']>>;
    try {
      history = await client.getFeeHistory({
        blockCount: want,
        blockNumber: BigInt(cursor + want - 1),
        rewardPercentiles: [25],
      });
    } catch (error) {
      const text = flattenErrorMessage(error);
      if (isMethodUnsupportedText(text)) {
        return { point: null, reason: 'method-not-supported' };
      }
      if (RPC_WINDOW_CAP_PATTERN.test(text)) {
        if (cap <= MIN_FEE_CHUNK_BLOCKS) return { point: null, reason: 'rpc-cap' };
        providerFeeCeilings.set(chainId, Math.max(MIN_FEE_CHUNK_BLOCKS, Math.floor(cap / 2)));
        continue;
      }
      return { point: null, reason: 'rpc-error' };
    }
    const real = realFeeWindowLength(history.baseFeePerGas.length, want);
    if (real > 0 && real < want) {
      const known = providerFeeCeilings.get(chainId) ?? INITIAL_FEE_CHUNK_BLOCKS;
      providerFeeCeilings.set(chainId, Math.min(known, real));
    }
    if (real <= 0) break;
    const oldest = Number(history.oldestBlock);
    windows.push({
      oldestBlock: oldest,
      baseFeePerGas: history.baseFeePerGas.slice(0, real),
      reward: history.reward?.slice(0, real),
    });
    cursor = Math.max(cursor, oldest) + real;
  }
  const point = aggregateDailyGas(dayStart, startBlock, endBlockExclusive, windows);
  return { point, reason: point === null ? 'rpc-error' : null };
}

type DaySpan = { dayStart: number; startBlock: number; endBlockExclusive: number };

type TxSeriesOutcome = { points: TxPerDayPoint[]; reason: TxChartUnavailableReason | null };

async function fetchSampledTxPerDay(
  client: ChartClient,
  spans: readonly DaySpan[],
): Promise<TxSeriesOutcome> {
  const samplesPerDay = txSamplesForDays(spans.length);
  if (samplesPerDay <= 0) return { points: [], reason: null };
  const daySamples = spans.map(span => ({
    ...span,
    blocks: sampledTxPositions(span.startBlock, span.endBlockExclusive, samplesPerDay),
  }));
  const tasks: number[] = [];
  for (const day of daySamples) tasks.push(...day.blocks);
  const counts = new Map<number, number>();
  let methodUnsupported = false;
  let sawFailure = false;
  let nextSample = 0;
  const workers = Array.from(
    { length: Math.min(TX_SAMPLE_CONCURRENCY, tasks.length) },
    async () => {
      for (;;) {
        const index = nextSample;
        nextSample += 1;
        if (index >= tasks.length) return;
        try {
          const count = await client.getBlockTransactionCount({
            blockNumber: BigInt(tasks[index]),
          });
          if (Number.isFinite(count) && count >= 0) counts.set(tasks[index], count);
        } catch (error) {
          sawFailure = true;
          if (isMethodUnsupportedMessage(error)) methodUnsupported = true;
        }
      }
    },
  );
  await Promise.all(workers);
  const minSamples = Math.ceil(samplesPerDay / 2);
  const points: TxPerDayPoint[] = [];
  for (const day of daySamples) {
    const resolved = day.blocks
      .map(block => {
        const count = counts.get(block);
        return count === undefined ? null : { block, transactions: count };
      })
      .filter((sample): sample is { block: number; transactions: number } => sample !== null);
    const point = extrapolateSampledTransactions(
      day.dayStart,
      day.endBlockExclusive - day.startBlock,
      resolved,
      minSamples,
    );
    if (point !== null) points.push(point);
  }
  const reason: TxChartUnavailableReason | null =
    points.length > 0
      ? null
      : methodUnsupported
        ? 'method-not-supported'
        : sawFailure
          ? 'rpc-error'
          : null;
  return { points, reason };
}

async function computeChartsSnapshot(chainId: number, nowMs: number): Promise<ChartsResult> {
  const client = await createRpcClient(chainId);
  const head = Number(await client.getBlockNumber());
  if (!(head >= 1)) {
    return { status: 'unavailable', chainId, reason: 'insufficient-history' };
  }

  const starts = boundaryDayStarts(nowMs);
  const boundaries = new Map<number, DayBoundary>();
  let floor = 1;
  for (const dayStart of starts) {
    const boundary = await findDayBoundary(
      block => client.getBlock({ blockNumber: BigInt(block) }).then(headerOf, () => null),
      dayStart,
      floor,
      head,
    );
    if (boundary !== null) {
      boundaries.set(dayStart, boundary);
      floor = boundary.block;
    }
  }

  const grid = starts.slice(0, -1);
  const blocksPerDay = deriveBlocksPerDay(boundaries, grid);
  if (blocksPerDay.length === 0) {
    return { status: 'unavailable', chainId, reason: 'insufficient-history' };
  }
  const boundaryHeaders = blocksPerDay
    .map(point => boundaries.get(point.dayStart))
    .filter((b): b is DayBoundary => b !== undefined);

  const outcomes: DayGasOutcome[] = new Array(blocksPerDay.length);
  let nextDay = 0;
  const workers = Array.from(
    { length: Math.min(FEE_DAY_CONCURRENCY, blocksPerDay.length) },
    async () => {
      for (;;) {
        const index = nextDay;
        nextDay += 1;
        if (index >= blocksPerDay.length) return;
        const point = blocksPerDay[index];
        const start = boundaries.get(point.dayStart);
        const end = boundaries.get(point.dayStart + MS_PER_DAY);
        if (start === undefined || end === undefined) {
          outcomes[index] = { point: null, reason: null };
          continue;
        }
        outcomes[index] = await fetchDayGas(
          client,
          chainId,
          point.dayStart,
          start.block,
          end.block,
        );
      }
    },
  );
  await Promise.all(workers);

  const txSpans: DaySpan[] = blocksPerDay.flatMap(point => {
    const start = boundaries.get(point.dayStart);
    const end = boundaries.get(point.dayStart + MS_PER_DAY);
    return start === undefined || end === undefined
      ? []
      : [{ dayStart: point.dayStart, startBlock: start.block, endBlockExclusive: end.block }];
  });
  const txOutcome = await fetchSampledTxPerDay(client, txSpans);

  const gasDaily = outcomes
    .map(outcome => outcome.point)
    .filter((point): point is DailyGasPoint => point !== null)
    .sort((a, b) => a.dayStart - b.dayStart);
  const gasCoveredBlocks = gasDaily.reduce((total, point) => total + point.coveredBlocks, 0);
  const gasExpectedBlocks = blocksPerDay.reduce((total, point) => total + point.blocks, 0);

  const gasUnavailableReason: GasChartUnavailableReason | null =
    gasDaily.length === 0
      ? (outcomes.find(outcome => outcome.reason !== null)?.reason ?? 'rpc-error')
      : gasDaily.every(point => point.avgBaseFeeGwei <= 0)
        ? 'pre-eip-1559'
        : null;
  const chartedGasDaily = gasUnavailableReason === 'pre-eip-1559' ? [] : gasDaily;

  return {
    status: 'ok',
    chainId,
    snapshot: {
      chainId,
      dayKey: utcDayKey(nowMs),
      computedAt: Date.now(),
      headBlock: head,
      gridDayStarts: grid,
      blocksPerDay,
      boundaryHeaders,
      gasDaily: chartedGasDaily,
      gasCoveredBlocks: gasUnavailableReason === 'pre-eip-1559' ? 0 : gasCoveredBlocks,
      gasExpectedBlocks,
      txPerDay: txOutcome.points,
      txSamplesPerDay: txSamplesForDays(txSpans.length),
    },
    gasUnavailableReason,
    txUnavailableReason: txOutcome.reason,
  };
}

const snapshotCache = new Map<string, Promise<ChartsResult>>();

export function clearChartStatsCaches(): void {
  snapshotCache.clear();
  providerFeeCeilings.clear();
}

export async function fetchChartStats(chainId: number): Promise<ChartsResult> {
  if (!(chainId > 0)) {
    return { status: 'unavailable', chainId, reason: 'unsupported-chain' };
  }
  const now = Date.now();
  const key = chartCacheKey(chainId, utcDayKey(now));
  const cached = snapshotCache.get(key);
  if (cached) return cached;
  const settled: Promise<ChartsResult> = computeChartsSnapshot(chainId, now).then(
    result => {
      if (result.status === 'unavailable' && snapshotCache.get(key) === settled) {
        snapshotCache.delete(key);
      }
      return result;
    },
    error => {
      if (snapshotCache.get(key) === settled) snapshotCache.delete(key);
      return { status: 'unavailable', chainId, reason: classifyChartsFailure(error) };
    },
  );
  snapshotCache.set(key, settled);
  for (const other of snapshotCache.keys()) {
    if (other !== key && other.startsWith(`chart-stats:${chainId}:`)) {
      snapshotCache.delete(other);
    }
  }
  return settled;
}

const chartStatsCache = createQueryCache<ChartsResult, [number]>('chart-stats');

const queryChartStats = bindQueryFn(fetchChartStats, chartStatsCache);

const useChartStatsQuery = createPolledQueryHook({
  queryFn: queryChartStats,
  interval: CHARTS_POLL_INTERVAL,
});

export function useChartStats(chainId: number): PolledQueryResult<ChartsResult> {
  return useChartStatsQuery([chainId]);
}
