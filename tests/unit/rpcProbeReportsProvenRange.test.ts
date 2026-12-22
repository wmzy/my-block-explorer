import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { testRpcConnection } from '@/util/rpcConfigService';

const URL = 'http://localhost:8545';
const EXPECTED_CHAIN = 1;

const json = (result: unknown) =>
  new Response(JSON.stringify({ jsonrpc: '2.0', result }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });

const makeFetch = (head: number, maxLogsRange: number) => {
  const logCalls: Array<{ from: number; to: number }> = [];
  const impl = vi.fn(async (_url: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { method: string; params: unknown[] };
    switch (body.method) {
      case 'eth_chainId':
        return json(`0x${EXPECTED_CHAIN.toString(16)}`);
      case 'eth_blockNumber':
        return json(`0x${head.toString(16)}`);
      case 'eth_getBlockByNumber':
        return json({ number: body.params[0] });
      case 'eth_getLogs': {
        const range = body.params[0] as { fromBlock: string; toBlock: string };
        const from = Number.parseInt(range.fromBlock, 16);
        const to = Number.parseInt(range.toBlock, 16);
        logCalls.push({ from, to });
        const width = to - from + 1;
        if (width > maxLogsRange) {
          return new Response(
            JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message: 'query returned more than 10000 results' } }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        return json([]);
      }
      default:
        return json(null);
    }
  });
  return { impl: impl as unknown as typeof fetch, logCalls };
};

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('testRpcConnection reports the range it actually proved', () => {
  it('never claims a window larger than the one that answered', async () => {
    const { impl, logCalls } = makeFetch(5_000, 5_000);
    vi.stubGlobal('fetch', impl);

    const result = await testRpcConnection(URL, EXPECTED_CHAIN);

    expect(logCalls[0]).toEqual({ from: 1, to: 5_000 });
    expect(result.maxEventRange).toBe(5_000);
  });

  it('reports the largest range that is fully within the ceiling', async () => {
    const { impl, logCalls } = makeFetch(20_000_000, 2_000);
    vi.stubGlobal('fetch', impl);

    const result = await testRpcConnection(URL, EXPECTED_CHAIN);

    expect(result.status).toBe('success');
    expect(logCalls.map(c => c.to - c.from + 1)).toEqual([10_001, 5_001, 2_001, 1_001]);
    expect(result.maxEventRange).toBe(1_001);
  });

  it('leaves the range unset on a node with no historical data', async () => {
    const impl = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { method: string };
      if (body.method === 'eth_chainId') return json(`0x${EXPECTED_CHAIN.toString(16)}`);
      if (body.method === 'eth_blockNumber') return json('0x14');
      return new Response(
        JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message: 'missing trie node' } }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });
    vi.stubGlobal('fetch', impl);

    const result = await testRpcConnection(URL, EXPECTED_CHAIN);

    expect(result.status).toBe('success');
    expect(result.supportsHistory).toBe(false);
    expect(result.maxEventRange).toBeUndefined();
  });
});
