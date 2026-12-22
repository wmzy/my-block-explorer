export type BlockTagSentinel = -1 | -2 | -3 | -4;

export type BlockTag = 'latest' | 'finalized' | 'safe' | 'earliest';

export const BLOCK_TAG_SENTINELS: Record<BlockTag, BlockTagSentinel> = {
  latest: -1,
  finalized: -2,
  safe: -3,
  earliest: -4,
} as const;

export const SENTINEL_TO_TAG: Record<BlockTagSentinel, BlockTag> = {
  [-1]: 'latest',
  [-2]: 'finalized',
  [-3]: 'safe',
  [-4]: 'earliest',
} as const;

export type BlockTagInput = number | BlockTag;
