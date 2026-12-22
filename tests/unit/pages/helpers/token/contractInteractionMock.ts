import { vi } from 'vitest';

// Only the two chain-touching calls are stubbed; the parsing helpers stay
// real. Import it BEFORE any `@/` import.
vi.mock('@/util/contractInteraction', async importOriginal => {
  const actual = await importOriginal<typeof import('@/util/contractInteraction')>();
  return {
    ...actual,
    readContract: vi.fn(),
    simulateContract: vi.fn(),
  };
});
