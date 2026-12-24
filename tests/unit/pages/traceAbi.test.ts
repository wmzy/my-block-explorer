import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseAbi, toFunctionSelector } from 'viem';

import { fetchContractAbi } from '@/services/contracts';
import { resolveProxyImplementation } from '@/views/Contract/resolveProxyImplementation';
import { readStoredCustomAbi } from '@/views/Contract/useStoredCustomAbi';
import { resolveTraceAbis, resetTraceAbiCacheForTests } from '@/views/Transactions/traceAbi';

vi.mock('@/services/contracts', () => ({ fetchContractAbi: vi.fn() }));
vi.mock('@/views/Contract/resolveProxyImplementation', () => ({
  resolveProxyImplementation: vi.fn(),
}));
vi.mock('@/views/Contract/useStoredCustomAbi', () => ({ readStoredCustomAbi: vi.fn() }));

const TOKEN = '0x2222222222222222222222222222222222222222';
const IMPL = '0x4444444444444444444444444444444444444444';
const MIXED = '0xAb5801a7D398351b8bE11C439e05C5B3259aeC9B';
const OTHER = '0x5555555555555555555555555555555555555555';
const FACET_A = '0x3000000000000000000000000000000000000001';
const FACET_B = '0x3000000000000000000000000000000000000002';
const TOKEN_LOWER = TOKEN.toLowerCase();

const tokenAbi = parseAbi([
  'function transfer(address to, uint256 amount) returns (bool)',
  'function balanceOf(address account) returns (uint256)',
]);
const otherAbi = parseAbi(['function mint(address to)']);
const burnAbi = parseAbi(['function burn(uint256 amount)']);
const transferSelector = toFunctionSelector(tokenAbi[0]);
const balanceSelector = toFunctionSelector(tokenAbi[1]);
const mintSelector = toFunctionSelector(otherAbi[0]);

const answer = (abi: unknown, label?: string) => ({
  abi: JSON.stringify(abi),
  verificationStatus: label,
});

const fetchAbi = vi.mocked(fetchContractAbi);
const resolveProxy = vi.mocked(resolveProxyImplementation);
const readCustom = vi.mocked(readStoredCustomAbi);

type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void };

const createDeferred = <T>(): Deferred<T> => {
  const slot: { resolve?: (value: T) => void } = {};
  const promise = new Promise<T>(resolve => {
    slot.resolve = resolve;
  });
  return { promise, resolve: value => slot.resolve?.(value) };
};

describe('resolveTraceAbis', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetTraceAbiCacheForTests();
    fetchAbi.mockResolvedValue(undefined);
    resolveProxy.mockResolvedValue(null);
    readCustom.mockReturnValue(null);
  });

  it('returns the verified candidate and skips the proxy probe when every selector is covered', async () => {
    fetchAbi.mockResolvedValue(answer(tokenAbi, 'full match'));

    const result = await resolveTraceAbis(1, [
      { address: TOKEN, selectors: [transferSelector, balanceSelector] },
    ]);

    expect(result.timedOut).toEqual([]);
    expect(result.resolved.get(TOKEN_LOWER)).toEqual([
      { abi: tokenAbi, kind: 'verified', label: 'full match' },
    ]);
    expect(fetchAbi).toHaveBeenCalledTimes(1);
    expect(fetchAbi).toHaveBeenCalledWith(1, TOKEN);
    expect(resolveProxy).not.toHaveBeenCalled();
    expect(readCustom).not.toHaveBeenCalled();
  });

  it('accepts an ABI array and reports unknown verification status', async () => {
    fetchAbi.mockResolvedValue({ abi: tokenAbi });

    const result = await resolveTraceAbis(1, [{ address: TOKEN, selectors: [transferSelector] }]);

    expect(result.resolved.get(TOKEN_LOWER)).toEqual([
      { abi: tokenAbi, kind: 'verified', label: 'unknown' },
    ]);
  });

  it('probes the proxy when a selector is missing from the verified ABI', async () => {
    fetchAbi.mockImplementation(async (_chainId, address) => {
      if (address === TOKEN) return answer(tokenAbi, 'full match');
      if (address === IMPL) return answer(otherAbi, 'partial match');
      return undefined;
    });
    resolveProxy.mockResolvedValue({
      kind: 'eip1967',
      implementation: IMPL,
      via: 'storage-slot',
    });

    const result = await resolveTraceAbis(1, [{ address: TOKEN, selectors: [mintSelector] }]);

    expect(result.resolved.get(TOKEN_LOWER)).toEqual([
      { abi: tokenAbi, kind: 'verified', label: 'full match' },
      { abi: otherAbi, kind: 'implementation', label: 'implementation 0x444444…444444' },
    ]);
    expect(resolveProxy).toHaveBeenCalledWith(1, TOKEN);
    expect(fetchAbi).toHaveBeenCalledTimes(2);
    expect(fetchAbi).toHaveBeenLastCalledWith(1, IMPL);
  });

  it('falls back to the implementation ABI when the contract has no ABI at all', async () => {
    fetchAbi.mockImplementation(async (_chainId, address) =>
      address === IMPL ? answer(otherAbi, 'full match') : undefined,
    );
    resolveProxy.mockResolvedValue({ kind: 'eip1167', implementation: IMPL, via: 'bytecode' });

    const result = await resolveTraceAbis(1, [{ address: TOKEN, selectors: [mintSelector] }]);

    expect(result.resolved.get(TOKEN_LOWER)).toEqual([
      { abi: otherAbi, kind: 'implementation', label: 'implementation 0x444444…444444' },
    ]);
    expect(readCustom).not.toHaveBeenCalled();
  });

  it('uses a stored custom ABI only when no verified or implementation ABI exists', async () => {
    readCustom.mockReturnValue(JSON.stringify(otherAbi));

    const result = await resolveTraceAbis(1, [{ address: TOKEN, selectors: [mintSelector] }]);

    expect(result.resolved.get(TOKEN_LOWER)).toEqual([
      { abi: otherAbi, kind: 'custom', label: 'custom ABI' },
    ]);
    expect(resolveProxy).toHaveBeenCalledWith(1, TOKEN);
    expect(readCustom).toHaveBeenCalledWith(1, TOKEN);
  });

  it('ignores stored values that are not a function-bearing ABI array', async () => {
    readCustom.mockReturnValue('{"not":"an abi"}');
    const notAnArray = await resolveTraceAbis(1, [{ address: TOKEN, selectors: [mintSelector] }]);
    expect(notAnArray.resolved.get(TOKEN_LOWER)).toEqual([]);

    resetTraceAbiCacheForTests();
    readCustom.mockReturnValue(JSON.stringify([{ type: 'event', name: 'Transfer', inputs: [] }]));
    const eventsOnly = await resolveTraceAbis(1, [{ address: TOKEN, selectors: [mintSelector] }]);
    expect(eventsOnly.resolved.get(TOKEN_LOWER)).toEqual([]);

    resetTraceAbiCacheForTests();
    readCustom.mockReturnValue('[null]');
    const nonObject = await resolveTraceAbis(1, [{ address: TOKEN, selectors: [mintSelector] }]);
    expect(nonObject.resolved.get(TOKEN_LOWER)).toEqual([]);
  });

  it('deduplicates targets by address and fetches once per address', async () => {
    fetchAbi.mockResolvedValue(answer(tokenAbi, 'full match'));

    const result = await resolveTraceAbis(1, [
      { address: MIXED, selectors: [transferSelector] },
      { address: MIXED.toLowerCase(), selectors: [transferSelector, balanceSelector] },
    ]);

    expect(fetchAbi).toHaveBeenCalledTimes(1);
    expect(fetchAbi).toHaveBeenCalledWith(1, MIXED.toLowerCase());
    expect(resolveProxy).not.toHaveBeenCalled();
    expect(result.resolved.get(MIXED.toLowerCase())).toHaveLength(1);
  });

  it('serves repeated lookups from the cache and still reports onResolved', async () => {
    fetchAbi.mockResolvedValue(answer(tokenAbi, 'full match'));
    const first = await resolveTraceAbis(1, [{ address: TOKEN, selectors: [transferSelector] }]);
    const expected = first.resolved.get(TOKEN_LOWER);
    const onResolved = vi.fn();

    const second = await resolveTraceAbis(1, [{ address: TOKEN, selectors: [transferSelector] }], {
      onResolved,
    });

    expect(fetchAbi).toHaveBeenCalledTimes(1);
    expect(second.resolved.get(TOKEN_LOWER)).toEqual(expected);
    expect(second.timedOut).toEqual([]);
    expect(onResolved).toHaveBeenCalledTimes(1);
    expect(onResolved).toHaveBeenCalledWith(TOKEN_LOWER, expected);
  });

  it('treats fetch failures as no ABI and caches the empty answer', async () => {
    fetchAbi.mockRejectedValue(new Error('404 Not Found'));
    resolveProxy.mockRejectedValue(new Error('rpc down'));

    const result = await resolveTraceAbis(1, [{ address: TOKEN, selectors: [transferSelector] }]);

    expect(result.resolved.get(TOKEN_LOWER)).toEqual([]);
    expect(result.timedOut).toEqual([]);
    await resolveTraceAbis(1, [{ address: TOKEN, selectors: [transferSelector] }]);
    expect(fetchAbi).toHaveBeenCalledTimes(1);
  });

  it('shares one in-flight lookup between concurrent calls', async () => {
    const deferred = createDeferred<Record<string, unknown> | undefined>();
    fetchAbi.mockReturnValue(deferred.promise);
    const onResolvedA = vi.fn();
    const onResolvedB = vi.fn();

    const callA = resolveTraceAbis(1, [{ address: TOKEN, selectors: [transferSelector] }], {
      onResolved: onResolvedA,
    });
    const callB = resolveTraceAbis(1, [{ address: TOKEN, selectors: [transferSelector] }], {
      onResolved: onResolvedB,
    });
    await Promise.resolve();
    expect(fetchAbi).toHaveBeenCalledTimes(1);

    deferred.resolve(answer(tokenAbi, 'full match'));
    const [first, second] = await Promise.all([callA, callB]);

    expect(first.resolved.get(TOKEN_LOWER)).toHaveLength(1);
    expect(second.resolved.get(TOKEN_LOWER)).toHaveLength(1);
    expect(onResolvedA).toHaveBeenCalledTimes(1);
    expect(onResolvedB).toHaveBeenCalledTimes(1);
  });

  it('stops waiting at the budget and still reports late answers', async () => {
    const deferred = createDeferred<Record<string, unknown> | undefined>();
    fetchAbi.mockReturnValue(deferred.promise);
    const onResolved = vi.fn();

    const result = await resolveTraceAbis(1, [{ address: TOKEN, selectors: [transferSelector] }], {
      budgetMs: 25,
      onResolved,
    });

    expect(result.timedOut).toEqual([TOKEN_LOWER]);
    expect(result.resolved.size).toBe(0);
    expect(onResolved).not.toHaveBeenCalled();

    deferred.resolve(answer(tokenAbi, 'full match'));
    await vi.waitFor(() => expect(onResolved).toHaveBeenCalledTimes(1));
    expect(onResolved).toHaveBeenCalledWith(TOKEN_LOWER, [
      { abi: tokenAbi, kind: 'verified', label: 'full match' },
    ]);

    const cached = await resolveTraceAbis(1, [{ address: TOKEN, selectors: [transferSelector] }]);
    expect(fetchAbi).toHaveBeenCalledTimes(1);
    expect(cached.resolved.get(TOKEN_LOWER)).toHaveLength(1);
    expect(cached.timedOut).toEqual([]);
  });

  it('caps concurrent lookups at four per call', async () => {
    const deferreds = new Map<string, Deferred<Record<string, unknown>>>();
    fetchAbi.mockImplementation((_chainId, address) => {
      const deferred = createDeferred<Record<string, unknown>>();
      deferreds.set(address.toLowerCase(), deferred);
      return deferred.promise;
    });
    const targets = Array.from({ length: 6 }, (_, index) => ({
      address: `0x${(index + 1).toString(16).padStart(40, '0')}`,
      selectors: [transferSelector],
    }));

    const pending = resolveTraceAbis(1, targets);
    await Promise.resolve();
    expect(fetchAbi).toHaveBeenCalledTimes(4);

    const ok = answer(tokenAbi, 'full match');
    for (let round = 0; round < 3; round += 1) {
      for (const deferred of deferreds.values()) deferred.resolve(ok);
      deferreds.clear();
      await new Promise(resolve => setTimeout(resolve, 0));
    }

    const result = await pending;
    expect(fetchAbi).toHaveBeenCalledTimes(6);
    expect(result.resolved.size).toBe(6);
    expect(result.timedOut).toEqual([]);
  });

  it('fetches every conflicting implementation instead of picking one', async () => {
    fetchAbi.mockImplementation(async (_chainId, address) => {
      if (address === IMPL) return answer(otherAbi, 'full match');
      if (address === OTHER) return answer(burnAbi, 'full match');
      return undefined;
    });
    resolveProxy.mockResolvedValue({
      kind: 'eip1967',
      implementation: IMPL,
      via: 'storage-slot',
      conflicts: [
        { kind: 'eip1967', via: 'storage-slot', implementation: IMPL },
        { kind: 'eip1822', via: 'storage-slot', implementation: OTHER },
      ],
    });

    const result = await resolveTraceAbis(1, [{ address: TOKEN, selectors: [mintSelector] }]);

    expect(result.resolved.get(TOKEN_LOWER)).toEqual([
      { abi: otherAbi, kind: 'implementation', label: 'implementation 0x444444…444444' },
      { abi: burnAbi, kind: 'implementation', label: 'implementation 0x555555…555555' },
    ]);
    expect(fetchAbi).toHaveBeenCalledTimes(3);
    expect(fetchAbi).toHaveBeenCalledWith(1, IMPL);
    expect(fetchAbi).toHaveBeenCalledWith(1, OTHER);
  });

  it('fetches every diamond facet ABI', async () => {
    fetchAbi.mockImplementation(async (_chainId, address) => {
      if (address === FACET_A) return answer(otherAbi, 'full match');
      if (address === FACET_B) return answer(burnAbi, 'full match');
      return undefined;
    });
    resolveProxy.mockResolvedValue({
      kind: 'diamond',
      implementation: FACET_A,
      via: 'loupe',
      facets: [FACET_A, FACET_B],
    });

    const result = await resolveTraceAbis(1, [{ address: TOKEN, selectors: [mintSelector] }]);

    expect(result.resolved.get(TOKEN_LOWER)).toEqual([
      { abi: otherAbi, kind: 'implementation', label: 'implementation 0x300000…000001' },
      { abi: burnAbi, kind: 'implementation', label: 'implementation 0x300000…000002' },
    ]);
    expect(fetchAbi).toHaveBeenCalledTimes(3);
  });

  it('caps implementation candidates at ten', async () => {
    const facetAt = (index: number): `0x${string}` =>
      `0x${(0x400 + index).toString(16).padStart(40, '0')}`;
    const facets = Array.from({ length: 12 }, (_, index) => facetAt(index));
    fetchAbi.mockImplementation(async (_chainId, address) =>
      address === TOKEN ? undefined : answer(otherAbi, 'full match'),
    );
    resolveProxy.mockResolvedValue({
      kind: 'diamond',
      implementation: facetAt(0),
      via: 'loupe',
      facets,
    });

    const result = await resolveTraceAbis(1, [{ address: TOKEN, selectors: [mintSelector] }]);

    expect(fetchAbi).toHaveBeenCalledTimes(11);
    expect(result.resolved.get(TOKEN_LOWER)).toHaveLength(10);
  });
});
