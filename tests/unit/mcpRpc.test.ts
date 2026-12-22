import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getSupportedChainIds } from '@/config/chains';
import { listCustomChainIds, resetCustomChainsForTests } from '@/config/customChains';
import { RpcGateway } from '@/mcp/rpc';
import { ExplorerApi } from '@/mcp/rest';

const UNKNOWN_CHAIN_ID = [987654321, 1234567890, 555555555].find(id => !getSupportedChainIds().includes(id)) as number;

function gatewayFor(handler: (url: string) => { status: number; body: unknown } | null, now: () => number = () => 1_000_000) {
  const fetchImpl = vi.fn(async (url: string) => {
    const answer = handler(url);
    if (answer === null) throw new TypeError('fetch failed');
    return new Response(JSON.stringify(answer.body), { status: answer.status });
  }) as unknown as typeof fetch;
  const api = new ExplorerApi('http://127.0.0.1:8201', fetchImpl);
  return { gateway: new RpcGateway(api, now), fetchImpl };
}

describe('RpcGateway.chainMeta precedence', () => {
  it('prefers the backend-stored user RPC config', async () => {
    const { gateway } = gatewayFor(url => {
      if (url.endsWith('/api/rpc-configs')) {
        return {
          status: 200,
          body: { configs: [{ chainId: 1, url: 'http://my-eth-node:8545', urlRedacted: false }] },
        };
      }
      if (url.endsWith('/api/chains/custom')) return { status: 200, body: { chains: [] } };
      return null;
    });
    const meta = await gateway.chainMeta(1);
    expect(meta).toMatchObject({ rpcUrl: 'http://my-eth-node:8545', rpcSource: 'user-config', name: 'Ethereum' });
  });

  it('skips redacted config rows and falls back to the viem default', async () => {
    const { gateway } = gatewayFor(url => {
      if (url.endsWith('/api/rpc-configs')) {
        return { status: 200, body: { configs: [{ chainId: 137, url: 'https://host', urlRedacted: true }] } };
      }
      if (url.endsWith('/api/chains/custom')) return { status: 200, body: { chains: [] } };
      return null;
    });
    const meta = await gateway.chainMeta(137);
    expect(meta.rpcSource).toBe('viem-default');
    expect(meta.rpcUrl).not.toBe('https://host');
  });

  it('serves registered custom chains with their RPC url', async () => {
    const { gateway } = gatewayFor(url => {
      if (url.endsWith('/api/rpc-configs')) return { status: 200, body: { configs: [] } };
      if (url.endsWith('/api/chains/custom')) {
        return {
          status: 200,
          body: { chains: [{ chainId: 31337, name: 'local anvil', symbol: 'ANV', rpcUrl: 'http://127.0.0.1:8545' }] },
        };
      }
      return null;
    });
    const meta = await gateway.chainMeta(31337);
    expect(meta).toMatchObject({ name: 'local anvil', symbol: 'ANV', rpcUrl: 'http://127.0.0.1:8545', rpcSource: 'custom-chain' });
  });

  it('rejects unknown chain ids with a pointer to list_chains', async () => {
    const { gateway } = gatewayFor(() => ({ status: 200, body: { configs: [], chains: [] } }));
    await expect(gateway.chainMeta(UNKNOWN_CHAIN_ID)).rejects.toThrow(/list_chains/);
  });

  it('keeps built-ins working backend-less over viem defaults', async () => {
    const { gateway } = gatewayFor(() => null);
    const meta = await gateway.chainMeta(1);
    expect(meta.rpcSource).toBe('viem-default');
    expect(meta.rpcUrl).toMatch(/^https?:/);
  });

  it('caches the remote state for the TTL window', async () => {
    let tick = 1_000_000;
    const { gateway, fetchImpl } = gatewayFor(url => {
      if (url.endsWith('/api/rpc-configs')) return { status: 200, body: { configs: [] } };
      if (url.endsWith('/api/chains/custom')) return { status: 200, body: { chains: [] } };
      return null;
    }, () => tick);
    await gateway.chainMeta(1);
    await gateway.chainMeta(137);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    tick += 61_000;
    await gateway.chainMeta(1);
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });
});

describe('RpcGateway chain metadata resolves via the shared custom→builtin resolver', () => {
  beforeEach(() => {
    resetCustomChainsForTests();
  });

  it('lets a registration shadow viem’s placeholder even under a user-config url', async () => {
    const { gateway } = gatewayFor(url => {
      if (url.endsWith('/api/rpc-configs')) {
        return {
          status: 200,
          body: { configs: [{ chainId: 31337, url: 'http://my-anvil:8546', urlRedacted: false }] },
        };
      }
      if (url.endsWith('/api/chains/custom')) {
        return {
          status: 200,
          body: { chains: [{ chainId: 31337, name: 'local anvil', symbol: 'ANV', rpcUrl: 'http://127.0.0.1:8545' }] },
        };
      }
      return null;
    });
    const meta = await gateway.chainMeta(31337);
    expect(meta).toMatchObject({
      name: 'local anvil',
      symbol: 'ANV',
      rpcUrl: 'http://my-anvil:8546',
      rpcSource: 'user-config',
    });
  });

  it('reconciles the runtime registry when a registration disappears from the backend', async () => {
    const { gateway: first } = gatewayFor(url => {
      if (url.endsWith('/api/rpc-configs')) return { status: 200, body: { configs: [] } };
      if (url.endsWith('/api/chains/custom')) {
        return {
          status: 200,
          body: { chains: [{ chainId: 31337, name: 'local anvil', symbol: 'ANV', rpcUrl: 'http://127.0.0.1:8545' }] },
        };
      }
      return null;
    });
    await first.chainMeta(31337);

    const { gateway: second } = gatewayFor(() => ({ status: 200, body: { configs: [], chains: [] } }));
    const meta = await second.chainMeta(31337);
    expect(meta.rpcSource).toBe('viem-default');
  });
});

describe('RpcGateway survives a failed remote load', () => {
  it('recovers after a non-2xx from the config endpoints instead of pinning the failure', async () => {
    let healthy = false;
    const { gateway, fetchImpl } = gatewayFor(url => {
      if (!healthy) return { status: 500, body: { error: 'internal_error' } };
      if (url.endsWith('/api/rpc-configs')) {
        return {
          status: 200,
          body: { configs: [{ chainId: 1, url: 'http://my-eth-node:8545', urlRedacted: false }] },
        };
      }
      if (url.endsWith('/api/chains/custom')) return { status: 200, body: { chains: [] } };
      return null;
    });

    await expect(gateway.chainMeta(1)).rejects.toThrow(/500/);

    healthy = true;
    const meta = await gateway.chainMeta(1);
    expect(meta).toMatchObject({ rpcUrl: 'http://my-eth-node:8545', rpcSource: 'user-config' });
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });

  it('keeps failing fast for concurrent callers of the same failed load', async () => {
    const { gateway, fetchImpl } = gatewayFor(() => ({ status: 503, body: { error: 'down' } }));
    const [a, b] = await Promise.allSettled([gateway.chainMeta(1), gateway.chainMeta(137)]);
    expect(a.status).toBe('rejected');
    expect(b.status).toBe('rejected');
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});

describe('RpcGateway when the backend is unreachable', () => {
  const customChains = {
    chains: [{ chainId: 31337, name: 'local anvil', symbol: 'ANV', rpcUrl: 'http://127.0.0.1:8545' }],
  };

  it('keeps the last good snapshot and the runtime registry, then retries after a short backoff', async () => {
    let tick = 1_000_000;
    let healthy = true;
    const { gateway, fetchImpl } = gatewayFor(url => {
      if (!healthy) return null;
      if (url.endsWith('/api/rpc-configs')) return { status: 200, body: { configs: [] } };
      return { status: 200, body: customChains };
    }, () => tick);
    await gateway.chainMeta(31337);
    expect(listCustomChainIds()).toContain(31337);

    healthy = false;
    tick += 61_000;
    const meta = await gateway.chainMeta(31337);
    expect(meta).toMatchObject({ rpcUrl: 'http://127.0.0.1:8545', rpcSource: 'custom-chain' });
    expect(listCustomChainIds()).toContain(31337);
    expect(fetchImpl).toHaveBeenCalledTimes(4);

    tick += 1_000;
    await gateway.chainMeta(31337);
    expect(fetchImpl).toHaveBeenCalledTimes(4);
    tick += 5_000;
    await gateway.chainMeta(31337);
    expect(fetchImpl).toHaveBeenCalledTimes(6);
  });

  it('still serves built-ins over viem defaults when the very first load cannot reach the backend', async () => {
    let tick = 1_000_000;
    const { gateway, fetchImpl } = gatewayFor(() => null, () => tick);

    const meta = await gateway.chainMeta(1);
    expect(meta.rpcSource).toBe('viem-default');
    expect(fetchImpl).toHaveBeenCalledTimes(2);

    tick += 5_001;
    await gateway.chainMeta(1);
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });
});
