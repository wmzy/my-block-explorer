import { describe, it, expect } from 'vitest';

import {
  buildGasHistory,
  estimateInclusionBlocks,
  estimateTierInclusion,
} from '@/services/gasHistory';

const GWEI = 1_000_000_000n;

describe('estimateInclusionBlocks', () => {
  it('returns undefined for an empty sample — no basis, never a guess', () => {
    expect(estimateInclusionBlocks([], 1n * GWEI)).toBeUndefined();
  });

  it('returns undefined when no sampled block paid at or under the tip (p = 0)', () => {
    expect(estimateInclusionBlocks([2n * GWEI, 3n * GWEI], 1n * GWEI)).toBeUndefined();
  });

  it('a single-block sample is a complete basis when covered', () => {
    expect(estimateInclusionBlocks([5n * GWEI], 5n * GWEI)).toBe(1);
    expect(estimateInclusionBlocks([5n * GWEI], 4n * GWEI)).toBeUndefined();
  });

  it('a fully covered sample (p = 1) is "~1 block", not ceil(1/1) theater', () => {
    expect(estimateInclusionBlocks([1n, 2n * GWEI, 3n * GWEI], 3n * GWEI)).toBe(1);
    expect(estimateInclusionBlocks([0n, 0n], 0n)).toBe(1);
  });

  it('counts a paid tip exactly equal to the tip as included (<=, wei-exact)', () => {
    expect(estimateInclusionBlocks([1_000_000_001n, 1_000_000_002n], 1_000_000_001n)).toBe(2);
  });

  it('compares BigInts exactly where a Number round-trip would collapse them', () => {
    const above = 9_007_199_254_740_993n;
    const at = 9_007_199_254_740_992n;
    expect(estimateInclusionBlocks([above], at)).toBeUndefined();
    expect(estimateInclusionBlocks([above, at], at)).toBe(2);
  });

  it('rounds expected blocks up: ceil(1/p) over a ten-block sample', () => {
    const sample = Array.from({ length: 10 }, (_, i) => BigInt(i + 1) * GWEI);
    expect(estimateInclusionBlocks(sample, 3n * GWEI)).toBe(4);
    expect(estimateInclusionBlocks(sample, 4n * GWEI)).toBe(3);
    expect(estimateInclusionBlocks(sample, 9n * GWEI)).toBe(2);
    expect(estimateInclusionBlocks(sample, 1n * GWEI)).toBe(10);
  });
});

describe('estimateTierInclusion', () => {
  it('is null exactly when there is no usable reward sample', () => {
    expect(estimateTierInclusion(undefined)).toBeNull();
    expect(estimateTierInclusion([])).toBeNull();
    expect(estimateTierInclusion([[], [], []])).toBeNull();
    expect(estimateTierInclusion([[1n, 2n]])).toBeNull();
  });

  it('derives each tier against the sampled blocks’ median paid tip', () => {
    const rewards = [
      [1n * GWEI, 2n * GWEI, 10n * GWEI],
      [3n * GWEI, 4n * GWEI, 10n * GWEI],
    ];
    expect(estimateTierInclusion(rewards)).toEqual({
      sampleBlocks: 2,
      slow: 2,
      standard: 2,
      fast: 1,
    });
  });

  it('skips incomplete triples inside the window and reports the usable count', () => {
    const rewards = [
      [],
      [1n * GWEI, 2n * GWEI, 10n * GWEI],
      [3n * GWEI, 4n * GWEI, 10n * GWEI],
    ];
    const estimate = estimateTierInclusion(rewards, 3);
    expect(estimate?.sampleBlocks).toBe(2);
    expect(estimate?.slow).toBe(2);
  });

  it('samples only the newest blocks, like the tier averages do', () => {
    const ancient = [100n * GWEI, 200n * GWEI, 300n * GWEI];
    const calm = [1n * GWEI, 2n * GWEI, 3n * GWEI];
    const rewards = [ancient, ancient, calm, calm, calm, calm];
    expect(estimateTierInclusion(rewards, 4)).toEqual({
      sampleBlocks: 4,
      slow: undefined,
      standard: 1,
      fast: 1,
    });
  });

  it('stays wei-exact when a tier average is fractional wei', () => {
    const rewards = [
      [666_666_666n, 666_666_667n, 900_000_000n],
      [666_666_666n, 1n, 900_000_000n],
      [666_666_668n, 5n, 900_000_000n],
    ];
    expect(estimateTierInclusion(rewards, 3)).toEqual({
      sampleBlocks: 3,
      slow: 2,
      standard: 2,
      fast: 1,
    });
  });
});

describe('buildGasHistory tierInclusionBlocks', () => {
  it('rides along with the tiers: present when rewards are, null when not', () => {
    const withoutRewards = buildGasHistory(1, {
      oldestBlock: 100n,
      baseFeePerGas: Array.from({ length: 121 }, (_, i) => BigInt(i + 1) * GWEI),
      reward: [],
    });
    expect(withoutRewards.status).toBe('ok');
    if (withoutRewards.status !== 'ok') return;
    expect(withoutRewards.snapshot.tiers).toBeNull();
    expect(withoutRewards.snapshot.tierInclusionBlocks).toBeNull();

    const withRewards = buildGasHistory(1, {
      oldestBlock: 100n,
      baseFeePerGas: [1n * GWEI, 2n * GWEI],
      reward: [[1n * GWEI, 2n * GWEI, 3n * GWEI]],
    });
    expect(withRewards.status).toBe('ok');
    if (withRewards.status !== 'ok') return;
    expect(withRewards.snapshot.tierInclusionBlocks).toEqual({
      sampleBlocks: 1,
      slow: undefined,
      standard: 1,
      fast: 1,
    });
  });
});
