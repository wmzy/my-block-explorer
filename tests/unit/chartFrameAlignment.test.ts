import { describe, it, expect } from 'vitest';

import {
  buildBars,
  buildLineSegments,
  expandExtent,
  linePoints,
  lineX,
  lineYScaler,
  seriesExtent,
} from '@/views/Charts/chartSvg';

const VIEW_WIDTH = 640;
const VIEW_HEIGHT = 216;
const PLOT_LEFT = 46;
const PLOT_RIGHT = 8;
const PLOT_TOP = 8;
const PLOT_BOTTOM = 30;
const PLOT_RIGHT_EDGE = VIEW_WIDTH - PLOT_RIGHT;
const PLOT_BOTTOM_EDGE = VIEW_HEIGHT - PLOT_BOTTOM;

const days = 10;
const series = [1, 4, 9, 16, 25, 36, 49, 64, 81, 100];

const parseSegment = (d: string): Array<[number, number]> =>
  d.split(' ')
    .filter(Boolean)
    .map(command => command.slice(1).split(',').map(Number) as [number, number]);

describe('chart marks live inside the frame the axis is drawn in', () => {
  it('draws every line point between the y gridlines, not below the frame', () => {
    const points = linePoints(series, {
      width: VIEW_WIDTH,
      height: VIEW_HEIGHT,
      left: PLOT_LEFT,
      right: PLOT_RIGHT_EDGE,
      top: PLOT_TOP,
      bottom: PLOT_BOTTOM_EDGE,
    });

    for (const point of points) {
      expect(point.y).toBeGreaterThanOrEqual(PLOT_TOP);
      expect(point.y).toBeLessThanOrEqual(PLOT_BOTTOM_EDGE);
      expect(point.x).toBeGreaterThanOrEqual(PLOT_LEFT);
      expect(point.x).toBeLessThanOrEqual(PLOT_RIGHT_EDGE);
    }
  });

  it('puts a gridline y exactly where the series would plot that value', () => {
    const frame = {
      width: VIEW_WIDTH,
      height: VIEW_HEIGHT,
      left: PLOT_LEFT,
      right: PLOT_RIGHT_EDGE,
      top: PLOT_TOP,
      bottom: PLOT_BOTTOM_EDGE,
    };
    const extent = expandExtent(seriesExtent([series])!);
    const viewGridlineY = (value: number): number => {
      const span = extent.max - extent.min;
      const normalized = span > 0 ? (value - extent.min) / span : 0.5;
      return PLOT_TOP + (1 - normalized) * (PLOT_BOTTOM_EDGE - PLOT_TOP);
    };
    const markY = lineYScaler(extent, frame.top, frame.bottom - frame.top);

    for (const tick of [extent.max, (extent.max + extent.min) / 2, extent.min]) {
      expect(markY(tick)).toBeCloseTo(viewGridlineY(tick), 6);
    }
    expect(markY(extent.max)).toBeCloseTo(PLOT_TOP, 6);
    expect(markY(extent.min)).toBeCloseTo(PLOT_BOTTOM_EDGE, 6);
  });

  it('spans the x axis exactly from the first day to the last', () => {
    const first = lineX(0, days, PLOT_LEFT, PLOT_RIGHT_EDGE);
    const last = lineX(days - 1, days, PLOT_LEFT, PLOT_RIGHT_EDGE);

    expect(first).toBeCloseTo(PLOT_LEFT, 6);
    expect(last).toBeCloseTo(PLOT_RIGHT_EDGE, 6);
  });

  it('keeps line segments inside the same frame as the point markers', () => {
    const frame = {
      width: VIEW_WIDTH,
      height: VIEW_HEIGHT,
      left: PLOT_LEFT,
      right: PLOT_RIGHT_EDGE,
      top: PLOT_TOP,
      bottom: PLOT_BOTTOM_EDGE,
    };
    const segments = buildLineSegments(series, frame);
    const points = linePoints(series, frame);

    expect(segments).toHaveLength(1);
    const segmentPoints = parseSegment(segments[0]);
    expect(segmentPoints).toHaveLength(days);
    for (let i = 0; i < days; i += 1) {
      expect(segmentPoints[i][0]).toBeCloseTo(points[i].x, 2);
      expect(segmentPoints[i][1]).toBeCloseTo(points[i].y, 2);
    }
  });

  it('anchors bars on the zero baseline at the frame bottom', () => {
    const bars = buildBars([0, 50, 100], {
      width: VIEW_WIDTH,
      height: VIEW_HEIGHT,
      left: PLOT_LEFT,
      right: PLOT_RIGHT_EDGE,
      top: PLOT_TOP,
      bottom: PLOT_BOTTOM_EDGE,
    });

    expect(bars[0]!.y + bars[0]!.h).toBeCloseTo(PLOT_BOTTOM_EDGE, 6);
    expect(bars[2]!.y).toBeCloseTo(PLOT_TOP, 6);
    for (const bar of bars) {
      expect(bar).not.toBeNull();
      expect(bar!.x).toBeGreaterThanOrEqual(PLOT_LEFT);
      expect(bar!.x + bar!.w).toBeLessThanOrEqual(PLOT_RIGHT_EDGE);
    }
  });

  it('keeps a gap empty in bars and breaks the line there', () => {
    const gapped = [10, null, 30];
    const frame = {
      width: VIEW_WIDTH,
      height: VIEW_HEIGHT,
      left: PLOT_LEFT,
      right: PLOT_RIGHT_EDGE,
      top: PLOT_TOP,
      bottom: PLOT_BOTTOM_EDGE,
    };

    expect(buildBars(gapped, frame)[1]).toBeNull();
    expect(buildLineSegments(gapped, frame)).toHaveLength(0);
    expect(linePoints(gapped, frame)).toHaveLength(2);
  });
});
