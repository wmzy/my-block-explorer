import { vi } from 'vitest';

export type FeedResult = {
  data?: unknown;
  loading: boolean;
  error?: Error;
  refetch?: () => void;
  dataUpdatedAt?: number;
};

export const mockUseLatestBlocksFeed = vi.fn<(...args: unknown[]) => FeedResult>();
export const mockUseLatestTransactionsFeed = vi.fn<(...args: unknown[]) => FeedResult>();

vi.mock('@/services/homeFeed', () => ({
  HOME_FEED_ITEMS: 10,
  useLatestBlocksFeed: (...args: unknown[]) => mockUseLatestBlocksFeed(...args),
  useLatestTransactionsFeed: (...args: unknown[]) => mockUseLatestTransactionsFeed(...args),
}));
