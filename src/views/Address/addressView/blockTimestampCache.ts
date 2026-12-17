// Boundary-block timestamp lookups. The discovered-set wire rows carry no
// timestamp, so each boundary block resolves through ONE cached
// browser-RPC getBlock (module-level: pagination and remounts reuse it);
// a failed lookup caches null and the cell keeps the honest block-number
// fallback. Never estimated, never retried per render.
export const blockTimestampCache = new Map<string, number | null>();

// Test isolation for the module-level lookup cache (the same pattern as
// services/prices' resetPricesForTests): without it one test's cached
// block lookup would suppress the next test's RPC path.
export const resetBlockTimestampCacheForTests = (): void => {
  blockTimestampCache.clear();
};
