import { vi } from 'vitest';

// Live-head feed backing the staleness hint (same polled service as the
// Blocks list and Home views).
export type FeedHookResult = { data?: { latestBlockNumber?: bigint }; loading?: boolean };

export const mockUseLatestBlocksFeed = vi.fn<(...args: unknown[]) => FeedHookResult>();

// Mock module + handle in one: import it BEFORE any `@/` import.
vi.mock('@/services/homeFeed', () => ({
  useLatestBlocksFeed: (...args: unknown[]) => mockUseLatestBlocksFeed(...args),
  // The composed staleness hook: same feed fixture, the real derivation
  // (strictly-greater gap), so feed changes flow into the notice.
  useLiveHeadGap: (chainId: number, anchorHead: bigint | null) => {
    const feed = mockUseLatestBlocksFeed(chainId);
    const liveHead = feed.data?.latestBlockNumber ?? null;
    const newBlockCount =
      anchorHead !== null && liveHead !== null && liveHead > anchorHead
        ? liveHead - anchorHead
        : null;
    return { liveHead, newBlockCount };
  },
}));
