export const blockTimestampCache = new Map<string, number | null>();

export const resetBlockTimestampCacheForTests = (): void => {
  blockTimestampCache.clear();
};
