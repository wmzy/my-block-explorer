import { vi } from 'vitest';

// Mainnet-only `@/config/chains` table for page tests. Import it BEFORE any `@/` import.
vi.mock('@/config/chains', async () => ({
  ...(await import('./chainsConfigMock')).createChainsConfigMock([{ id: 1, name: 'Ethereum' }], {
    getChainSymbol: (chainId: number) => (chainId === 1 ? 'ETH' : 'UNKNOWN'),
    getNativeDecimals: () => 18,
    getPreferredChainId: () => 1,
    readRememberedChainId: () => 1,
    POPULAR_CHAINS: [{ id: 1, name: 'Ethereum' }],
  }),
}));
