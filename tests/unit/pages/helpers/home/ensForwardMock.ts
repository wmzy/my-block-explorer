import { vi } from 'vitest';

const { mockResolveEnsAddress } = vi.hoisted(() => ({ mockResolveEnsAddress: vi.fn() }));

export { mockResolveEnsAddress };

vi.mock('@/services/ensForward', async importOriginal => {
  // Only the RPC-backed resolution is stubbed; the pure destination
  // decision stays the real one.
  const actual = await importOriginal<typeof import('@/services/ensForward')>();
  return { ...actual, resolveEnsAddress: mockResolveEnsAddress };
});
