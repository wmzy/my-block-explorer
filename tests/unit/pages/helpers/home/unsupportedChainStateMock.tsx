import { vi } from 'vitest';

vi.mock('@/views/Home/UnsupportedChainState', () => ({
  UnsupportedChainState: ({ chainId, rawChainId }: { chainId: number; rawChainId?: string }) => (
    <div data-testid="unsupported-chain">
      unsupported {chainId} {rawChainId ?? ''}
    </div>
  ),
}));
