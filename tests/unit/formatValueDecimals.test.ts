import { describe, it, expect } from 'vitest';

import { formatGasString, formatValue } from '@/util/format';

const ONE = 10n ** 18n;

describe('formatValue default (18 decimals) stays byte-identical', () => {
  it('renders zero exactly', () => {
    expect(formatValue(0n, 'ETH')).toBe('0 ETH');
  });

  it('renders whole units at 4 decimals', () => {
    expect(formatValue(2n * ONE, 'ETH')).toBe('2.0000 ETH');
    expect(formatValue(1234500000000000000n, 'ETH')).toBe('1.2345 ETH');
  });

  it('floors the whole sub-floor band, including the half-up boundary', () => {
    expect(formatValue(99999999999999n, 'ETH')).toBe('<0.0001 ETH');
    expect(formatValue(5n * 10n ** 13n, 'ETH')).toBe('<0.0001 ETH');
  });

  it('renders the floor unit itself as 0.0001', () => {
    expect(formatValue(10n ** 14n, 'ETH')).toBe('0.0001 ETH');
  });
});

describe('formatValue over the chain’s own native decimals', () => {
  it('formats a 6-decimal token amount at 4 displayed decimals', () => {
    expect(formatValue(1_000_000n, 'TT', 6)).toBe('1.0000 TT');
  });

  it('floors sub-floor dust at 6 decimals (below 100 base units)', () => {
    expect(formatValue(99n, 'TT', 6)).toBe('<0.0001 TT');
  });

  it('renders the 6-decimal floor unit as 0.0001', () => {
    expect(formatValue(100n, 'TT', 6)).toBe('0.0001 TT');
  });

  it('renders 0-decimal currencies without an exponent blow-up', () => {
    expect(formatValue(1n, 'ZERO', 0)).toBe('1.0000 ZERO');
    expect(formatValue(0n, 'ZERO', 0)).toBe('0 ZERO');
    expect(formatValue(1n, 'ZERO', 0)).not.toContain('<');
  });

  it('falls back to the raw wei integer for invalid decimals', () => {
    expect(formatValue(123n, 'X', -1)).toBe('123 X');
    expect(formatValue(123n, 'X', 4.5)).toBe('123 X');
  });

  it('keeps 18-decimal rendering identical when decimals is passed explicitly', () => {
    expect(formatValue(2n * ONE, 'ETH', 18)).toBe('2.0000 ETH');
    expect(formatValue(99999999999999n, 'ETH', 18)).toBe('<0.0001 ETH');
  });
});

describe('formatGasString', () => {
  it('groups a decimal gas string exactly, precision-safe', () => {
    expect(formatGasString('21000')).toBe('21,000');
    expect(formatGasString('0')).toBe('0');
    expect(formatGasString('9007199254740993')).toBe('9,007,199,254,740,993');
  });

  it('returns a non-numeric string verbatim (renderer intent, not an error)', () => {
    expect(formatGasString('abc')).toBe('abc');
    expect(formatGasString('')).toBe('0');
    expect(formatGasString('0x1a')).toBe('26');
  });
});
