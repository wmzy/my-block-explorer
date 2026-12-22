import { vi } from 'vitest';

export type TransactionsHookResult = {
  data?: {
    transactions?: unknown[];
    latestBlockNumber?: bigint;
    hasMore?: boolean;
    nextCursor?: bigint;
  };
  loading: boolean;
  fetching?: boolean;
  error?: Error;
  refetch?: () => void;
};

export const mockUseLatestTransactions = vi.fn<(...args: unknown[]) => TransactionsHookResult>();

// Mock module + handle in one: import it BEFORE any `@/` import.
vi.mock('@/services/chainRpc', () => ({
  useLatestTransactions: (...args: unknown[]) => mockUseLatestTransactions(...args),
}));

export const makeTx = (blockNumber: number, status = 1) => ({
  hash: `0xtx${blockNumber}`,
  blockNumber: String(blockNumber),
  fromAddress: '0x1234567890abcdef1234567890abcdef12345678',
  toAddress: '0xabcdefabcdefabcdefabcdefabcdefabcdefabcd',
  value: '1000000000000000000',
  status,
  timestamp: '2024-01-01T00:00:00Z',
});
