import { describe, it, expect } from 'vitest';
import {
  DEFAULT_MAX_SCAN_CALLS,
  DEFAULT_SCAN_TIMEOUT_MS,
  DEFAULT_WINDOW_BLOCKS,
  INITIAL_CHUNK_BLOCKS,
  MAX_CHUNK_BLOCKS,
  MAX_WINDOW_BLOCKS,
  MIN_CHUNK_BLOCKS,
  MIN_WINDOW_BLOCKS,
  SCAN_TIMEOUT_GRACE_MS,
  createProviderCeilingMemory,
  walkNewestFirstChunks,
} from '@/util/scanLadder';

describe('scan ladder constants', () => {
  it('exports the shared scan ladder values both services consume', () => {
    expect(DEFAULT_WINDOW_BLOCKS).toBe(100_000);
    expect(MAX_WINDOW_BLOCKS).toBe(50_000_000);
    expect(MIN_WINDOW_BLOCKS).toBe(1);
    expect(INITIAL_CHUNK_BLOCKS).toBe(5_000);
    expect(MIN_CHUNK_BLOCKS).toBe(10);
    expect(MAX_CHUNK_BLOCKS).toBe(10_000);
    expect(DEFAULT_MAX_SCAN_CALLS).toBe(40);
    expect(DEFAULT_SCAN_TIMEOUT_MS).toBe(25_000);
    expect(SCAN_TIMEOUT_GRACE_MS).toBe(5_000);
  });
});

describe('createProviderCeilingMemory', () => {
  it('keeps growth below the highest rejected size (no oscillation)', () => {
    const ladder = createProviderCeilingMemory();

    ladder.noteRejected(5_000);
    expect(ladder.grow(2_500)).toBe(4_999);
    expect(ladder.grow(4_999)).toBe(4_999);
  });

  it('halves toward the 10-block floor without going under it', () => {
    const ladder = createProviderCeilingMemory();
    expect(ladder.halve(5_000)).toBe(2_500);
    expect(ladder.halve(20)).toBe(10);
    expect(ladder.halve(10)).toBe(10);
  });

  it('caps growth at MAX_CHUNK_BLOCKS when nothing was rejected yet', () => {
    const ladder = createProviderCeilingMemory();
    expect(ladder.grow(10_000)).toBe(10_000);
    expect(ladder.grow(9_999)).toBe(10_000);
  });

  it('lowers the ceiling on every later, smaller rejection', () => {
    const ladder = createProviderCeilingMemory();
    ladder.noteRejected(5_000);
    ladder.noteRejected(156);
    expect(ladder.grow(156)).toBe(155);
  });
});

describe('walkNewestFirstChunks success hook', () => {
  const walk = (
    step: () => Promise<boolean | void>,
    onChunkSuccess: (chunkSize: number) => void,
  ) =>
    walkNewestFirstChunks({
      latest: 1000n,
      oldest: 1n,
      initialChunk: 100,
      exceedsBudget: () => false,
      isRetryable: () => true,
      step,
      onChunkSuccess,
    });

  it('reports the chunk size after each clean step (recovery signal)', async () => {
    const successes: number[] = [];
    const result = await walk(async () => undefined, size => successes.push(size));

    expect(result.covered).toBe(true);
    expect(successes[0]).toBe(100);
    expect(successes.length).toBeGreaterThan(0);
  });

  it('does not report a step that stopped the walk', async () => {
    const successes: number[] = [];
    const result = await walk(async () => false, size => successes.push(size));

    expect(result.covered).toBe(false);
    expect(successes).toEqual([]);
  });

  it('does not report a step that was rejected and retried', async () => {
    const successes: number[] = [];
    let calls = 0;
    await walk(
      async () => {
        calls += 1;
        if (calls === 1) throw new Error('rate limit');
        return undefined;
      },
      size => successes.push(size),
    );

    expect(successes[0]).toBe(50);
  });
});
