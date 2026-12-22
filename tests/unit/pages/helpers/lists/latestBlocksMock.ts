import { vi } from 'vitest';

export type BlocksHookResult = {
  data?: { blocks?: unknown[]; latestBlockNumber?: bigint };
  loading: boolean;
  fetching?: boolean;
  error?: Error;
  refetch?: () => void;
  dataUpdatedAt?: number;
};

export const mockUseLatestBlocks = vi.fn<(...args: unknown[]) => BlocksHookResult>();

// Mock module + handle in one: import it BEFORE any `@/` import.
vi.mock('@/services/chainRpc', () => ({
  useLatestBlocks: (...args: unknown[]) => mockUseLatestBlocks(...args),
}));
