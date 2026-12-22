import { vi } from 'vitest';

vi.mock('@/components/TopNavigation', () => ({
  default: ({ currentChainId }: { currentChainId: number }) => (
    <div data-testid="top-navigation" data-chain-id={currentChainId}>
      chain: {currentChainId}
    </div>
  ),
}));
