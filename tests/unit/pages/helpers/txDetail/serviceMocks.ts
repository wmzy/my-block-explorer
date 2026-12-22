import { vi } from 'vitest';

// The tx-detail page's service hooks, stubbed per test through
// vi.mocked(...).mockReturnValue. Import before any `@/` import.
vi.mock('@/services/contracts', () => ({
  useContractSource: vi.fn(),
}));

vi.mock('@/services/chainRpc', () => ({
  useTransactionByHash: vi.fn(),
}));

vi.mock('@/util/realTimeData', () => ({
  createRpcClient: vi.fn(),
}));
