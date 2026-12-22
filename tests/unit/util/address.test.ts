import { describe, expect, it } from 'vitest';
import { getAddress } from 'viem';
import { HEX_ADDRESS_RE, addressVerdict, codeVerdict, isAddressShape } from '@/util/address';

const LOWER = '0x5aaeb6053f3e94c9b9a09f33669495e3474963fe';
const CHECKSUMMED = getAddress(LOWER);

function flipChecksumLetter(base: string): string {
  for (let i = 2; i < base.length; i++) {
    if (/[a-f]/.test(base[i])) {
      return base.slice(0, i) + base[i].toUpperCase() + base.slice(i + 1);
    }
  }
  throw new Error('fixture has no lowercase body letter to flip');
}

describe('isAddressShape', () => {
  it('accepts any 0x + 40-hex casing and rejects everything else', () => {
    expect(isAddressShape(LOWER)).toBe(true);
    expect(isAddressShape(CHECKSUMMED)).toBe(true);
    expect(isAddressShape(`0x${LOWER.slice(2).toUpperCase()}`)).toBe(true);
    expect(isAddressShape('0x123')).toBe(false);
    expect(isAddressShape(`0x${'ab'.repeat(21)}`)).toBe(false);
    expect(isAddressShape(LOWER.slice(2))).toBe(false);
    expect(isAddressShape('')).toBe(false);
    expect(isAddressShape(`${LOWER}0`)).toBe(false);
  });

  it('is the exported regex applied', () => {
    expect(isAddressShape('0xZZ')).toBe(HEX_ADDRESS_RE.test('0xZZ'));
  });
});

describe('addressVerdict', () => {
  it('returns invalid-shape for non-hex, wrong-length and unprefixed input', () => {
    expect(addressVerdict('')).toEqual({ tier: 'invalid-shape' });
    expect(addressVerdict('0x123')).toEqual({ tier: 'invalid-shape' });
    expect(addressVerdict('0x12345678901234567890123456789012345678901')).toEqual({ tier: 'invalid-shape' });
    expect(addressVerdict('1234567890abcdef1234567890abcdef12345678')).toEqual({ tier: 'invalid-shape' });
    expect(addressVerdict(`0xG${'11'.repeat(19)}1`)).toEqual({ tier: 'invalid-shape' });
  });

  it('returns invalid-checksum with the retry form when a mixed-case body disagrees with EIP-55', () => {
    const bad = flipChecksumLetter(CHECKSUMMED);
    expect(bad).not.toBe(CHECKSUMMED);
    expect(addressVerdict(bad)).toEqual({
      tier: 'invalid-checksum',
      checksummed: CHECKSUMMED,
    });
  });

  it('accepts the all-lowercase form (checksum-less convention) and canonicalizes it', () => {
    const verdict = addressVerdict(LOWER);
    expect(verdict).toEqual({ tier: 'valid', checksummed: CHECKSUMMED });
  });

  it('accepts the all-uppercase form (checksum-less convention) and canonicalizes it', () => {
    const upper = `0x${LOWER.slice(2).toUpperCase()}`;
    const verdict = addressVerdict(upper);
    expect(verdict.tier).toBe('valid');
    if (verdict.tier !== 'valid') return;
    expect(verdict.checksummed).toBe(CHECKSUMMED);
  });

  it('accepts a correct EIP-55 checksum verbatim', () => {
    expect(addressVerdict(CHECKSUMMED)).toEqual({ tier: 'valid', checksummed: CHECKSUMMED });
  });

  it('never throws — getAddress only runs behind the shape gate', () => {
    expect(() => addressVerdict('not-an-address')).not.toThrow();
    expect(addressVerdict('not-an-address').tier).toBe('invalid-shape');
    expect(addressVerdict('0x0000000000000000000000000000000000000000').tier).toBe('valid');
  });
});

describe('codeVerdict — the single home for the raw-code predicate', () => {
  const DELEGATE = 'ab'.repeat(20);
  const DESIGNATOR = `0xef0100${DELEGATE}`;

  it('empty / 0x reads are EOAs', () => {
    expect(codeVerdict(undefined)).toBe('eoa');
    expect(codeVerdict(null)).toBe('eoa');
    expect(codeVerdict('')).toBe('eoa');
    expect(codeVerdict('0x')).toBe('eoa');
  });

  it('an exact-length 0xef0100 designator is delegated, case-insensitive', () => {
    expect(codeVerdict(DESIGNATOR)).toBe('delegated');
    expect(codeVerdict(DESIGNATOR.toUpperCase())).toBe('delegated');
  });

  it('a truncated designator is NOT delegated (exact length guards garbled reads)', () => {
    expect(codeVerdict(DESIGNATOR.slice(0, -2))).toBe('contract');
    expect(codeVerdict('0xef0100')).toBe('contract');
  });

  it('deployed bytecode is a contract; !== \'eoa\' preserves the old predicate', () => {
    expect(codeVerdict('0x6080604052')).toBe('contract');
    expect(codeVerdict('0x6080') !== 'eoa').toBe(true);
    expect(codeVerdict('0x') !== 'eoa').toBe(false);
  });
});
