import { css, cx } from '@linaria/core';
import type { ReactNode } from 'react';
import { useMemo } from 'react';
import { Badge } from '@/components/ui/Badge';
import { shimmerPulse } from '@/components/ui/skeleton';
import { Collapsible } from '@/components/ui/Collapsible';
import { getChainInfo } from '@/config/chains';
import { ApiError } from '@/util/apiError';
import { get, longRunningApi, withSignal } from '@/util/http';
import { bindQueryFn, createQueryCache, createQueryHook, ownResult } from '@/util/useQuery';
import { formatNumber } from '@/util/format';
import {
  buildBalanceChartGeometry,
  computeBalancePoints,
  formatNativeAmount,
  type BalanceChartPoint,
  type BalanceSeries,
  type BalanceTxInput,
} from '@/views/Address/balanceHistory';

const CHART_TX_LIMIT = 50;

export type BalanceHistoryPage = {
  chainId: number;
  address: string;
  transactions: BalanceTxInput[];
  total: number;
  coverage?: 'complete' | 'partial' | 'none';
  reason?: 'no-transactions' | 'no-outgoing-transactions' | 'zero-balance' | 'search-failed';
  searchWindowBlocks?: number;
  balancePoints?: { blockNumber: string; timestamp: string; cumulativeValue: string }[];
  balancePointsCount?: number;
};

function fetchAddressBalanceHistory(
  chainId: number,
  address: string,
  searchWindow?: number,
  signal?: AbortSignal,
): Promise<BalanceHistoryPage | undefined> {
  if (!(chainId > 0) || address.length === 0) return Promise.resolve(undefined);
  return get<BalanceHistoryPage>(
    `/api/chains/${chainId}/addresses/${address}/transactions`,
    { limit: CHART_TX_LIMIT, page: 1, balanceHistory: 1, window: searchWindow },
    withSignal(longRunningApi, signal),
  );
}

const balanceHistoryCache = createQueryCache<
  BalanceHistoryPage | undefined,
  [number, string, number | undefined]
>('address-balance-history');

const queryBalanceHistory = bindQueryFn(fetchAddressBalanceHistory, balanceHistoryCache);

export const useBalanceHistoryQuery = createQueryHook({ queryFn: queryBalanceHistory });

type BalanceHistoryProps = {
  currentBalance: bigint | null;
  chainId: number;
  address: string;
  searchWindow?: number;
  defaultExpanded?: boolean;
  className?: string;
};

const balanceChartSvg = css`
  display: block;
  width: 100%;
  height: 96px;
`;

const balanceChartLine = css`
  stroke: var(--haze-color-primary);
  stroke-width: 1.5;
  fill: none;
  stroke-linejoin: round;
  stroke-linecap: round;
  vector-effect: non-scaling-stroke;
`;

const balanceChartGapLine = css`
  stroke: var(--haze-color-text-muted);
  stroke-width: 1.5;
  fill: none;
  stroke-dasharray: 4 3;
  stroke-linecap: round;
  vector-effect: non-scaling-stroke;
`;

const balanceChartArea = css`
  fill: var(--haze-color-primary-subtle);
`;

const balanceChartTick = css`
  stroke: var(--haze-color-primary);
  stroke-width: 1.5;
  vector-effect: non-scaling-stroke;
`;

const balanceChartTickMuted = css`
  stroke: var(--haze-color-text-muted);
  stroke-width: 1.5;
  vector-effect: non-scaling-stroke;
`;

const balanceFacts = css`
  display: grid;
  grid-template-columns: repeat(3, auto);
  justify-content: start;
  column-gap: var(--haze-space-6);
  row-gap: var(--haze-space-1);
  margin-top: var(--haze-space-3);

  @media (max-width: 768px) {
    grid-template-columns: auto auto;
    column-gap: var(--haze-space-4);
  }
`;

const balanceFactLabel = css`
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
  text-transform: uppercase;
  letter-spacing: 0.05em;
`;

const balanceFactValue = css`
  font-size: var(--haze-text-sm);
  font-weight: var(--haze-weight-bold);
  color: var(--haze-color-text);
  font-family: var(--haze-font-mono, monospace);
`;

const balanceWindowLabel = css`
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
  margin-top: var(--haze-space-2);
`;

const balanceCaveats = css`
  margin: var(--haze-space-3) 0 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 2px;
`;

const balanceCaveat = css`
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
`;

const balanceUnavailable = css`
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text-muted);
  padding: var(--haze-space-2) 0;
`;

const balanceChartSkeleton = cx(
  shimmerPulse,
  css`
    display: block;
    width: 100%;
    height: 96px;
    border-radius: var(--haze-radius-sm);
    background: var(--haze-color-bg-muted);
  `,
);

function tickTitle(
  point: BalanceChartPoint,
  series: BalanceSeries,
  decimals: number,
  symbol: string,
): string {
  const amount = `${formatNativeAmount(point.value, decimals)} ${symbol}`;
  switch (point.kind) {
    case 'gap-origin':
      return `Unknown history — balance before the oldest discovered transaction (block #${formatNumber(point.blockNumber)}) is unknown`;
    case 'pre-history':
      return series.preHistoryBalance !== null
        ? `Estimated balance before the oldest discovered transaction (block #${formatNumber(point.blockNumber)}) — unknown`
        : series.anchored
          ? `Derived balance before the oldest discovered transaction (block #${formatNumber(point.blockNumber)})`
          : `Discovered change before the oldest discovered transaction (block #${formatNumber(point.blockNumber)}) — not an absolute balance`;
    case 'live':
      return `Current balance — ${amount}`;
    default:
      return `Block #${formatNumber(point.blockNumber)} — ${amount}`;
  }
}

const EMPTY_DISCOVERY_COPY: Record<string, string> = {
  'zero-balance': 'Balance is zero — nothing to chart.',
  'no-outgoing-transactions': 'No outgoing transactions; incoming activity cannot be scanned.',
  'search-failed': 'History scan failed — nothing discovered.',
  'default': 'No discovered transactions to chart.',
};

export function withBlockTimes(page: BalanceHistoryPage): BalanceTxInput[] {
  const points = page.balancePoints;
  if (
    points === undefined ||
    page.total <= 0 ||
    points.length !== page.total + 1 ||
    page.transactions.length === 0
  ) {
    return page.transactions;
  }
  return page.transactions.map((tx, i) => {
    const point = points[points.length - 1 - i];
    return point !== undefined && tx.timestamp === undefined
      ? { ...tx, timestamp: point.timestamp }
      : tx;
  });
}

export function BalanceHistory({
  currentBalance,
  chainId,
  address,
  searchWindow,
  defaultExpanded = false,
  className,
}: BalanceHistoryProps) {
  const query = useBalanceHistoryQuery([chainId, address, searchWindow]);

  const data = ownResult(query.data, { chainId });

  const chainInfo = getChainInfo(chainId);
  const decimals = chainInfo?.nativeCurrency.decimals ?? 18;
  const symbol = chainInfo?.nativeCurrency.symbol ?? 'ETH';

  const series = useMemo(
    () =>
      computeBalancePoints(data !== undefined ? withBlockTimes(data) : [], currentBalance, address),
    [data, currentBalance, address],
  );
  const geometry = useMemo(() => buildBalanceChartGeometry(series.points), [series.points]);

  const gapFrom = series.hasResidualGap ? 1 : 0;
  const pathFrom = (from: number, to: number): string =>
    geometry.xs
      .slice(from, to + 1)
      .map((x, i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(2)},${geometry.ys[from + i].toFixed(2)}`)
      .join(' ');
  const mainLine = geometry.xs.length > 1 ? pathFrom(gapFrom, geometry.xs.length - 1) : '';
  const gapLine = series.hasResidualGap ? pathFrom(0, 1) : '';
  const areaPath =
    geometry.xs.length > 1
      ? `${mainLine} L${geometry.xs[geometry.xs.length - 1].toFixed(2)},96 L${geometry.xs[gapFrom].toFixed(2)},96 Z`
      : '';

  const truncated = data !== undefined && data.transactions.length < data.total ? data : undefined;

  let body: ReactNode;
  if (data !== undefined) {
    if (series.points.length === 0) {
      body = (
        <div className={balanceUnavailable} data-testid="balance-history-empty">
          {EMPTY_DISCOVERY_COPY[data.reason ?? 'default'] ?? EMPTY_DISCOVERY_COPY.default}
        </div>
      );
    } else {
      body = (
        <>
          <svg
            className={balanceChartSvg}
            viewBox="0 0 240 96"
            preserveAspectRatio="none"
            role="img"
            aria-label={`Balance over time from ${series.txCount} discovered transactions`}
            data-testid="balance-chart"
          >
            {areaPath.length > 0 && <path className={balanceChartArea} d={areaPath} />}
            {gapLine.length > 0 && <path className={balanceChartGapLine} d={gapLine} />}
            {mainLine.length > 0 && <path className={balanceChartLine} d={mainLine} />}
            {series.points.map((point, i) => (
              <line
                key={`${point.blockNumber}-${point.kind}-${i}`}
                x1={geometry.xs[i].toFixed(2)}
                y1={(geometry.ys[i] - 3).toFixed(2)}
                x2={geometry.xs[i].toFixed(2)}
                y2={(geometry.ys[i] + 3).toFixed(2)}
                className={point.kind === 'tx' ? balanceChartTick : balanceChartTickMuted}
                data-testid="balance-point"
              >
                <title>{tickTitle(point, series, decimals, symbol)}</title>
              </line>
            ))}
          </svg>
          <div className={balanceFacts}>
            <span className={balanceFactLabel}>Now</span>
            <span className={balanceFactLabel}>Low</span>
            <span className={balanceFactLabel}>High</span>
            <span className={balanceFactValue}>
              {currentBalance !== null
                ? `${formatNativeAmount(currentBalance, decimals)} ${symbol}`
                : '—'}
            </span>
            <span className={balanceFactValue}>
              {geometry.min !== null
                ? `${formatNativeAmount(geometry.min, decimals)} ${symbol}`
                : '—'}
            </span>
            <span className={balanceFactValue}>
              {geometry.max !== null
                ? `${formatNativeAmount(geometry.max, decimals)} ${symbol}`
                : '—'}
            </span>
          </div>
          {data.searchWindowBlocks !== undefined && (
            <div className={balanceWindowLabel}>
              Searched the most recent {formatNumber(data.searchWindowBlocks)} blocks
            </div>
          )}
          <ul className={balanceCaveats} data-testid="balance-history-caveats">
            <li className={balanceCaveat}>
              Computed from discovered transactions — may be incomplete.
            </li>
            {series.hasResidualGap && (
              <li className={balanceCaveat}>
                Discovered changes do not reconcile with the live balance — balance before the
                oldest discovered transaction is unknown.
              </li>
            )}
            {!series.anchored && (
              <li className={balanceCaveat}>
                Live balance unavailable — showing discovered change only, not absolute balance.
              </li>
            )}
            {truncated !== undefined && (
              <li className={balanceCaveat}>
                Showing the newest {truncated.transactions.length} of{' '}
                {formatNumber(truncated.total)} discovered transactions.
              </li>
            )}
          </ul>
        </>
      );
    }
  } else if (query.loading) {
    body = <span className={balanceChartSkeleton} data-testid="balance-skeleton" />;
  } else if (query.error !== undefined) {
    body = (
      <div className={balanceUnavailable} data-testid="balance-history-error">
        Balance history unavailable
        {query.error instanceof ApiError && query.error.message ? ` — ${query.error.message}` : ''}.
      </div>
    );
  } else {
    body = <div className={balanceUnavailable}>Balance history unavailable.</div>;
  }

  return (
    <Collapsible
      title="Balance over time (discovered)"
      badge={
        series.txCount > 0 ? (
          <Badge variant="default" size="sm">
            {formatNumber(series.txCount)} tx
          </Badge>
        ) : undefined
      }
      defaultExpanded={defaultExpanded}
      className={className}
    >
      {body}
    </Collapsible>
  );
}

export default BalanceHistory;
