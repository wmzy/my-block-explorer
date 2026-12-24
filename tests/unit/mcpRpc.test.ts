import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encodeAbiParameters, getAddress, parseAbiParameters, toFunctionSelector, toHex } from 'viem';
import { packetToBytes } from 'viem/ens';
import { getSupportedChainIds } from '@/config/chains';
import { listCustomChainIds, resetCustomChainsForTests } from '@/config/customChains';
import { RpcGateway } from '@/mcp/rpc';
import { ExplorerApi } from '@/mcp/rest';

afterEach(() => {
  vi.unstubAllGlobals();
});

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

type RpcCall = { method: string; params: unknown[] };

function rpcGateway(answer: (call: RpcCall) => unknown) {
  const rpcCalls: RpcCall[] = [];
  const fetchImpl = vi.fn(async (url: string, init?: { body?: unknown }) => {
    if (url.endsWith('/api/rpc-configs')) {
      return new Response(
        JSON.stringify({ configs: [{ chainId: 1, url: 'http://my-eth-node:8545', urlRedacted: false }] }),
        { status: 200 },
      );
    }
    if (url.endsWith('/api/chains/custom')) {
      return new Response(JSON.stringify({ chains: [] }), { status: 200 });
    }
    const body = JSON.parse(String(init?.body)) as { id?: number; method: string; params?: unknown[] };
    const call: RpcCall = { method: body.method, params: body.params ?? [] };
    rpcCalls.push(call);
    return new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id ?? 1, result: answer(call) }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fetchImpl);
  const api = new ExplorerApi('http://127.0.0.1:8201', fetchImpl as unknown as typeof fetch);
  return { gateway: new RpcGateway(api, () => 1_000_000), rpcCalls };
}

describe('RpcGateway raw JSON-RPC methods', () => {
  const TX_HASH = `0x${'ab'.repeat(32)}` as const;
  const UNIVERSAL_RESOLVER = '0xeeeeeeee14d718c2b47d9923deab1335e144eeee';

  it('getBlockNumber decodes eth_blockNumber into a number', async () => {
    const { gateway, rpcCalls } = rpcGateway(() => '0x121eac0');
    expect(await gateway.getBlockNumber(1)).toBe(19_000_000);
    expect(rpcCalls).toEqual([{ method: 'eth_blockNumber', params: [] }]);
  });

  it('debugTrace sends debug_traceTransaction without config when omitted', async () => {
    const trace = { failed: false, gas: 21000, structLogs: [] };
    const { gateway, rpcCalls } = rpcGateway(() => trace);
    expect(await gateway.debugTrace(1, TX_HASH)).toEqual(trace);
    expect(rpcCalls).toEqual([{ method: 'debug_traceTransaction', params: [TX_HASH] }]);
  });

  it('debugTrace forwards the tracer config as the second param', async () => {
    const config = { tracer: 'callTracer', timeout: '30s' };
    const { gateway, rpcCalls } = rpcGateway(() => ({ type: 'CALL' }));
    expect(await gateway.debugTrace(1, TX_HASH, config)).toEqual({ type: 'CALL' });
    expect(rpcCalls).toEqual([{ method: 'debug_traceTransaction', params: [TX_HASH, config] }]);
  });

  it('traceReplay sends trace_replayTransaction with the trace type list', async () => {
    const replay = { output: '0x', stateDiff: {} };
    const { gateway, rpcCalls } = rpcGateway(() => replay);
    expect(await gateway.traceReplay(1, TX_HASH, ['stateDiff', 'vmTrace'])).toEqual(replay);
    expect(rpcCalls).toEqual([
      { method: 'trace_replayTransaction', params: [TX_HASH, ['stateDiff', 'vmTrace']] },
    ]);
  });

  it('feeHistory sends hex block count, latest tag and percentiles, preserving hex results', async () => {
    const raw = {
      oldestBlock: '0x5',
      baseFeePerGas: ['0x3b9aca00', '0x3b9aca00'],
      gasUsedRatio: [0.5],
    };
    const { gateway, rpcCalls } = rpcGateway(() => raw);
    expect(await gateway.feeHistory(1, 20, [10, 50, 90])).toEqual(raw);
    expect(rpcCalls).toEqual([
      { method: 'eth_feeHistory', params: ['0x14', 'latest', [10, 50, 90]] },
    ]);
  });

  it('ethGetLogs OR-matches topic0s and hex-encodes the block bounds', async () => {
    const token = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
    const { gateway, rpcCalls } = rpcGateway(() => []);
    expect(
      await gateway.ethGetLogs(1, {
        address: token,
        fromBlock: 100,
        toBlock: 200,
        topic0s: ['0xaa', '0xbb'],
      }),
    ).toEqual([]);
    expect(rpcCalls).toEqual([
      {
        method: 'eth_getLogs',
        params: [
          { address: token, fromBlock: '0x64', toBlock: '0xc8', topics: [['0xaa', '0xbb']] },
        ],
      },
    ]);
  });

  it('ethGetLogs omits address and topics when absent', async () => {
    const { gateway, rpcCalls } = rpcGateway(() => []);
    await gateway.ethGetLogs(1, { fromBlock: 0, toBlock: 15 });
    expect(rpcCalls).toEqual([
      { method: 'eth_getLogs', params: [{ fromBlock: '0x0', toBlock: '0xf' }] },
    ]);
  });

  it('getEnsAddress calls the mainnet universal resolver with the DNS-encoded name', async () => {
    const resolved = getAddress('0xd8da6bf26964af9d7eed9e03e53415d37aa96045');
    const inner = encodeAbiParameters(parseAbiParameters('address'), [resolved]);
    const result = encodeAbiParameters(parseAbiParameters('bytes, address'), [
      inner,
      UNIVERSAL_RESOLVER,
    ]);
    const { gateway, rpcCalls } = rpcGateway(call => (call.method === 'eth_call' ? result : '0x1'));
    expect(await gateway.getEnsAddress(1, 'vitalik.eth')).toBe(resolved);
    const ethCall = rpcCalls.find(entry => entry.method === 'eth_call');
    const request = ethCall?.params[0] as { to?: string; data?: string } | undefined;
    expect(request?.to).toBe(UNIVERSAL_RESOLVER);
    const selector = toFunctionSelector('resolveWithGateways(bytes,bytes,string[])').toLowerCase();
    expect(request?.data?.toLowerCase().startsWith(selector)).toBe(true);
    expect(request?.data?.toLowerCase()).toContain(
      toHex(packetToBytes('vitalik.eth')).slice(2).toLowerCase(),
    );
  });

  it('getEnsAddress returns null when the resolver answers empty data', async () => {
    const result = encodeAbiParameters(parseAbiParameters('bytes, address'), [
      '0x',
      UNIVERSAL_RESOLVER,
    ]);
    const { gateway } = rpcGateway(call => (call.method === 'eth_call' ? result : '0x1'));
    expect(await gateway.getEnsAddress(1, 'unregistered.eth')).toBeNull();
  });
});
