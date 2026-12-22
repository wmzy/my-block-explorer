import { describe, it, expect } from 'vitest';
import { getAddress } from 'viem';
import { checkAddressValidity } from '@/util/addressValidity';

describe('checkAddressValidity', () => {
  const lower = '0x1234567890abcdef1234567890abcdef12345678';
  const checksummed = getAddress(lower);

  it('rejects a malformed shape as the format tier', () => {
    expect(checkAddressValidity(`0xGG${'11'.repeat(19)}`)).toEqual({
      valid: false,
      tier: 'format',
    });
    expect(checkAddressValidity('0x123')).toEqual({ valid: false, tier: 'format' });
    expect(checkAddressValidity('1234567890abcdef1234567890abcdef12345678')).toEqual({
      valid: false,
      tier: 'format',
    });
    expect(checkAddressValidity('')).toEqual({ valid: false, tier: 'format' });
  });

  it('rejects a mixed-case address that disagrees with its EIP-55 checksum', () => {
    let bad = '';
    for (let i = 2; i < checksummed.length; i++) {
      if (/[a-f]/.test(checksummed[i])) {
        bad = lower.slice(0, i) + lower[i].toUpperCase() + lower.slice(i + 1);
        break;
      }
    }
    expect(bad).not.toBe('');
    expect(bad).not.toBe(checksummed);
    expect(checkAddressValidity(bad)).toEqual({ valid: false, tier: 'checksum' });
  });

  it('accepts the all-lowercase form (checksum-less convention)', () => {
    expect(checkAddressValidity(lower)).toEqual({ valid: true });
  });

  it('accepts a correct EIP-55 checksum', () => {
    expect(checkAddressValidity(checksummed)).toEqual({ valid: true });
  });

  it('accepts the all-uppercase form (checksum-less convention, server parity)', () => {
    expect(checkAddressValidity(`0x${lower.slice(2).toUpperCase()}`)).toEqual({
      valid: true,
    });
  });
});
