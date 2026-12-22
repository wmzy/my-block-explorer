import { useMemo } from 'react';
import { css, cx } from '@linaria/core';

import TopNavigation from '@/components/TopNavigation';
import { UnsupportedChainPage } from '@/views/UnsupportedChainPage';
import { useChainPage } from '@/views/chainNav';
import { PageContainer, PageHeader } from '@/components/ui/PageLayout';
import { PageCoverageBadge } from '@/views/PageCoverageBadge';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/Card';
import { ownResult } from '@/util/useQuery';
import { formatNumber } from '@/util/format';
import { chartSkeletonShape, shimmerPulse } from '@/components/ui/skeleton';
import { formatGwei } from '@/services/gasHistory';
import {
  CHART_DAY_COUNT,
  gasCoverageLabel,
  txSamplingLabel,
  useChartStats,
  type ChartsSnapshot,
  type ChartsUnavailableReason,
  type GasChartUnavailableReason,
  type TxChartUnavailableReason,
} from '@/services/chartStats';
import { getChainName } from '@/config/chains';
import {
  buildBars,
  buildLineSegments,
  dayTickPositions,
  formatDayTick,
  linePoints,
  lineX,
  seriesExtent,
  expandExtent,
  type GappedSeries,
} from './chartSvg';

const VIEW_WIDTH = 640;
const VIEW_HEIGHT = 216;
const PLOT_LEFT = 46;
const PLOT_RIGHT = 8;
const PLOT_TOP = 8;
const PLOT_BOTTOM = 30;
const TICK_TEXT_X = 42;
const TICK_TEXT_Y = 202;

const PAGE_UNAVAILABLE_COPY: Record<ChartsUnavailableReason, string> = {
  'unsupported-chain': 'Charts unavailable — this chain cannot be reached.',
  'rpc-error': 'Charts unavailable — the RPC did not answer the block probes.',
  'method-not-supported':
    'Charts unavailable — this RPC does not implement the block methods the series needs.',
  'insufficient-history':
    'Charts unavailable — fewer than one complete day of blocks is resolvable on this chain yet.',
};

const GAS_UNAVAILABLE_COPY: Record<GasChartUnavailableReason, string> = {
  'rpc-cap':
    'Fee history unavailable — this RPC refuses fee-history windows even at the minimum size.',
  'method-not-supported':
    'Fee history unavailable — this endpoint does not implement eth_feeHistory.',
  'pre-eip-1559':
    'Fee history unavailable — no EIP-1559 base-fee data was returned (pre-EIP-1559 chain).',
  'rpc-error': 'Fee history unavailable — the fee-history requests failed.',
};

const TX_UNAVAILABLE_COPY: Record<TxChartUnavailableReason, string> = {
  'method-not-supported':
    'Transaction counts unavailable — this endpoint does not implement eth_getBlockTransactionCount.',
  'rpc-error':
    'Transaction counts unavailable — too few sampled blocks answered to extrapolate any day.',
};

const LABEL_BLOCKS_PER_DAY = 'block numbers at day boundaries — derived from block timestamps';
const LABEL_BLOCK_TIME = 'day-boundary block numbers — derived from block timestamps';
const LABEL_GAS_USED = 'sampled: one block per day boundary';
const PAGE_SAMPLING_NOTE =
  'Derived from block headers, eth_feeHistory windows, and sampled eth_getBlockTransactionCount probes fetched live from this chain\u2019s RPC — sampled estimates, not an indexer\u2019s full-chain aggregation.';
const BURNT_FEES_NOTE =
  'Daily burnt-fee totals are not available without full indexing — they need every block\u2019s base fee \u00d7 gas used, not these samples.';

const samplingNote = css`
  margin: calc(-1 * var(--haze-space-3)) 0 var(--haze-space-4);
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-xs);
`;

const cardsGrid = css`
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--haze-space-5);

  @media (max-width: 768px) {
    grid-template-columns: 1fr;
  }
`;

const headerRow = css`
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: var(--haze-space-3);
  flex-wrap: wrap;
`;

const sourceLabel = css`
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-xs);
`;

const chartBox = css`
  display: block;
  width: 100%;
  height: auto;
`;

const chartText = css`
  fill: var(--haze-color-text-muted);
  font-size: 10px;
  font-family: var(--haze-font-mono);
`;

const gridLine = css`
  stroke: var(--haze-color-border);
  stroke-width: 1;
  stroke-dasharray: 2 3;
`;

const linePrimary = css`
  stroke: var(--haze-color-primary);
  stroke-width: 1.5;
  fill: none;
  stroke-linejoin: round;
  stroke-linecap: round;
`;

const lineSecondary = css`
  stroke: var(--haze-color-success);
  stroke-width: 1.5;
  fill: none;
  stroke-linejoin: round;
  stroke-linecap: round;
`;

const dotPrimary = css`
  fill: var(--haze-color-primary);
`;

const dotSecondary = css`
  fill: var(--haze-color-success);
`;

const barPrimary = css`
  fill: var(--haze-color-primary-subtle);
  stroke: var(--haze-color-primary);
  stroke-width: 1;
`;

const legendRow = css`
  display: flex;
  flex-wrap: wrap;
  gap: var(--haze-space-4);
  margin-top: var(--haze-space-2);
  color: var(--haze-color-text-secondary);
  font-size: var(--haze-text-xs);
`;

const legendItem = css`
  display: inline-flex;
  align-items: center;
  gap: var(--haze-space-2);
`;

const legendSwatch = css`
  display: inline-block;
  width: 10px;
  height: 10px;
  border-radius: 2px;
  background: var(--haze-color-primary);
`;

const legendSwatchSecondary = css`
  background: var(--haze-color-success);
`;

const summaryRow = css`
  margin-top: var(--haze-space-2);
  color: var(--haze-color-text-secondary);
  font-size: var(--haze-text-sm);
`;

const caveat = css`
  margin: var(--haze-space-2) 0 0;
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-xs);
`;

const unavailableStyle = css`
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-sm);
  padding: var(--haze-space-5) 0;
  text-align: center;
`;

const skeletonChart = cx(
  shimmerPulse,
  chartSkeletonShape,
  css`
    height: 140px;
  `,
);

const daysNote = css`
  margin: 0 0 var(--haze-space-4);
  color: var(--haze-color-text-secondary);
  font-size: var(--haze-text-sm);
`;

const meanOf = (values: readonly number[]): number | null =>
  values.length === 0 ? null : values.reduce((total, value) => total + value, 0) / values.length;

const compactTick = (value: number): string => {
  const abs = Math.abs(value);
  if (abs >= 1e9) return `${(value / 1e9).toFixed(1)}B`;
  if (abs >= 1e6) return `${(value / 1e6).toFixed(1)}M`;
  if (abs >= 1e4) return `${Math.round(value / 1e3)}k`;
  if (abs >= 1e3) return `${(value / 1e3).toFixed(1)}k`;
  return `${Math.round(value)}`;
};

type SeriesSpec = {
  values: GappedSeries;
  tone: 'primary' | 'secondary';
};

function DayChart({
  gridDayStarts,
  mode,
  series,
  formatValue,
  ariaLabel,
}: {
  gridDayStarts: readonly number[];
  mode: 'bars' | 'lines';
  series: ReadonlyArray<SeriesSpec>;
  formatValue: (value: number) => string;
  ariaLabel: string;
}) {
  const plotBottom = VIEW_HEIGHT - PLOT_BOTTOM;
  const plotRight = VIEW_WIDTH - PLOT_RIGHT;
  const frame = {
    width: VIEW_WIDTH,
    height: VIEW_HEIGHT,
    left: PLOT_LEFT,
    right: plotRight,
    top: PLOT_TOP,
    bottom: plotBottom,
  };
  const extent =
    mode === 'bars'
      ? { min: 0, max: Math.max(0, seriesExtent(series.map(s => s.values))?.max ?? 1) }
      : expandExtent(seriesExtent(series.map(s => s.values)) ?? { min: 0, max: 1 });
  const ticks = [extent.max, (extent.max + extent.min) / 2, extent.min];
  const dayTicks = dayTickPositions(gridDayStarts.length);
  const yForTick = (value: number): number => {
    const span = extent.max - extent.min;
    const normalized = span > 0 ? (value - extent.min) / span : 0.5;
    return PLOT_TOP + (1 - normalized) * (plotBottom - PLOT_TOP);
  };
  return (
    <svg
      className={chartBox}
      viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
      role="img"
      aria-label={ariaLabel}
    >
      {ticks.map((tick, index) => {
        const y = yForTick(tick);
        return (
          <g key={index}>
            <line className={gridLine} x1={PLOT_LEFT} y1={y} x2={plotRight} y2={y} />
            <text className={chartText} x={TICK_TEXT_X} y={y + 3} textAnchor="end">
              {formatValue(tick)}
            </text>
          </g>
        );
      })}
      {dayTicks.map(dayIndex => (
        <text
          key={dayIndex}
          className={chartText}
          x={lineX(dayIndex, gridDayStarts.length, PLOT_LEFT, plotRight)}
          y={TICK_TEXT_Y}
          textAnchor="middle"
        >
          {formatDayTick(gridDayStarts[dayIndex] ?? 0)}
        </text>
      ))}
      {mode === 'bars'
        ? buildBars(series[0]?.values ?? [], frame).map((bar, index) =>
            bar === null ? null : (
              <rect
                key={index}
                data-testid="chart-bar"
                className={barPrimary}
                x={bar.x}
                y={bar.y}
                width={bar.w}
                height={bar.h}
              />
            ),
          )
        : series.map((spec, specIndex) => {
            const lineClass = spec.tone === 'primary' ? linePrimary : lineSecondary;
            const dotClass = spec.tone === 'primary' ? dotPrimary : dotSecondary;
            const segments = buildLineSegments(spec.values, frame, extent);
            const points = linePoints(spec.values, frame, extent);
            return (
              <g key={specIndex}>
                {segments.map((segment, segmentIndex) => (
                  <path
                    key={segmentIndex}
                    data-testid="chart-line"
                    className={lineClass}
                    d={segment}
                  />
                ))}
                {points.map((point, pointIndex) => (
                  <circle key={pointIndex} className={dotClass} cx={point.x} cy={point.y} r={2} />
                ))}
              </g>
            );
          })}
    </svg>
  );
}

function ChartLegend({
  items,
}: {
  items: ReadonlyArray<{ label: string; tone: 'primary' | 'secondary' }>;
}) {
  return (
    <div className={legendRow}>
      {items.map(item => (
        <span key={item.label} className={legendItem}>
          <span className={cx(legendSwatch, item.tone === 'secondary' && legendSwatchSecondary)} />
          {item.label}
        </span>
      ))}
    </div>
  );
}

function ChartSkeletonCard({ title }: { title: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <span className={skeletonChart} data-testid="charts-skeleton" />
      </CardContent>
    </Card>
  );
}

function GasFeesCard({
  snapshot,
  reason,
}: {
  snapshot: ChartsSnapshot;
  reason: GasChartUnavailableReason | null;
}) {
  if (snapshot.gasDaily.length === 0) {
    const effective: GasChartUnavailableReason = reason ?? 'rpc-error';
    return (
      <div data-testid="charts-gas-fees">
        <Card>
          <CardHeader>
            <CardTitle>Gas Prices (daily avg)</CardTitle>
          </CardHeader>
          <CardContent>
            <div className={unavailableStyle} data-testid="charts-gas-unavailable">
              {GAS_UNAVAILABLE_COPY[effective]}
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }
  const coverage = gasCoverageLabel(snapshot);
  const baseByDay = new Map(snapshot.gasDaily.map(point => [point.dayStart, point.avgBaseFeeGwei]));
  const priorityByDay = new Map(
    snapshot.gasDaily.map(point => [point.dayStart, point.avgPriorityFeeGwei]),
  );
  const baseSeries = snapshot.gridDayStarts.map(day => baseByDay.get(day) ?? null);
  const prioritySeries: GappedSeries = snapshot.gridDayStarts.map(day => {
    const value = priorityByDay.get(day);
    return value ?? null;
  });
  const priorityPresent = snapshot.gasDaily.filter(point => point.avgPriorityFeeGwei !== null);
  const baseMean = meanOf(snapshot.gasDaily.map(point => point.avgBaseFeeGwei));
  const priorityMean = meanOf(priorityPresent.map(point => point.avgPriorityFeeGwei ?? 0));
  const partialDays = snapshot.gasDaily.filter(point => !point.complete).length;
  return (
    <div data-testid="charts-gas-fees">
      <Card>
        <CardHeader>
          <div className={headerRow}>
            <CardTitle>Gas Prices (daily avg)</CardTitle>
            <span className={sourceLabel}>daily averages · {coverage}</span>
          </div>
        </CardHeader>
        <CardContent>
          <DayChart
            gridDayStarts={snapshot.gridDayStarts}
            mode="lines"
            series={[
              { values: baseSeries, tone: 'primary' },
              { values: prioritySeries, tone: 'secondary' },
            ]}
            formatValue={value => `${formatGwei(value)} gwei`}
            ariaLabel="Daily average base fee and priority fee"
          />
          <ChartLegend
            items={[
              { label: 'Base fee (avg)', tone: 'primary' },
              {
                label:
                  priorityPresent.length > 0
                    ? 'Priority fee (25th pct reward, avg)'
                    : 'Priority fee not returned by this RPC',
                tone: 'secondary',
              },
            ]}
          />
          <p className={summaryRow}>
            Base fee avg {baseMean !== null ? `${formatGwei(baseMean)} gwei` : '—'}
            {priorityPresent.length > 0 && priorityMean !== null
              ? ` · Priority avg ${formatGwei(priorityMean)} gwei`
              : ''}
          </p>
          {partialDays > 0 && (
            <p className={caveat}>
              {partialDays} of {snapshot.gasDaily.length} days cover only part of their block span
              (RPC window limits) — partial days are averaged over the blocks actually returned.
            </p>
          )}
          <p className={caveat}>{BURNT_FEES_NOTE}</p>
        </CardContent>
      </Card>
    </div>
  );
}

function TxPerDayCard({
  snapshot,
  reason,
}: {
  snapshot: ChartsSnapshot;
  reason: TxChartUnavailableReason | null;
}) {
  if (snapshot.txPerDay.length === 0) {
    const effective: TxChartUnavailableReason = reason ?? 'rpc-error';
    return (
      <div data-testid="charts-tx-day">
        <Card>
          <CardHeader>
            <CardTitle>Transactions per Day (sampled)</CardTitle>
          </CardHeader>
          <CardContent>
            <div className={unavailableStyle} data-testid="charts-tx-unavailable">
              {TX_UNAVAILABLE_COPY[effective]}
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }
  const txByDay = new Map(snapshot.txPerDay.map(point => [point.dayStart, point.transactions]));
  const txSeries: GappedSeries = snapshot.gridDayStarts.map(day => txByDay.get(day) ?? null);
  const txMean = meanOf(snapshot.txPerDay.map(point => point.transactions));
  const thinDays = snapshot.txPerDay.filter(
    point => point.samples < snapshot.txSamplesPerDay,
  ).length;
  return (
    <div data-testid="charts-tx-day">
      <Card>
        <CardHeader>
          <div className={headerRow}>
            <CardTitle>Transactions per Day (sampled)</CardTitle>
            <span className={sourceLabel}>{txSamplingLabel(snapshot)}</span>
          </div>
        </CardHeader>
        <CardContent>
          <DayChart
            gridDayStarts={snapshot.gridDayStarts}
            mode="bars"
            series={[{ values: txSeries, tone: 'primary' }]}
            formatValue={compactTick}
            ariaLabel="Extrapolated transactions per day from sampled blocks"
          />
          <p className={summaryRow}>
            {txMean !== null ? `avg ${formatNumber(Math.round(txMean))} tx/day (est.)` : '—'}
          </p>
          {thinDays > 0 && (
            <p className={caveat}>
              {thinDays} of {snapshot.txPerDay.length} days rest on fewer than{' '}
              {snapshot.txSamplesPerDay} sampled blocks (RPC gaps) — extrapolated from the blocks
              that answered.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function ChartsPage() {
  const { rawChainId, currentChainId, chainInfo, handleChainChange } = useChainPage('/charts');

  if (!chainInfo) {
    return (
      <UnsupportedChainPage
        chainId={currentChainId}
        onChainChange={handleChainChange}
        rawChainId={rawChainId}
      />
    );
  }

  return (
    <>
      <TopNavigation currentChainId={currentChainId} onChainChange={handleChainChange} />
      <PageContainer>
        <PageHeader
          title={`${getChainName(currentChainId)} Charts`}
          chainInfo={`Chain ID: ${currentChainId}`}
        />

        <p className={samplingNote}>{PAGE_SAMPLING_NOTE}</p>

        <PageCoverageBadge routePath="/chain/:chainId/charts" />

        <ChartsBody chainId={currentChainId} />
      </PageContainer>
    </>
  );
}

function ChartsBody({ chainId }: { chainId: number }) {
  const feed = useChartStats(chainId);

  const own = ownResult(feed.data, { chainId });

  if (own === undefined && feed.loading) {
    return (
      <div className={cardsGrid}>
        <ChartSkeletonCard title="Blocks per Day" />
        <ChartSkeletonCard title="Average Block Time" />
        <ChartSkeletonCard title="Gas Used (sampled)" />
        <ChartSkeletonCard title="Gas Prices (daily avg)" />
        <ChartSkeletonCard title="Transactions per Day (sampled)" />
      </div>
    );
  }

  if (own === undefined || own.status === 'unavailable') {
    const settledUnavailable = own?.status === 'unavailable' ? own : null;
    const reason: ChartsUnavailableReason = settledUnavailable?.reason ?? 'rpc-error';
    return (
      <div data-testid="charts-unavailable">
        <Card>
          <CardHeader>
            <CardTitle>Charts</CardTitle>
          </CardHeader>
          <CardContent>
            <div className={unavailableStyle}>{PAGE_UNAVAILABLE_COPY[reason]}</div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <ChartsCards
      snapshot={own.snapshot}
      gasUnavailableReason={own.gasUnavailableReason}
      txUnavailableReason={own.txUnavailableReason}
    />
  );
}

function ChartsCards({
  snapshot,
  gasUnavailableReason,
  txUnavailableReason,
}: {
  snapshot: ChartsSnapshot;
  gasUnavailableReason: GasChartUnavailableReason | null;
  txUnavailableReason: TxChartUnavailableReason | null;
}) {
  const grid = snapshot.gridDayStarts;
  const blocksByDay = useMemo(
    () => new Map(snapshot.blocksPerDay.map(point => [point.dayStart, point.blocks])),
    [snapshot],
  );
  const gasUsedByDay = useMemo(
    () =>
      new Map(snapshot.boundaryHeaders.map(header => [header.dayStart, Number(header.gasUsed)])),
    [snapshot],
  );
  const blocksSeries: GappedSeries = grid.map(day => blocksByDay.get(day) ?? null);
  const blockTimeSeries: GappedSeries = grid.map(day => {
    const blocks = blocksByDay.get(day);
    return blocks === undefined ? null : 86_400 / blocks;
  });
  const gasUsedSeries: GappedSeries = grid.map(day => gasUsedByDay.get(day) ?? null);

  const blocksMean = meanOf(snapshot.blocksPerDay.map(point => point.blocks));
  const blockTimeMean = meanOf(snapshot.blocksPerDay.map(point => 86_400 / point.blocks));
  const gasUsedMean = meanOf(snapshot.boundaryHeaders.map(header => Number(header.gasUsed)));

  return (
    <>
      {snapshot.blocksPerDay.length < CHART_DAY_COUNT && (
        <p className={daysNote}>
          Showing {snapshot.blocksPerDay.length} complete day
          {snapshot.blocksPerDay.length === 1 ? '' : 's'} — this chain has less than the{' '}
          {CHART_DAY_COUNT}-day window of resolvable history.
        </p>
      )}
      <div className={cardsGrid}>
        <div data-testid="charts-blocks-day">
          <Card>
            <CardHeader>
              <div className={headerRow}>
                <CardTitle>Blocks per Day</CardTitle>
                <span className={sourceLabel}>{LABEL_BLOCKS_PER_DAY}</span>
              </div>
            </CardHeader>
            <CardContent>
              <DayChart
                gridDayStarts={grid}
                mode="bars"
                series={[{ values: blocksSeries, tone: 'primary' }]}
                formatValue={compactTick}
                ariaLabel="Blocks mined per day"
              />
              <p className={summaryRow}>
                {blocksMean !== null
                  ? `avg ${formatNumber(Math.round(blocksMean))} blocks/day`
                  : '—'}
              </p>
            </CardContent>
          </Card>
        </div>

        <div data-testid="charts-block-time">
          <Card>
            <CardHeader>
              <div className={headerRow}>
                <CardTitle>Average Block Time</CardTitle>
                <span className={sourceLabel}>{LABEL_BLOCK_TIME}</span>
              </div>
            </CardHeader>
            <CardContent>
              <DayChart
                gridDayStarts={grid}
                mode="lines"
                series={[{ values: blockTimeSeries, tone: 'primary' }]}
                formatValue={value => `${value.toFixed(1)} s`}
                ariaLabel="Average block time per day"
              />
              <p className={summaryRow}>
                {blockTimeMean !== null ? `avg ${blockTimeMean.toFixed(2)} s/block` : '—'}
              </p>
            </CardContent>
          </Card>
        </div>

        <div data-testid="charts-gas-used">
          <Card>
            <CardHeader>
              <div className={headerRow}>
                <CardTitle>Gas Used (sampled)</CardTitle>
                <span className={sourceLabel}>{LABEL_GAS_USED}</span>
              </div>
            </CardHeader>
            <CardContent>
              <DayChart
                gridDayStarts={grid}
                mode="bars"
                series={[{ values: gasUsedSeries, tone: 'primary' }]}
                formatValue={compactTick}
                ariaLabel="Gas used by the day-boundary block"
              />
              <p className={summaryRow}>
                {gasUsedMean !== null
                  ? `sampled avg ${formatNumber(Math.round(gasUsedMean))} gas/block`
                  : '—'}
              </p>
            </CardContent>
          </Card>
        </div>

        <GasFeesCard snapshot={snapshot} reason={gasUnavailableReason} />

        <TxPerDayCard snapshot={snapshot} reason={txUnavailableReason} />
      </div>

    </>
  );
}
