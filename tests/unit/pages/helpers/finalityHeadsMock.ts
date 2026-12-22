import { vi } from 'vitest';

export type FinalityHookResult = { data?: { safe?: number; finalized?: number } };

// Finality heads behind the Safe/Finalized badges. Only the polled hook is
// stubbed; the real finalityLabelFor stays in play so the view tests pin
// the genuine boundary semantics, not a mock copy.
export const mockUseFinalityHeads = vi.fn<(...args: unknown[]) => FinalityHookResult>();

// Mock module + handle in one: import it BEFORE any `@/` import.
vi.mock('@/services/blocks', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/blocks')>();
  return {
    ...actual,
    useFinalityHeads: (...args: unknown[]) => mockUseFinalityHeads(...args),
  };
});
