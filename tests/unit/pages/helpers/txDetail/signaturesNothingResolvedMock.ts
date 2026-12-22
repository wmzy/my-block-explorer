import { vi } from 'vitest';

// Settled "nothing resolved" lookup: no name ever resolves, so the suite
// pins the raw-hex rendering.
vi.mock('@/services/signatures', () => ({
  useSignatures: vi.fn(() => ({})),
}));
