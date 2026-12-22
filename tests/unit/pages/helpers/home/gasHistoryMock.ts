import { vi } from 'vitest';
import type { FeedResult } from './homeFeedMock';

export const mockUseGasHistory = vi.fn<(...args: unknown[]) => FeedResult>();

// The gas panel's own feed is mocked for the same reason as the feeds
// above: these cases pin view routing, not RPC behavior (gasHistory.test
// and homeGasPanel.test.tsx own the panel's states).
// The gas panel's own feed is mocked: these cases pin cross-feed
// independence of the blocks/transactions columns, not gas RPC behavior.
vi.mock('@/services/gasHistory', () => ({
  useGasHistory: (...args: unknown[]) => mockUseGasHistory(...args),
}));
