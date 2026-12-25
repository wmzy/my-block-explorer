import { getLocale } from '@/i18n';

export type GappedSeries = ReadonlyArray<number | null>;

export function seriesExtent(series: readonly GappedSeries[]): { min: number; max: number } | null {
  let min: number | null = null;
  let max: number | null = null;
  for (const set of series) {
    for (const value of set) {
      if (value === null) continue;
      if (min === null || value < min) min = value;
      if (max === null || value > max) max = value;
    }
  }
  return min === null || max === null ? null : { min, max };
}

export function expandExtent(
  extent: { min: number; max: number },
  fraction = 0.05,
): { min: number; max: number } {
  const span = extent.max - extent.min;
  if (span <= 0) return extent;
  const pad = span * fraction;
  return { min: extent.min - pad, max: extent.max + pad };
}

export function lineYScaler(
  extent: { min: number; max: number },
  top: number,
  height: number,
): (value: number) => number {
  const span = extent.max - extent.min;
  return value => {
    const normalized = span > 0 ? (value - extent.min) / span : 0.5;
    const y = top + (1 - normalized) * height;
    return Math.min(top + height, Math.max(top, y));
  };
}

export function lineX(index: number, count: number, left: number, right: number): number {
  const denominator = Math.max(1, count - 1);
  return left + (index / denominator) * (right - left);
}

type ChartFrame = {
  width: number;
  height: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
};

export const frameWithPad = (width: number, height: number, pad = 8): ChartFrame => ({
  width,
  height,
  left: pad,
  right: width - pad,
  top: pad,
  bottom: height - pad,
});

export function buildLineSegments(
  series: GappedSeries,
  frame: ChartFrame,
  extent?: { min: number; max: number },
): string[] {
  const y = lineYScaler(extent ?? expandExtent(seriesExtent([series]) ?? { min: 0, max: 1 }), frame.top, frame.bottom - frame.top);
  const segments: string[] = [];
  let current: string[] = [];
  series.forEach((value, index) => {
    if (value === null) {
      if (current.length >= 2) segments.push(current.join(' '));
      current = [];
      return;
    }
    const x = lineX(index, series.length, frame.left, frame.right).toFixed(2);
    current.push(`${current.length === 0 ? 'M' : 'L'}${x},${y(value).toFixed(2)}`);
  });
  if (current.length >= 2) segments.push(current.join(' '));
  return segments;
}

export function linePoints(
  series: GappedSeries,
  frame: ChartFrame,
  extent?: { min: number; max: number },
): Array<{ x: number; y: number }> {
  const y = lineYScaler(extent ?? expandExtent(seriesExtent([series]) ?? { min: 0, max: 1 }), frame.top, frame.bottom - frame.top);
  const points: Array<{ x: number; y: number }> = [];
  series.forEach((value, index) => {
    if (value === null) return;
    points.push({ x: lineX(index, series.length, frame.left, frame.right), y: y(value) });
  });
  return points;
}

type BarRect = { x: number; y: number; w: number; h: number };

export function buildBars(
  series: GappedSeries,
  frame: ChartFrame,
  gapRatio = 0.25,
  minHeight = 1,
): Array<BarRect | null> {
  const extent = seriesExtent([series]);
  const max = extent === null ? 1 : Math.max(extent.max, 0);
  const plotHeight = frame.bottom - frame.top;
  const slot = (frame.right - frame.left) / Math.max(1, series.length);
  const barWidth = Math.max(1, slot * (1 - gapRatio));
  return series.map((value, index) => {
    if (value === null) return null;
    const ratio = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
    const barHeight = Math.max(minHeight, plotHeight * ratio);
    return {
      x: frame.left + slot * index + (slot - barWidth) / 2,
      y: frame.bottom - barHeight,
      w: barWidth,
      h: barHeight,
    };
  });
}

export function dayTickPositions(dayCount: number, maxTicks = 5): number[] {
  if (dayCount <= 0) return [];
  if (dayCount <= maxTicks) return Array.from({ length: dayCount }, (_, i) => i);
  const step = Math.ceil((dayCount - 1) / (maxTicks - 1));
  const ticks: number[] = [];
  for (let index = 0; index < dayCount - 1; index += step) ticks.push(index);
  ticks.push(dayCount - 1);
  return ticks;
}

export function formatDayTick(dayStart: number): string {
  return new Intl.DateTimeFormat(getLocale() === 'zh-CN' ? 'zh-CN' : 'en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(dayStart));
}
