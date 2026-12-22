import { vi } from 'vitest';

// Bare spy: the suite stubs its own lookup outcomes per test.
vi.mock('@/services/signatures', () => ({
  useSignatures: vi.fn(),
}));
