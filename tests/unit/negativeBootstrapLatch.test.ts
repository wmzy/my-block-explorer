import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';
import { http as viemHttp } from 'viem';

import { ApiError } from '@/util/apiError';
import { getCustomChain, resetCustomChainsForTests } from '@/config/customChains';
import { invalidateRpcClients } from '@/util/realTimeData';
import { resetCustomChainsServiceForTests } from '@/services/customChains';

const { getMock, rpcConfigsOutcome, chainsOutcome } = vi.hoisted(() => ({
  getMock: vi.fn(),
  rpcConfigsOutcome: { impl: (): Promise<unknown> => Promise.resolve({ configs: [] }) },
  chainsOutcome: { impl: (): Promise<unknown> => Promise.resolve({ chains: [] }) },
}));

vi.mock('@/util/http', () => ({
  get: getMock,
  api: {},
  post: vi.fn(),
  del: vi.fn(),
  withSignal: (_api: unknown, signal?: AbortSignal) => ({ signal }),
}));

vi.mock('@/components/ServiceSetup/RecoveryGate', () => ({
  useServiceDiscovery: () => ({ reconnect: vi.fn() }),
}));

vi.mock('viem', async importOriginal => {
  const actual = await importOriginal<typeof import('viem')>();
  return {
    ...actual,
    createPublicClient: vi.fn(() => ({ id: 'client' })),
    http: vi.fn(() => ({ id: 'transport' })),
  };
});

const RPC_CONFIGS = '/api/rpc-configs';
const CUSTOM_CHAINS = '/api/chains/custom';
const ANVIL = 31337;
const REGISTERED_URL = 'http://127.0.0.1:9545';

const registeredChain = {
  chainId: ANVIL,
  name: 'Local',
  symbol: 'ETH',
  decimals: 18,
  rpcUrl: REGISTERED_URL,
  urlRedacted: false,
};

const registeredRpcConfig = {
  chainId: ANVIL,
  url: REGISTERED_URL,
  urlRedacted: false,
};

const serverFailure = () => new ApiError('upstream unavailable', 503);
const backendOffline = () => new ApiError('Backend not connected', 0);

const callsTo = (url: string): number => getMock.mock.calls.filter(call => call[0] === url).length;

describe('a failed bootstrap must not be latched as loaded for the session', () => {
  beforeEach(() => {
    getMock.mockReset();
    getMock.mockImplementation((url: string) =>
      url === RPC_CONFIGS ? rpcConfigsOutcome.impl() : chainsOutcome.impl(),
    );
    rpcConfigsOutcome.impl = () => Promise.resolve({ configs: [] });
    chainsOutcome.impl = () => Promise.resolve({ chains: [] });
    resetCustomChainsForTests();
    resetCustomChainsServiceForTests();
    invalidateRpcClients();
  });

  afterAll(() => {
    invalidateRpcClients();
  });

  it('realTimeData: a failed RPC-config fetch is re-armed on the next client request', async () => {
    const { createRpcClient } = await import('@/util/realTimeData');
    rpcConfigsOutcome.impl = () =>
      Promise.reject(new ApiError('unavailable', 503))
        .then(undefined, () => ({ configs: [] }));

    await createRpcClient(1);
    expect(callsTo(RPC_CONFIGS)).toBe(1);

    invalidateRpcClients();
    await createRpcClient(1);

    expect(callsTo(RPC_CONFIGS)).toBe(2);
  });

  it('realTimeData: the user-configured RPC wins over the viem default once the fetch recovers', async () => {
    const { createRpcClient } = await import('@/util/realTimeData');
    rpcConfigsOutcome.impl = () => Promise.reject(serverFailure());
    await createRpcClient(ANVIL);
    expect(viemHttp).toHaveBeenLastCalledWith(undefined);

    rpcConfigsOutcome.impl = () => Promise.resolve({ configs: [registeredRpcConfig] });
    invalidateRpcClients();
    await createRpcClient(ANVIL);

    expect(callsTo(RPC_CONFIGS)).toBe(2);
    expect(viemHttp).toHaveBeenLastCalledWith(REGISTERED_URL);
  });

  it('realTimeData: the zero-backend mode stays latched (no per-page request storm)', async () => {
    const { createRpcClient } = await import('@/util/realTimeData');
    rpcConfigsOutcome.impl = () => Promise.reject(backendOffline());

    await createRpcClient(1);
    await createRpcClient(1);
    await createRpcClient(1);

    expect(callsTo(RPC_CONFIGS)).toBe(1);
  });

  it('customChains: a failed registry fetch is re-armed for the next ensure', async () => {
    const { ensureCustomChainsLoaded } = await import('@/services/customChains');
    chainsOutcome.impl = () => Promise.reject(serverFailure());

    await ensureCustomChainsLoaded();
    expect(callsTo(CUSTOM_CHAINS)).toBe(1);

    await ensureCustomChainsLoaded();

    expect(callsTo(CUSTOM_CHAINS)).toBe(2);
  });

  it('customChains: a recovered registry registers the chain and its RPC url', async () => {
    const { ensureCustomChainsLoaded } = await import('@/services/customChains');
    chainsOutcome.impl = () => Promise.reject(serverFailure());
    await ensureCustomChainsLoaded();
    expect(getCustomChain(ANVIL)).toBeUndefined();

    chainsOutcome.impl = () => Promise.resolve({ chains: [registeredChain] });
    await ensureCustomChainsLoaded();

    expect(getCustomChain(ANVIL)?.name).toBe('Local');

    const { createRpcClient } = await import('@/util/realTimeData');
    await createRpcClient(ANVIL);
    expect(viemHttp).toHaveBeenLastCalledWith(REGISTERED_URL);
  });

  it('customChains: the zero-backend mode stays latched', async () => {
    const { ensureCustomChainsLoaded } = await import('@/services/customChains');
    chainsOutcome.impl = () => Promise.reject(backendOffline());

    await ensureCustomChainsLoaded();
    await ensureCustomChainsLoaded();

    expect(callsTo(CUSTOM_CHAINS)).toBe(1);
  });
});
