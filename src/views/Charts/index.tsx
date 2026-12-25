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
import { t, tPlural, useLocale } from '@/i18n';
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

const pageUnavailableCopy = (reason: ChartsUnavailableReason): string => {
  switch (reason) {
    case 'unsupported-chain':
      return t('charts.unavailable.unsupportedChain');
    case 'rpc-error':
      return t('charts.unavailable.rpcError');
    case 'method-not-supported':
      return t('charts.unavailable.methodNotSupported');
    case 'insufficient-history':
      return t('charts.unavailable.insufficientHistory');
  }
};

const gasUnavailableCopy = (reason: GasChartUnavailableReason): string => {
  switch (reason) {
    case 'rpc-cap':
      return t('charts.gas.unavailable.rpcCap');
    case 'method-not-supported':
      return t('charts.gas.unavailable.methodNotSupported');
    case 'pre-eip-1559':
      return t('charts.gas.unavailable.preEip1559');
    case 'rpc-error':
      return t('charts.gas.unavailable.rpcError');
  }
};

const txUnavailableCopy = (reason: TxChartUnavailableReason): string => {
  switch (reason) {
    case 'method-not-supported':
      return t('charts.tx.unavailable.methodNotSupported');
    case 'rpc-error':
      return t('charts.tx.unavailable.rpcError');
  }
};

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
  useLocale();
  if (snapshot.gasDaily.length === 0) {
    const effective: GasChartUnavailableReason = reason ?? 'rpc-error';
    return (
      <div data-testid="charts-gas-fees">
        <Card>
          <CardHeader>
            <CardTitle>{t('charts.card.gasPrices')}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className={unavailableStyle} data-testid="charts-gas-unavailable">
              {gasUnavailableCopy(effective)}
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
            <CardTitle>{t('charts.card.gasPrices')}</CardTitle>
            <span className={sourceLabel}>
              {t('charts.gas.source', { coverage: coverage ?? '' })}
            </span>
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
            ariaLabel={t('charts.gas.chartAria')}
          />
          <ChartLegend
            items={[
              { label: t('charts.gas.legendBase'), tone: 'primary' },
              {
                label:
                  priorityPresent.length > 0
                    ? t('charts.gas.legendPriority')
                    : t('charts.gas.legendPriorityAbsent'),
                tone: 'secondary',
              },
            ]}
          />
          <p className={summaryRow}>
            {priorityPresent.length > 0 && priorityMean !== null
              ? t('charts.gas.summaryWithPriority', {
                  base: baseMean !== null ? `${formatGwei(baseMean)} gwei` : '—',
                  priority: formatGwei(priorityMean),
                })
              : t('charts.gas.summaryBaseOnly', {
                  base: baseMean !== null ? `${formatGwei(baseMean)} gwei` : '—',
                })}
          </p>
          {partialDays > 0 && (
            <p className={caveat}>
              {t('charts.gas.partialDays', {
                partial: partialDays,
                total: snapshot.gasDaily.length,
              })}
            </p>
          )}
          <p className={caveat}>{t('charts.gas.burntFeesNote')}</p>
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
  useLocale();
  if (snapshot.txPerDay.length === 0) {
    const effective: TxChartUnavailableReason = reason ?? 'rpc-error';
    return (
      <div data-testid="charts-tx-day">
        <Card>
          <CardHeader>
            <CardTitle>{t('charts.card.txPerDay')}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className={unavailableStyle} data-testid="charts-tx-unavailable">
              {txUnavailableCopy(effective)}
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
            <CardTitle>{t('charts.card.txPerDay')}</CardTitle>
            <span className={sourceLabel}>{txSamplingLabel(snapshot)}</span>
          </div>
        </CardHeader>
        <CardContent>
          <DayChart
            gridDayStarts={snapshot.gridDayStarts}
            mode="bars"
            series={[{ values: txSeries, tone: 'primary' }]}
            formatValue={compactTick}
            ariaLabel={t('charts.tx.chartAria')}
          />
          <p className={summaryRow}>
            {txMean !== null
              ? t('charts.tx.summaryAvg', { count: formatNumber(Math.round(txMean)) })
              : '—'}
          </p>
          {thinDays > 0 && (
            <p className={caveat}>
              {t('charts.tx.thinDays', {
                thin: thinDays,
                total: snapshot.txPerDay.length,
                samples: snapshot.txSamplesPerDay,
              })}
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function ChartsPage() {
  useLocale();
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
          title={t('charts.title', { chain: getChainName(currentChainId) })}
          chainInfo={t('charts.chainInfo', { id: currentChainId })}
        />

        <p className={samplingNote}>{t('charts.samplingNote')}</p>

        <PageCoverageBadge routePath="/chain/:chainId/charts" />

        <ChartsBody chainId={currentChainId} />
      </PageContainer>
    </>
  );
}

function ChartsBody({ chainId }: { chainId: number }) {
  useLocale();
  const feed = useChartStats(chainId);

  const own = ownResult(feed.data, { chainId });

  if (own === undefined && feed.loading) {
    return (
      <div className={cardsGrid}>
        <ChartSkeletonCard title={t('charts.card.blocksPerDay')} />
        <ChartSkeletonCard title={t('charts.card.blockTime')} />
        <ChartSkeletonCard title={t('charts.card.gasUsed')} />
        <ChartSkeletonCard title={t('charts.card.gasPrices')} />
        <ChartSkeletonCard title={t('charts.card.txPerDay')} />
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
            <CardTitle>{t('charts.card.charts')}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className={unavailableStyle}>{pageUnavailableCopy(reason)}</div>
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
  useLocale();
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
          {tPlural('charts.daysNote', snapshot.blocksPerDay.length, {
            window: CHART_DAY_COUNT,
          })}
        </p>
      )}
      <div className={cardsGrid}>
        <div data-testid="charts-blocks-day">
          <Card>
            <CardHeader>
              <div className={headerRow}>
                <CardTitle>{t('charts.card.blocksPerDay')}</CardTitle>
                <span className={sourceLabel}>{t('charts.label.blocksPerDay')}</span>
              </div>
            </CardHeader>
            <CardContent>
              <DayChart
                gridDayStarts={grid}
                mode="bars"
                series={[{ values: blocksSeries, tone: 'primary' }]}
                formatValue={compactTick}
                ariaLabel={t('charts.blocks.chartAria')}
              />
              <p className={summaryRow}>
                {blocksMean !== null
                  ? t('charts.blocks.summaryAvg', {
                      count: formatNumber(Math.round(blocksMean)),
                    })
                  : '—'}
              </p>
            </CardContent>
          </Card>
        </div>

        <div data-testid="charts-block-time">
          <Card>
            <CardHeader>
              <div className={headerRow}>
                <CardTitle>{t('charts.card.blockTime')}</CardTitle>
                <span className={sourceLabel}>{t('charts.label.blockTime')}</span>
              </div>
            </CardHeader>
            <CardContent>
              <DayChart
                gridDayStarts={grid}
                mode="lines"
                series={[{ values: blockTimeSeries, tone: 'primary' }]}
                formatValue={value => t('charts.blockTime.tick', { value: value.toFixed(1) })}
                ariaLabel={t('charts.blockTime.chartAria')}
              />
              <p className={summaryRow}>
                {blockTimeMean !== null
                  ? t('charts.blockTime.summaryAvg', { value: blockTimeMean.toFixed(2) })
                  : '—'}
              </p>
            </CardContent>
          </Card>
        </div>

        <div data-testid="charts-gas-used">
          <Card>
            <CardHeader>
              <div className={headerRow}>
                <CardTitle>{t('charts.card.gasUsed')}</CardTitle>
                <span className={sourceLabel}>{t('charts.label.gasUsed')}</span>
              </div>
            </CardHeader>
            <CardContent>
              <DayChart
                gridDayStarts={grid}
                mode="bars"
                series={[{ values: gasUsedSeries, tone: 'primary' }]}
                formatValue={compactTick}
                ariaLabel={t('charts.gasUsed.chartAria')}
              />
              <p className={summaryRow}>
                {gasUsedMean !== null
                  ? t('charts.gasUsed.summaryAvg', {
                      count: formatNumber(Math.round(gasUsedMean)),
                    })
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
