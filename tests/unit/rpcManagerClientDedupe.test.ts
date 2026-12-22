import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { PublicClient } from 'viem';
import { resetCustomChainsForTests } from '@/config/customChains';

vi.mock('@/database/drizzle', () => ({
  db: {
    select: () => {
      const chainable = {
        from: () => chainable,
        where: () => chainable,
        then: (resolve: (rows: unknown[]) => unknown) => resolve([]),
      };
      return chainable;
    },
    insert: () => {
      throw new Error('unexpected insert in dedupe test');
    },
    delete: () => {
      throw new Error('unexpected delete in dedupe test');
    },
  },
}));

vi.mock('@/database/seedBuiltinLabels', () => ({
  seedBuiltinLabels: vi.fn(async () => undefined),
}));

import { RpcManager } from '@/services/RpcManager';

const spyCreateClient = (manager: RpcManager) =>
  vi.spyOn(
    manager as unknown as { createClient: (chainId: number) => Promise<PublicClient> },
    'createClient',
  );

beforeEach(() => {
  vi.clearAllMocks();
  resetCustomChainsForTests();
});

describe('RpcManager - concurrent getClient dedupe', () => {
  it('shares one createClient between concurrent first-touch callers', async () => {
    const manager = new RpcManager();
    const createClient = spyCreateClient(manager);

    const [a, b, c] = await Promise.all([
      manager.getClient(1),
      manager.getClient(1),
      manager.getClient(1),
    ]);

    expect(createClient).toHaveBeenCalledTimes(1);
    expect(a).toBe(b);
    expect(b).toBe(c);

    await manager.getClient(1);
    expect(createClient).toHaveBeenCalledTimes(1);
  });

  it('shares one rejection with every awaiter and retries afterwards', async () => {
    const manager = new RpcManager();
    const createClient = spyCreateClient(manager);
    createClient.mockRejectedValueOnce(new Error('boom'));

    await expect(Promise.all([manager.getClient(1), manager.getClient(1)])).rejects.toThrow(
      'Failed to create RPC client for chain 1',
    );
    expect(createClient).toHaveBeenCalledTimes(1);

    await expect(manager.getClient(1)).resolves.toBeDefined();
    expect(createClient).toHaveBeenCalledTimes(2);
  });

  it('drops cached clients only after reloadConfigs lands new configs', async () => {
    const manager = new RpcManager();
    const createClient = spyCreateClient(manager);

    await manager.getClient(1);
    expect(createClient).toHaveBeenCalledTimes(1);

    await manager.reloadConfigs();
    await manager.getClient(1);
    expect(createClient).toHaveBeenCalledTimes(2);
  });
});
