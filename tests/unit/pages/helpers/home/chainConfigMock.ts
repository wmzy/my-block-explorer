import { vi } from 'vitest';

vi.mock('@/config/chains', async () => ({
  ...(await import('../chainsConfigMock')).createChainsConfigMock([{ id: 1, name: 'Ethereum' }], {
    getChainSymbol: () => 'ETH',
    getChainType: () => 'mainnet',
    POPULAR_CHAINS: [{ id: 1, name: 'Ethereum' }],
  }),
}));
