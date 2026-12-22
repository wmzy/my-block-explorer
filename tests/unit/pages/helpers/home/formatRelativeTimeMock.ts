import { vi } from 'vitest';

// Real formatters are pure functions; keep them (spread the actual module
// instead of a hand-listed factory that silently breaks when the view
// imports more). Only relative time is pinned for determinism.
// Real formatters are pure; keep them. Only relative time is pinned for
// determinism (the stale banner embeds it).
vi.mock('@/util/format', async importOriginal => {
  const actual = await importOriginal<typeof import('@/util/format')>();
  return { ...actual, formatRelativeTime: () => '2 min ago' };
});
