export const DEFAULT_WINDOW_BLOCKS = 100_000;
export const MAX_WINDOW_BLOCKS = 50_000_000;
export const MIN_WINDOW_BLOCKS = 1;
export const INITIAL_CHUNK_BLOCKS = 5_000;
export const MIN_CHUNK_BLOCKS = 10;
export const MAX_CHUNK_BLOCKS = 10_000;
export const DEFAULT_MAX_SCAN_CALLS = 40;
export const DEFAULT_SCAN_TIMEOUT_MS = 25_000;
export const SCAN_TIMEOUT_GRACE_MS = 5_000;

export const clampWindowBlocks = (windowBlocks: number | undefined): number =>
  windowBlocks === undefined
    ? DEFAULT_WINDOW_BLOCKS
    : Math.min(Math.max(Math.trunc(windowBlocks), MIN_WINDOW_BLOCKS), MAX_WINDOW_BLOCKS);

export function createProviderCeilingMemory(options: { initialCeiling?: number } = {}): {
  noteRejected: (chunkSize: number) => void;
  halve: (chunkSize: number) => number;
  grow: (chunkSize: number) => number;
} {
  let ceiling =
    options.initialCeiling !== undefined
      ? Math.max(MIN_CHUNK_BLOCKS, Math.min(options.initialCeiling, MAX_CHUNK_BLOCKS))
      : MAX_CHUNK_BLOCKS;
  return {
    noteRejected: chunkSize => {
      ceiling = chunkSize - 1;
    },
    halve: chunkSize => Math.max(Math.floor(chunkSize / 2), MIN_CHUNK_BLOCKS),
    grow: chunkSize => Math.min(chunkSize * 2, ceiling, MAX_CHUNK_BLOCKS),
  };
}

export type NewestFirstChunkWalkOptions = {
  latest: bigint;
  oldest: bigint;
  exceedsBudget: () => boolean;
  step: (fromBlock: bigint, toBlock: bigint) => Promise<boolean | void>;
  isRetryable: (error: unknown) => boolean;
  initialChunk?: number;
  initialCeiling?: number;
  onShrink?: (chunkSize: number) => void;
  onChunkSuccess?: (chunkSize: number) => void;
  onRetry?: (error: unknown, chunkSize: number) => void;
};

type NewestFirstChunkWalkResult = { covered: boolean };

export async function walkNewestFirstChunks(
  options: NewestFirstChunkWalkOptions,
): Promise<NewestFirstChunkWalkResult> {
  const ladder = createProviderCeilingMemory({ initialCeiling: options.initialCeiling });
  let upper = options.latest;
  let chunkSize = options.initialChunk ?? INITIAL_CHUNK_BLOCKS;
  let covered = false;

  while (!covered) {
    if (options.exceedsBudget()) break;
    const lower =
      upper - BigInt(chunkSize) + 1n > options.oldest
        ? upper - BigInt(chunkSize) + 1n
        : options.oldest;
    const fromBlock = lower;
    const toBlock = upper;
    try {
      const outcome = await options.step(fromBlock, toBlock);
      if (outcome === false) break;
      options.onChunkSuccess?.(chunkSize);
    } catch (error) {
      if (!options.isRetryable(error)) throw error;
      ladder.noteRejected(chunkSize);
      chunkSize = ladder.halve(chunkSize);
      options.onShrink?.(chunkSize);
      options.onRetry?.(error, chunkSize);
      continue;
    }
    if (lower <= options.oldest) {
      covered = true;
      break;
    }
    upper = lower - 1n;
    chunkSize = ladder.grow(chunkSize);
  }

  return { covered };
}
