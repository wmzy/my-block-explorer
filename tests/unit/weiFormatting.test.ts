import { describe, it, expect } from 'vitest';
import {
  cellText,
  formatAddress,
  formatBigInt,
  formatFixedDecimals,
  formatHash,
  formatNativeDisplay,
  formatRawUnits,
  formatTokenAmount,
  formatValue,
  truncateMiddle,
} from '@/util/format';
import { formatValueByUnit } from '@/util/units';

const ONE_ETH = 10n ** 18n;

describe('exact wei/token formatting', () => {
  it('keeps amounts 1 base unit apart distinct at 1e16 units', () => {
    const a = formatTokenAmount(10000000000000001n, 0);
    const b = formatTokenAmount(10000000000000000n, 0);

    expect(a).not.toBe(b);
    expect(a).toBe('10000000000000001.0000');
    expect(b).toBe('10000000000000000.0000');
  });

  it('never emits exponential notation for a 1e21-unit token', () => {
    const shown = formatTokenAmount(10n ** 21n, 0);

    expect(shown).not.toContain('e+');
    expect(shown).toBe('1000000000000000000000.0000');
  });

  it('renders a nonzero dust amount as the floor, not an exact zero', () => {
    const shown = formatTokenAmount(400000000n, 18, 6);

    expect(shown).not.toBe('0.000000');
    expect(shown).toBe('<0.000001');
  });

  it('renders 1 wei of an 18-decimal token as a nonzero floor', () => {
    expect(formatTokenAmount(1n, 18)).toBe('<0.0001');
  });

  it('keeps ordinary amounts byte-identical to the old float path', () => {
    expect(formatTokenAmount(1234500000000000000n, 18)).toBe('1.2345');
    expect(formatValue(2n * ONE_ETH, 'ETH')).toBe('2.0000 ETH');
    expect(formatValue(0n, 'ETH')).toBe('0 ETH');
    expect(formatValue(99999999999999n, 'ETH')).toBe('<0.0001 ETH');
  });

  it('rounds half up at the last displayed digit', () => {
    expect(formatTokenAmount(500n, 7)).toBe('0.0001');
    expect(formatTokenAmount(499n, 7)).toBe('<0.0001');
  });

  it('handles decimals below the displayed precision without throwing', () => {
    expect(formatTokenAmount(7n, 0, 2)).toBe('7.00');
  });

  it('native unit rows keep exactness and the dust floor', () => {
    const chain = { decimals: 18, symbol: 'ETH' };

    const big = 10n ** 34n;
    const shown = formatValueByUnit(big, chain, 'native').text;
    const shownPlus = formatValueByUnit(big + 1n, chain, 'native').text;
    expect(shown).not.toContain('e+');
    expect(shown).toBe('10000000000000000.0000 ETH');
    expect(shownPlus).toBe(shown);
    expect(formatValueByUnit(10000n, chain, 'native').text).toBe('<0.0001 ETH');
    expect(formatValueByUnit(2n * ONE_ETH, chain, 'native').text).toBe('2.0000 ETH');
    expect(formatValueByUnit(12345678901n, chain, 'gwei').text).toBe('12 gwei');
    expect(formatValueByUnit(12345678901n, chain, 'wei').text).toBe('12,345,678,901 wei');
  });
});

describe('formatFixedDecimals precision guards', () => {
  it('renders zero displayed digits without a trailing dot', () => {
    expect(formatFixedDecimals(ONE_ETH, 18, 0)).toBe('1');
    expect(formatFixedDecimals(123456789n, 8, 0)).toBe('1');
  });
});

describe('truncateMiddle — the one truncation primitive', () => {
  const ADDR = '0x1234567890abcdef1234567890abcdef12345678';

  it('keeps a 8/6 budget byte-identical to the old list-cell slices', () => {
    expect(truncateMiddle(ADDR, 8, 6)).toBe(`${ADDR.slice(0, 8)}...${ADDR.slice(-6)}`);
  });

  it('returns the empty string for empty input (never a bare ellipsis)', () => {
    expect(truncateMiddle('', 8, 6)).toBe('');
  });

  it('returns short input unchanged — an ellipsis must shorten, not pad', () => {
    expect(truncateMiddle('0x1234', 8, 6)).toBe('0x1234');
    expect(truncateMiddle('0x12345678', 8, 6)).toBe('0x12345678');
  });

  it('pins the exact boundary: unchanged at lead+tail+3, cut at +4', () => {
    const at = 'a'.repeat(8 + 6 + 3);
    const past = 'a'.repeat(8 + 6 + 4);
    expect(truncateMiddle(at, 8, 6)).toBe(at);
    expect(truncateMiddle(past, 8, 6)).toBe('aaaaaaaa...aaaaaa');
  });

  it('backs formatAddress/formatHash with their own stronger guards', () => {
    expect(formatAddress(ADDR)).toBe(truncateMiddle(ADDR, 8, 6));
    expect(formatHash(`0x${'ab'.repeat(32)}`)).toBe('0xabababab...abababab');
  });
});

describe('formatBigInt — exact grouping without Number coercion', () => {
  it('groups realistic gas magnitudes like the old en-US toLocaleString', () => {
    expect(formatBigInt(0n)).toBe('0');
    expect(formatBigInt(30_000_000n)).toBe('30,000,000');
    expect(formatBigInt(1_234_567n)).toBe('1,234,567');
  });

  it('stays exact past 2^53, where Number(x) rounds', () => {
    const n = 2n ** 60n + 1n;
    expect(String(Number(n))).toBe(String(Number(2n ** 60n)));
    expect(formatBigInt(n)).toBe('1,152,921,504,606,846,977');
    expect(formatBigInt(10n ** 21n + 1n)).toBe('1,000,000,000,000,000,000,001');
  });

  it('groups negatives without a comma after the sign', () => {
    expect(formatBigInt(-1234567n)).toBe('-1,234,567');
  });
});

describe('formatNativeDisplay — decimals-generic native amounts', () => {
  it('trims the exact fraction (\'trim\', no symbol)', () => {
    expect(formatNativeDisplay(15n * 10n ** 17n, 18)).toBe('1.5');
    expect(formatNativeDisplay(1n, 18, { floor: false })).toBe('0.000000000000000001');
    expect(formatNativeDisplay(1_234_567n, 6, { floor: false })).toBe('1.234567');
    expect(formatNativeDisplay(5_000_000n, 6)).toBe('5');
  });

  it('renders the sub-floor cutoff only below 10^(decimals-4)', () => {
    expect(formatNativeDisplay(10n ** 14n, 18, { symbol: 'ETH' })).toBe('0.0001 ETH');
    expect(formatNativeDisplay(10n ** 14n - 1n, 18, { symbol: 'ETH' })).toBe('<0.0001 ETH');
    expect(formatNativeDisplay(1n, 6, { symbol: 'XTC' })).toBe('<0.0001 XTC');
    expect(formatNativeDisplay(1n, 18, { floor: false })).toBe('0.000000000000000001');
  });

  it('renders zero exactly and appends the optional symbol', () => {
    expect(formatNativeDisplay(0n, 18)).toBe('0');
    expect(formatNativeDisplay(0n, 18, { symbol: 'ETH' })).toBe('0 ETH');
  });

  it('keeps the summary-total contract (\'fixed4\' + grouped, truncating)', () => {
    expect(formatNativeDisplay(15n * 10n ** 17n, 18, { symbol: 'ETH', fraction: 'fixed4', grouped: true })).toBe('1.5000 ETH');
    expect(
      formatNativeDisplay(1_234_567_890_123_456_789_000n, 18, {
        symbol: 'ETH',
        fraction: 'fixed4',
        grouped: true,
      }),
    ).toBe('1,234.5678 ETH');
    expect(
      formatNativeDisplay(12_500_000n, 6, { symbol: 'POL', fraction: 'fixed4', grouped: true }),
    ).toBe('12.5000 POL');
  });

  it('keeps the tx-surface contract (\'round4\', half-up like formatValue)', () => {
    expect(formatNativeDisplay(15n * 10n ** 13n, 18, { symbol: 'ETH', fraction: 'round4' })).toBe(
      '0.0002 ETH',
    );
    expect(formatNativeDisplay(15n * 10n ** 17n, 18, { symbol: 'ETH', fraction: 'round4' })).toBe(
      '1.5000 ETH',
    );
  });
});

describe('cellText — the shared 8/6 cell truncation with fallback', () => {
  it('truncates like the old per-view addressCell one-liners', () => {
    expect(cellText('0x1234567890abcdef1234567890abcdef12345678')).toBe('0x123456...345678');
  });

  it('blank cells render the fallback (default N/A)', () => {
    expect(cellText('')).toBe('N/A');
    expect(cellText(null)).toBe('N/A');
    expect(cellText(undefined, '—')).toBe('—');
    expect(cellText('short', '—')).toBe('short');
  });
});

describe('formatRawUnits — raw base units to a human amount', () => {
  it('formats under the token own decimals (bigint and decimal-string wire form)', () => {
    expect(formatRawUnits(1_500_000n, 6)).toBe('1.5');
    expect(formatRawUnits('1500000', 6)).toBe('1.5');
    expect(formatRawUnits(10n ** 24n + 1n, 18)).toBe('1000000.000000000000000001');
  });

  it('keeps the raw base units when decimals is unknown (null OR undefined)', () => {
    expect(formatRawUnits(1_234_567n, null)).toBe('1234567');
    expect(formatRawUnits(1_234_567n, undefined)).toBe('1234567');
    expect(formatRawUnits('1234567', null)).toBe('1234567');
  });

  it('appends the symbol only when known — bare by design for some surfaces', () => {
    expect(formatRawUnits(1_500_000n, 6, 'USDT')).toBe('1.5 USDT');
    expect(formatRawUnits(1_500_000n, 6, null)).toBe('1.5');
    expect(formatRawUnits(1_500_000n, 6, undefined)).toBe('1.5');
    expect(formatRawUnits(1_500_000n, null, 'USDT')).toBe('1500000 USDT');
  });
});
