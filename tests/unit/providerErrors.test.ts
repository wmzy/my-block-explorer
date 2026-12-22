import { describe, it, expect } from 'vitest';
import { isShrinkableProviderError } from '@/util/providerErrors';

describe('isShrinkableProviderError', () => {
  it('matches provider range-cap and throttle shapes', () => {
    const shrinkable = [
      'Limit exceeded: block range too large for this provider',
      '429 Too Many Requests',
      'rate limit reached',
      'query exceeds 10k results limit',
      'request timeout after 30000ms',
      'connect ECONNREFUSED',
      'socket hang up',
      'fetch failed',
      'ECONNRESET',
      'network error while fetching',
    ];
    for (const message of shrinkable) {
      expect(isShrinkableProviderError(new Error(message)), message).toBe(true);
    }
  });

  it('does not match permanent or execution-level errors', () => {
    const notShrinkable = [
      'execution reverted',
      'historical state not available',
      'missing trie node',
      'invalid address checksum',
      'the method eth_getLogs does not exist/is not available',
    ];
    for (const message of notShrinkable) {
      expect(isShrinkableProviderError(new Error(message)), message).toBe(false);
    }
  });

  it('classifies non-Error values by their string form', () => {
    expect(isShrinkableProviderError('upstream 429')).toBe(true);
    expect(isShrinkableProviderError('execution reverted')).toBe(false);
    expect(isShrinkableProviderError(null)).toBe(false);
  });

  it('is case-insensitive', () => {
    expect(isShrinkableProviderError(new Error('Rate Limit Exceeded'))).toBe(true);
    expect(isShrinkableProviderError(new Error('Request Timed Out'))).toBe(true);
  });
});
