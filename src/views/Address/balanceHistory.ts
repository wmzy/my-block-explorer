import { parseDecimalBigInt } from '@/util/strictInteger';
import { formatNativeDisplay } from '@/util/format';

export type BalanceTxInput = {
  hash?: string;
  blockNumber: string;
  fromAddress: string;
  toAddress: string;
  value: string;
  timestamp?: string;
};

export type BalancePointKind = 'gap-origin' | 'pre-history' | 'tx' | 'live';

export type BalanceChartPoint = {
  blockNumber: string;
  timestamp: string | undefined;
  value: bigint;
  kind: BalancePointKind;
};

export type BalanceSeries = {
  points: BalanceChartPoint[];
  anchored: boolean;
  hasResidualGap: boolean;
  preHistoryBalance: bigint | null;
  totalDelta: bigint;
  txCount: number;
};

type ParsedTx = {
  blockNumber: bigint;
  timestamp: string | undefined;
  delta: bigint;
};

function parseTx(tx: BalanceTxInput, lowerAddr: string): ParsedTx | null {
  const blockNumber = parseDecimalBigInt(tx.blockNumber);
  const value = parseDecimalBigInt(tx.value);
  if (blockNumber === null || value === null) return null;
  let delta = 0n;
  if (tx.fromAddress.toLowerCase() === lowerAddr) delta -= value;
  if (tx.toAddress.toLowerCase() === lowerAddr) delta += value;
  return { blockNumber, timestamp: tx.timestamp, delta };
}

export function computeBalancePoints(
  txs: readonly BalanceTxInput[],
  currentBalance: bigint | null,
  address: string,
): BalanceSeries {
  const lowerAddr = address.toLowerCase();
  const sorted = txs
    .map(tx => parseTx(tx, lowerAddr))
    .filter((tx): tx is ParsedTx => tx !== null)
    .sort((a, b) => (a.blockNumber > b.blockNumber ? -1 : a.blockNumber < b.blockNumber ? 1 : 0));

  const totalDelta = sorted.reduce((sum, tx) => sum + tx.delta, 0n);

  if (sorted.length === 0) {
    if (currentBalance === null) {
      return {
        points: [],
        anchored: false,
        hasResidualGap: false,
        preHistoryBalance: null,
        totalDelta: 0n,
        txCount: 0,
      };
    }
    return {
      points: [{ blockNumber: '', timestamp: undefined, value: currentBalance, kind: 'live' }],
      anchored: true,
      hasResidualGap: false,
      preHistoryBalance: null,
      totalDelta: 0n,
      txCount: 0,
    };
  }

  const oldest = sorted[sorted.length - 1];
  const txPoints: BalanceChartPoint[] = [];
  let cumulative = 0n;
  for (let i = sorted.length - 1; i >= 0; i--) {
    cumulative += sorted[i].delta;
    txPoints.push({
      blockNumber: sorted[i].blockNumber.toString(),
      timestamp: sorted[i].timestamp,
      value: cumulative,
      kind: 'tx',
    });
  }

  if (currentBalance === null) {
    return {
      points: [
        {
          blockNumber: oldest.blockNumber.toString(),
          timestamp: oldest.timestamp,
          value: 0n,
          kind: 'pre-history',
        },
        ...txPoints,
      ],
      anchored: false,
      hasResidualGap: false,
      preHistoryBalance: null,
      totalDelta,
      txCount: sorted.length,
    };
  }

  const residual = currentBalance - totalDelta;
  const anchoredTxPoints = txPoints.map(point => ({ ...point, value: point.value + residual }));

  if (residual === 0n) {
    return {
      points: [
        {
          blockNumber: oldest.blockNumber.toString(),
          timestamp: oldest.timestamp,
          value: 0n,
          kind: 'pre-history',
        },
        ...anchoredTxPoints,
      ],
      anchored: true,
      hasResidualGap: false,
      preHistoryBalance: null,
      totalDelta,
      txCount: sorted.length,
    };
  }

  return {
    points: [
      {
        blockNumber: oldest.blockNumber.toString(),
        timestamp: oldest.timestamp,
        value: 0n,
        kind: 'gap-origin',
      },
      {
        blockNumber: oldest.blockNumber.toString(),
        timestamp: oldest.timestamp,
        value: residual,
        kind: 'pre-history',
      },
      ...anchoredTxPoints,
    ],
    anchored: true,
    hasResidualGap: true,
    preHistoryBalance: residual,
    totalDelta,
    txCount: sorted.length,
  };
}

type BalanceChartGeometry = {
  xs: number[];
  ys: number[];
  line: string;
  area: string;
  min: bigint | null;
  max: bigint | null;
};

export function buildBalanceChartGeometry(
  points: readonly BalanceChartPoint[],
  width = 240,
  height = 96,
  pad = 6,
): BalanceChartGeometry {
  if (points.length === 0) {
    return { xs: [], ys: [], line: '', area: '', min: null, max: null };
  }

  const times = points.map(p => (p.timestamp !== undefined ? Date.parse(p.timestamp) : NaN));
  const finiteTimes = times.filter(t => Number.isFinite(t));
  const useTime =
    finiteTimes.length === points.length && Math.min(...finiteTimes) < Math.max(...finiteTimes);
  const tMin = useTime ? Math.min(...finiteTimes) : 0;
  const tSpan = useTime ? Math.max(...finiteTimes) - tMin : 1;

  let min = points[0].value;
  let max = points[0].value;
  for (const p of points) {
    if (p.value < min) min = p.value;
    if (p.value > max) max = p.value;
  }
  const span = max - min;
  const usable = height - 2 * pad;
  const yFor = (value: bigint): number => {
    const normalized = span > 0n ? Number(value - min) / Number(span) : 0.5;
    const y = pad + (1 - normalized) * usable;
    return Math.min(height, Math.max(0, y));
  };

  const indexDenominator = Math.max(1, points.length - 1);
  const xs = points.map((_, i) => {
    const x =
      points.length === 1
        ? width / 2
        : useTime
          ? pad + ((times[i] - tMin) / tSpan) * (width - 2 * pad)
          : (i / indexDenominator) * width;
    return Math.min(width, Math.max(0, x));
  });
  const ys = points.map(p => yFor(p.value));

  const line =
    xs.length > 1
      ? xs.map((x, i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(2)},${ys[i].toFixed(2)}`).join(' ')
      : '';
  const area =
    xs.length > 1
      ? `${line} L${xs[xs.length - 1].toFixed(2)},${height} L${xs[0].toFixed(2)},${height} Z`
      : '';

  return { xs, ys, line, area, min, max };
}

export function formatNativeAmount(value: bigint, decimals: number): string {
  const shown = formatNativeDisplay(value, decimals, { floor: false });
  return shown === '' || shown === '-' ? '0' : shown;
}
