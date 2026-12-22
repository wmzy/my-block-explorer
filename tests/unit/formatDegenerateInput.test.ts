import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  formatDateTime,
  formatDuration,
  formatFileSize,
  formatPercentage,
  formatRelativeTime,
} from '@/util/format';

afterEach(() => {
  vi.useRealTimers();
});

describe('degenerate input renders a placeholder, never NaN/Invalid', () => {
  it('formatRelativeTime refuses to print "Invalid Date"', () => {
    expect(formatRelativeTime('not-a-date')).toBe('—');
    expect(formatRelativeTime('')).toBe('—');
    expect(formatRelativeTime(NaN)).toBe('—');
    expect(formatRelativeTime(new Date('nope'))).toBe('—');
  });

  it('formatRelativeTime still formats real timestamps', () => {
    const now = new Date('2026-10-01T12:00:00.000Z');
    vi.useFakeTimers();
    vi.setSystemTime(now);

    expect(formatRelativeTime('2026-10-01T11:59:30.000Z')).toBe('just now');
    expect(formatRelativeTime('2026-10-01T11:30:00.000Z')).toBe('30 min ago');
    expect(formatRelativeTime('2026-10-01T09:00:00.000Z')).toBe('3 hours ago');
    expect(formatRelativeTime('2026-09-29T12:00:00.000Z')).toBe('2 days ago');
    expect(formatRelativeTime('2026-10-01T13:30:00.000Z')).toBe('in 1h 30m');
  });

  it('formatFileSize degrades a negative or NaN byte count', () => {
    expect(formatFileSize(0)).toBe('0 Bytes');
    expect(formatFileSize(1024)).toBe('1 KB');
    expect(formatFileSize(-1)).toBe('—');
    expect(formatFileSize(NaN)).toBe('—');
  });

  it('formatDuration degrades a negative or NaN duration', () => {
    expect(formatDuration(45)).toBe('45s');
    expect(formatDuration(90)).toBe('1m 30s');
    expect(formatDuration(-5)).toBe('—');
    expect(formatDuration(NaN)).toBe('—');
  });

  it('formatPercentage degrades a non-finite ratio', () => {
    expect(formatPercentage(12.345)).toBe('12.35%');
    expect(formatPercentage(NaN)).toBe('—');
    expect(formatPercentage(Infinity)).toBe('—');
  });

  it('formatDateTime refuses to print "Invalid Date"', () => {
    expect(formatDateTime(null)).toBe('—');
    expect(formatDateTime(undefined)).toBe('—');
    expect(formatDateTime('')).toBe('—');
    expect(formatDateTime('not-a-date')).toBe('—');
    expect(formatDateTime(new Date('nope'))).toBe('—');
  });

  it('formatDateTime renders one pinned en-US shape for every input kind', () => {
    const iso = '2026-11-09T14:03:05.000Z';
    const expected = new Date(iso).toLocaleString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });

    expect(formatDateTime(iso)).toBe(expected);
    expect(formatDateTime(new Date(iso).getTime())).toBe(expected);
    expect(formatDateTime(new Date(iso))).toBe(expected);
    expect(expected).toMatch(/2026/);
  });
});
