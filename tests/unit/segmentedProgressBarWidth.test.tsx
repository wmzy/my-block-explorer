import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { SegmentedProgressBar, type Segment } from '@/components/ui/SegmentedProgressBar';

const segment = (over: Partial<Segment> & { rangeId: number; fromBlock: number; toBlock: number }): Segment => ({
  currentBlock: null,
  status: 'completed',
  progress: 100,
  ...over,
});

const widths = (): string[] => {
  const tracks = document.querySelectorAll<HTMLElement>('[data-tooltip]');
  return Array.from(tracks).map(el => el.style.width);
};

describe('SegmentedProgressBar — inclusive block bounds', () => {
  it('gives a single-block range a real width instead of 0%', () => {
    render(
      <SegmentedProgressBar
        segments={[
          segment({ rangeId: 1, fromBlock: 100, toBlock: 100 }),
          segment({ rangeId: 2, fromBlock: 200, toBlock: 300 }),
        ]}
      />,
    );

    const [first, second] = widths();
    expect(first).not.toBe('0%');
    expect(Number.parseFloat(first)).toBeGreaterThan(0);
    expect(Number.parseFloat(second)).toBeCloseTo(100 - Number.parseFloat(first), 6);
  });

  it('renders a non-empty track when every range is a single block', () => {
    render(
      <SegmentedProgressBar
        segments={[
          segment({ rangeId: 1, fromBlock: 100, toBlock: 100 }),
          segment({ rangeId: 2, fromBlock: 200, toBlock: 200 }),
        ]}
      />,
    );
    const [first, second] = widths();
    expect(first).toBe('50%');
    expect(second).toBe('50%');
  });

  it('fills the track for a single-block range that is complete', () => {
    render(
      <SegmentedProgressBar
        segments={[segment({ rangeId: 1, fromBlock: 42, toBlock: 42, currentBlock: 42 })]}
      />,
    );
    expect(widths()).toEqual(['100%']);
  });

  it('weights segments by their true inclusive block counts', () => {
    render(
      <SegmentedProgressBar
        segments={[
          segment({ rangeId: 1, fromBlock: 0, toBlock: 999 }),
          segment({ rangeId: 2, fromBlock: 1000, toBlock: 3999 }),
        ]}
      />,
    );
    expect(widths()).toEqual(['25%', '75%']);
  });

  it('handles the genesis range (block 0) inclusively', () => {
    render(
      <SegmentedProgressBar
        segments={[
          segment({ rangeId: 1, fromBlock: 0, toBlock: 999 }),
          segment({ rangeId: 2, fromBlock: 1000, toBlock: 1999 }),
        ]}
      />,
    );
    expect(widths()).toEqual(['50%', '50%']);
  });

  it('still reports every range in the tooltip and legend', () => {
    render(
      <SegmentedProgressBar
        segments={[segment({ rangeId: 1, fromBlock: 100, toBlock: 100 })]}
      />,
    );
    const track = document.querySelector<HTMLElement>('[data-tooltip]');
    expect(track?.dataset.tooltip).toBe('100 - 100 (Completed)');
    expect(screen.getByText('Completed')).toBeDefined();
  });
});
