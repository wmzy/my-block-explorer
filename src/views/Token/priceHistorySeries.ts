import type { GappedSeries } from '@/views/Charts/chartSvg';
import type { PricePoint } from '@/services/prices';

const SECONDS_PER_DAY = 86_400;

export function toDailyGappedSeries(
  points: readonly PricePoint[],
  startEpochSeconds: number,
  windowDays: number,
): GappedSeries {
  const firstDay = Math.floor(startEpochSeconds / SECONDS_PER_DAY);
  const values: Array<number | null> = Array.from({ length: windowDays + 1 }, () => null);
  for (const point of points) {
    const index = Math.floor(point.timestamp / SECONDS_PER_DAY) - firstDay;
    if (index < 0 || index >= values.length) continue;
    values[index] = point.price;
  }
  return values;
}
