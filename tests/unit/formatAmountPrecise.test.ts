import { describe, expect, it } from 'vitest';

import { formatAmountPrecise, formatValuePrecise } from '@/util/format';

describe('formatAmountPrecise', () => {
  it('keeps the usual 4 decimals from the floor upward', () => {
    expect(formatAmountPrecise(0n, 18)).toBe('0');
    expect(formatAmountPrecise(10n ** 14n, 18)).toBe('0.0001');
    expect(formatAmountPrecise(10n ** 18n, 18)).toBe('1.0000');
    expect(formatAmountPrecise(10000000000000001n, 18)).toBe('0.0100');
    expect(formatAmountPrecise(103870000n, 6)).toBe('103.8700');
  });

  it('keeps three significant digits below the floor', () => {
    expect(formatAmountPrecise(34529280324448n, 18)).toBe('0.0000345');
    expect(formatAmountPrecise(339495n, 18)).toBe('0.000000000000339');
    expect(formatAmountPrecise(1500n, 18)).toBe('0.0000000000000015');
    expect(formatAmountPrecise(5n, 18)).toBe('0.000000000000000005');
    expect(formatAmountPrecise(99n, 6)).toBe('0.000099');
    expect(formatAmountPrecise(99n, 8)).toBe('0.00000099');
  });

  it('rounds half up and carries into the standard floor', () => {
    expect(formatAmountPrecise(12354999999999n, 18)).toBe('0.0000124');
    expect(formatAmountPrecise(12344999999999n, 18)).toBe('0.0000123');
    expect(formatAmountPrecise(99999999999999n, 18)).toBe('0.0001');
    expect(formatAmountPrecise(99994999999999n, 18)).toBe('0.0001');
  });

  it('handles tokens with fewer than four decimals', () => {
    expect(formatAmountPrecise(7n, 0)).toBe('7.0000');
    expect(formatAmountPrecise(7n, 2)).toBe('0.0700');
  });

  it('formatValuePrecise appends the symbol', () => {
    expect(formatValuePrecise(34529280324448n, 'ETH')).toBe('0.0000345 ETH');
    expect(formatValuePrecise(0n, 'ETH', 18)).toBe('0 ETH');
  });
});
