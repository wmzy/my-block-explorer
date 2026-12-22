import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getChainInfo } from '@/config/chains';
import { resetCustomChainsForTests } from '@/config/customChains';

const dbState = vi.hoisted(() => ({
  rpcConfigRows: [] as Array<Record<string, unknown>>,
  customChainRows: [] as Array<Record<string, unknown>>,
  failCustomChains: false,
  seedLabels: vi.fn(async () => undefined),
}));

vi.mock('@/database/drizzle', async () => {
  const { userRpcConfigs, customChains } = await import('@/database/schema');
  const S = dbState;

  return {
    db: {
      select: () => {
        let rows: Array<Record<string, unknown>> | undefined;
        let isCustomTable = false;
        const b: Record<string, unknown> = {
          from: (t: unknown) => {
            if (t !== userRpcConfigs && t !== customChains) {
              throw new Error('unexpected select table');
            }
            isCustomTable = t === customChains;
            rows = isCustomTable ? S.customChainRows : S.rpcConfigRows;
            return b;
          },
          where: () => b,
          then: (res: unknown, rej: unknown) => {
            const settle =
              rows === undefined
                ? Promise.resolve([])
                : isCustomTable && S.failCustomChains
                  ? Promise.reject(new Error('table custom_chains does not exist'))
                  : Promise.resolve([...rows]);
            return settle.then(res as never, rej as never);
          },
        };
        return b;
      },
      insert: () => {
        throw new Error('unexpected insert in bootstrap test');
      },
      delete: () => {
        throw new Error('unexpected delete in bootstrap test');
      },
    },
  };
});

import { RpcManager } from '@/services/RpcManager';

vi.mock('@/database/seedBuiltinLabels', () => ({
  seedBuiltinLabels: dbState.seedLabels,
}));

const ANVIL_ROW = {
  chainId: 31337,
  name: 'Anvil Local',
  symbol: 'ETH',
  rpcUrl: 'http://127.0.0.1:8546',
  decimals: 9,
};

const whenConfigsReady = async (manager: RpcManager): Promise<void> => {
  await manager.getClient(31337).catch(() => undefined);
};

beforeEach(() => {
  vi.clearAllMocks();
  dbState.rpcConfigRows.length = 0;
  dbState.customChainRows.length = 0;
  dbState.failCustomChains = false;
  resetCustomChainsForTests();
});

describe('RpcManager custom-chain bootstrap', () => {
  it('registers custom_chains rows and serves their RPC URL', async () => {
    dbState.customChainRows.push(ANVIL_ROW);

    const manager = new RpcManager();
    await whenConfigsReady(manager);

    expect(getChainInfo(31337)?.name).toBe('Anvil Local');
    expect(getChainInfo(31337)?.nativeCurrency.decimals).toBe(9);
    expect(manager.getUserRpcConfig(31337)?.customRpcUrl).toBe('http://127.0.0.1:8546');
  });

  it('a user RPC override for the same id wins over the registration URL', async () => {
    dbState.rpcConfigRows.push({ chainId: 31337, url: 'http://override:9999' });
    dbState.customChainRows.push(ANVIL_ROW);

    const manager = new RpcManager();
    await whenConfigsReady(manager);

    expect(getChainInfo(31337)?.name).toBe('Anvil Local');
    expect(manager.getUserRpcConfig(31337)?.customRpcUrl).toBe('http://override:9999');
  });

  it('reloadConfigs reconciles the registry when a row disappears', async () => {
    dbState.customChainRows.push(ANVIL_ROW);
    const manager = new RpcManager();
    await whenConfigsReady(manager);
    expect(getChainInfo(31337)?.name).toBe('Anvil Local');

    dbState.customChainRows.length = 0;
    await manager.reloadConfigs();

    expect(getChainInfo(31337)?.name).toBe('Anvil');
    expect(manager.getUserRpcConfig(31337)).toBeUndefined();
  });

  it('a database failure degrades to no custom chains instead of throwing', async () => {
    dbState.failCustomChains = true;

    const manager = new RpcManager();
    await whenConfigsReady(manager);

    expect(getChainInfo(31337)?.name).toBe('Anvil');
    expect(manager.getUserRpcConfig(31337)).toBeUndefined();
  });

  it('fires built-in label seeding once per config load (first-startup hook)', async () => {
    const manager = new RpcManager();
    await whenConfigsReady(manager);

    expect(dbState.seedLabels).toHaveBeenCalledTimes(1);

    dbState.seedLabels.mockClear();
    await manager.reloadConfigs();
    expect(dbState.seedLabels).toHaveBeenCalledTimes(1);
  });
});
