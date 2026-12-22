import { describe, it, expect, vi } from 'vitest';
import { createRetryableRpcCall, isRetryableError } from '@/util/errorHandler';
import { analyzeRpcError } from '@/util/rpcErrorHandler';

const CONTEXT = { blockNumber: 100, contractAddress: '0xabc', rpcUrl: 'http://rpc', chainId: 1 };

const transientMessages = [
  '429 Too Many Requests',
  'Request failed with status 503 Service Unavailable',
  'The operation timed out (timeout exceeded)',
  'Rate limit exceeded for this endpoint',
];

describe('retryable classification agrees between predicate and analysis', () => {
  it.each(transientMessages)('classifies %j as retryable in BOTH modules', message => {
    const error = new Error(message);

    expect(analyzeRpcError(error, CONTEXT).retryable).toBe(true);
    expect(isRetryableError(error)).toBe(true);
  });

  it('retries a rate-limited read inside createRetryableRpcCall (was final before unification)', async () => {
    const rpcFn = vi
      .fn()
      .mockRejectedValueOnce(new Error('429 Too Many Requests'))
      .mockResolvedValue('block');

    const retryable = createRetryableRpcCall(rpcFn, 1);

    await expect(retryable()).resolves.toBe('block');
    expect(rpcFn).toHaveBeenCalledTimes(2);
  });

  it('keeps a permanent 4xx-shaped failure final in BOTH modules', () => {
    const error = new Error('Invalid parameters: execution reverted');

    expect(analyzeRpcError(error, CONTEXT).retryable).toBe(true);
    expect(isRetryableError(error)).toBe(false);
  });
});
