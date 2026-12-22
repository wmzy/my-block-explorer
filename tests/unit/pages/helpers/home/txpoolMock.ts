import { vi } from 'vitest';
import type { TxPoolResult } from '@/services/txpool';

export type FeedHookResult = {
  data?: TxPoolResult;
  loading: boolean;
  fetching?: boolean;
  error?: Error;
  refetch?: () => void;
};

export const mockUsePendingTransactions = vi.fn<(...args: unknown[]) => FeedHookResult>();

vi.mock('@/services/txpool', () => ({
  usePendingTransactions: (...args: unknown[]) => mockUsePendingTransactions(...args),
}));
