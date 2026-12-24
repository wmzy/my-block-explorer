import { describe, expect, it, vi } from 'vitest';
import { toFunctionSelector } from 'viem';
import type { CallTraceNode } from '@/util/traceFormat';

const CHAIN_ID = 1;
const TARGET = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const TARGET_LOWER = TARGET.toLowerCase();
const OTHER = '0x3333333333333333333333333333333333333333';
const IMPL = '0x2222222222222222222222222222222222222222';

const BALANCE_OF = toFunctionSelector('balanceOf(address)').toLowerCase();
const TOTAL_SUPPLY = toFunctionSelector('totalSupply()').toLowerCase();

const ERC20_ABI = [
  {
    type: 'function',
    name: 'balanceOf',
    stateMutability: 'view',
    inputs: [{ name: 'account', type: 'address' }],
    outputs: [{ name: '', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'transfer',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'to', type: 'address' },
      { name: 'amount', type: 'uint256' },
    ],
    outputs: [],
  },
];

const IMPL_ABI = [
  {
    type: 'function',
    name: 'totalSupply',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'uint256' }],
  },
];

type Answer = { status: number; body: unknown } | null;

async function fresh() {
  vi.resetModules();
  const [rest, mod] = await Promise.all([import('@/mcp/rest'), import('@/mcp/traceAbiRest')]);
  return { ExplorerApi: rest.ExplorerApi, mod };
}

function apiWith(
  ExplorerApi: typeof import('@/mcp/rest').ExplorerApi,
  handler: (path: string) => Answer,
) {
  const calls: string[] = [];
  const fetchImpl = vi.fn(async (url: string) => {
    const path = new URL(url).pathname;
    calls.push(path);
    const answer = handler(path);
    if (answer === null) throw new TypeError('fetch failed');
    return new Response(JSON.stringify(answer.body), { status: answer.status });
  });
  const api = new ExplorerApi('http://127.0.0.1:8201', fetchImpl);
  return { api, calls };
}

function frame(to: string, selector: string, calls: CallTraceNode[] = []): CallTraceNode {
  return {
    type: 'CALL',
    from: '0x00000000000000000000000000000000000000aa',
    to,
    value: 0n,
    gas: null,
    gasUsed: null,
    input: `${selector}${'0'.repeat(64)}`,
    output: '0x',
    selector,
    error: null,
    revertReason: null,
    depth: 1,
    calls,
  };
}

const sourcePath = (address: string): string =>
  `/api/chains/${CHAIN_ID}/contracts/${address}/source`;

describe('fetchExplorerAbi', () => {
  it('parses a JSON-string ABI, reports metadata, and caches found rows (case-insensitive key)', async () => {
    const { ExplorerApi, mod } = await fresh();
    const { api, calls } = apiWith(ExplorerApi, () => ({
      status: 200,
      body: {
        contractSource: {
          abi: JSON.stringify(ERC20_ABI),
          name: 'USDC',
          verificationStatus: 'verified',
          implementationAddress: IMPL,
        },
      },
    }));
    const first = await mod.fetchExplorerAbi(api, CHAIN_ID, TARGET);
    expect(first).toEqual({
      kind: 'found',
      abi: ERC20_ABI,
      name: 'USDC',
      status: 'verified',
      implementationAddress: IMPL,
    });
    expect(calls).toEqual([sourcePath(TARGET)]);
    const second = await mod.fetchExplorerAbi(api, CHAIN_ID, TARGET_LOWER);
    expect(second).toEqual(first);
    expect(calls).toHaveLength(1);
  });

  it('accepts an array ABI as-is and turns missing or invalid metadata into nulls', async () => {
    const { ExplorerApi, mod } = await fresh();
    const { api } = apiWith(ExplorerApi, path => {
      if (path === sourcePath(TARGET_LOWER)) {
        return { status: 200, body: { contractSource: { abi: ERC20_ABI } } };
      }
      return {
        status: 200,
        body: {
          contractSource: {
            abi: '{"not":"an array"}',
            verificationStatus: 7,
            implementationAddress: 'not-an-address',
            implementationAddresses: ['garbage', IMPL],
          },
        },
      };
    });
    expect(await mod.fetchExplorerAbi(api, CHAIN_ID, TARGET_LOWER)).toEqual({
      kind: 'found',
      abi: ERC20_ABI,
      name: null,
      status: null,
      implementationAddress: null,
    });
    expect(await mod.fetchExplorerAbi(api, CHAIN_ID, OTHER)).toEqual({
      kind: 'found',
      abi: null,
      name: null,
      status: null,
      implementationAddress: IMPL,
    });
  });

  it('returns a found row with all-null fields when contractSource is null', async () => {
    const { ExplorerApi, mod } = await fresh();
    const { api } = apiWith(ExplorerApi, () => ({ status: 200, body: { contractSource: null } }));
    expect(await mod.fetchExplorerAbi(api, CHAIN_ID, TARGET)).toEqual({
      kind: 'found',
      abi: null,
      name: null,
      status: null,
      implementationAddress: null,
    });
  });

  it('treats not_a_contract and plain 404 answers as missing and caches them', async () => {
    const { ExplorerApi, mod } = await fresh();
    const first = apiWith(ExplorerApi, () => ({
      status: 404,
      body: { error: 'not_found', code: 'not_a_contract', message: 'no deployed code' },
    }));
    expect(await mod.fetchExplorerAbi(first.api, CHAIN_ID, TARGET)).toEqual({ kind: 'missing' });
    expect(await mod.fetchExplorerAbi(first.api, CHAIN_ID, TARGET)).toEqual({ kind: 'missing' });
    expect(first.calls).toHaveLength(1);

    const second = apiWith(ExplorerApi, () => ({
      status: 404,
      body: { error: 'not_found', message: 'no such row' },
    }));
    expect(await mod.fetchExplorerAbi(second.api, CHAIN_ID, OTHER)).toEqual({ kind: 'missing' });
    expect(second.calls).toHaveLength(1);
  });

  it('does not cache backend errors: the next call retries and can succeed', async () => {
    const { ExplorerApi, mod } = await fresh();
    let failing = true;
    const { api, calls } = apiWith(ExplorerApi, () => {
      if (failing) return { status: 500, body: { error: 'internal_error', message: 'boom' } };
      return { status: 200, body: { contractSource: { abi: ERC20_ABI } } };
    });
    const first = await mod.fetchExplorerAbi(api, CHAIN_ID, TARGET);
    expect(first.kind).toBe('error');
    if (first.kind === 'error') expect(first.message).toContain('500');
    failing = false;
    expect(await mod.fetchExplorerAbi(api, CHAIN_ID, TARGET)).toMatchObject({
      kind: 'found',
      abi: ERC20_ABI,
    });
    expect(calls).toHaveLength(2);
  });

  it('reports an unreachable backend with redacted URLs and retries next time', async () => {
    const { ExplorerApi, mod } = await fresh();
    const { api, calls } = apiWith(ExplorerApi, () => null);
    const first = await mod.fetchExplorerAbi(api, CHAIN_ID, TARGET);
    expect(first.kind).toBe('error');
    if (first.kind === 'error') {
      expect(first.message).toContain('Explorer backend unreachable');
      expect(first.message).toContain('http://127.0.0.1:8201/…');
      expect(first.message).toContain('fetch failed');
    }
    await mod.fetchExplorerAbi(api, CHAIN_ID, TARGET);
    expect(calls).toHaveLength(2);
  });

  it('shares one in-flight request between concurrent callers', async () => {
    const { ExplorerApi, mod } = await fresh();
    let release: () => void = () => {};
    const gate = new Promise<void>(resolve => {
      release = resolve;
    });
    const fetchImpl = vi.fn(async () => {
      await gate;
      return new Response(JSON.stringify({ contractSource: { abi: ERC20_ABI } }), { status: 200 });
    });
    const api = new ExplorerApi('http://127.0.0.1:8201', fetchImpl);
    const pending = Promise.all([
      mod.fetchExplorerAbi(api, CHAIN_ID, TARGET),
      mod.fetchExplorerAbi(api, CHAIN_ID, TARGET_LOWER),
    ]);
    release();
    const [a, b] = await pending;
    expect(a).toEqual(b);
    expect(a).toMatchObject({ kind: 'found', abi: ERC20_ABI });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe('resolveTraceAbiLookup', () => {
  it('resolves a verified candidate labelled with the verification status', async () => {
    const { ExplorerApi, mod } = await fresh();
    const { api, calls } = apiWith(ExplorerApi, path =>
      path === sourcePath(TARGET_LOWER)
        ? {
            status: 200,
            body: {
              contractSource: {
                abi: JSON.stringify(ERC20_ABI),
                name: 'USDC',
                verificationStatus: 'verified',
              },
            },
          }
        : { status: 404, body: { error: 'not_found', code: 'not_a_contract' } },
    );
    const { lookup, summary } = await mod.resolveTraceAbiLookup(
      api,
      CHAIN_ID,
      frame(TARGET, BALANCE_OF),
    );
    expect(summary).toEqual({ addressesChecked: 1, addressesWithAbi: 1, errors: [] });
    expect(lookup(TARGET_LOWER)).toEqual([{ abi: ERC20_ABI, kind: 'verified', label: 'verified' }]);
    expect(lookup(OTHER)).toBeUndefined();
    expect(calls).toEqual([sourcePath(TARGET_LOWER)]);
  });

  it('falls back to the default verified label when the row has no status', async () => {
    const { ExplorerApi, mod } = await fresh();
    const { api } = apiWith(ExplorerApi, () => ({
      status: 200,
      body: { contractSource: { abi: ERC20_ABI } },
    }));
    const { lookup } = await mod.resolveTraceAbiLookup(api, CHAIN_ID, frame(TARGET, BALANCE_OF));
    expect(lookup(TARGET_LOWER)).toEqual([{ abi: ERC20_ABI, kind: 'verified', label: 'verified' }]);
  });

  it('uses the implementation ABI when the own ABI is missing', async () => {
    const { ExplorerApi, mod } = await fresh();
    const { api, calls } = apiWith(ExplorerApi, path => {
      if (path === sourcePath(TARGET_LOWER)) {
        return {
          status: 200,
          body: {
            contractSource: {
              abi: null,
              name: 'Proxy',
              implementationAddress: 'not-an-address',
              implementationAddresses: ['garbage', IMPL],
            },
          },
        };
      }
      if (path === sourcePath(IMPL)) {
        return { status: 200, body: { contractSource: { abi: IMPL_ABI } } };
      }
      return { status: 404, body: { error: 'not_found' } };
    });
    const { lookup, summary } = await mod.resolveTraceAbiLookup(
      api,
      CHAIN_ID,
      frame(TARGET, TOTAL_SUPPLY),
    );
    expect(summary).toEqual({ addressesChecked: 1, addressesWithAbi: 1, errors: [] });
    expect(lookup(TARGET_LOWER)).toEqual([
      { abi: IMPL_ABI, kind: 'implementation', label: 'implementation 0x2222…2222' },
    ]);
    expect(calls).toEqual([sourcePath(TARGET_LOWER), sourcePath(IMPL)]);
  });

  it('appends the implementation candidate when the own ABI misses a called selector', async () => {
    const { ExplorerApi, mod } = await fresh();
    const { api, calls } = apiWith(ExplorerApi, path => {
      if (path === sourcePath(TARGET_LOWER)) {
        return {
          status: 200,
          body: {
            contractSource: {
              abi: ERC20_ABI,
              verificationStatus: 'verified',
              implementationAddress: IMPL,
            },
          },
        };
      }
      if (path === sourcePath(IMPL)) {
        return { status: 200, body: { contractSource: { abi: IMPL_ABI } } };
      }
      return { status: 404, body: { error: 'not_found' } };
    });
    const { lookup, summary } = await mod.resolveTraceAbiLookup(
      api,
      CHAIN_ID,
      frame(TARGET, TOTAL_SUPPLY),
    );
    expect(summary.addressesWithAbi).toBe(1);
    expect(lookup(TARGET_LOWER)).toEqual([
      { abi: ERC20_ABI, kind: 'verified', label: 'verified' },
      { abi: IMPL_ABI, kind: 'implementation', label: 'implementation 0x2222…2222' },
    ]);
    expect(calls).toHaveLength(2);
  });

  it('skips the implementation when the own ABI covers every selector of the target', async () => {
    const { ExplorerApi, mod } = await fresh();
    const { api, calls } = apiWith(ExplorerApi, path =>
      path === sourcePath(TARGET_LOWER)
        ? {
            status: 200,
            body: {
              contractSource: {
                abi: ERC20_ABI,
                verificationStatus: 'verified',
                implementationAddress: IMPL,
              },
            },
          }
        : { status: 404, body: { error: 'not_found', code: 'not_a_contract' } },
    );
    const { lookup } = await mod.resolveTraceAbiLookup(api, CHAIN_ID, frame(TARGET, BALANCE_OF));
    expect(lookup(TARGET_LOWER)).toEqual([{ abi: ERC20_ABI, kind: 'verified', label: 'verified' }]);
    expect(calls).toEqual([sourcePath(TARGET_LOWER)]);
  });

  it('treats not_a_contract and 404 as missing without errors and caches the result', async () => {
    const { ExplorerApi, mod } = await fresh();
    const { api, calls } = apiWith(ExplorerApi, () => ({
      status: 404,
      body: { error: 'not_found', code: 'not_a_contract', message: 'no deployed code' },
    }));
    const root = frame(TARGET, BALANCE_OF, [frame(OTHER, TOTAL_SUPPLY)]);
    const first = await mod.resolveTraceAbiLookup(api, CHAIN_ID, root);
    expect(first.summary).toEqual({ addressesChecked: 2, addressesWithAbi: 0, errors: [] });
    expect(first.lookup(TARGET_LOWER)).toBeUndefined();
    expect(first.lookup(OTHER)).toBeUndefined();
    const second = await mod.resolveTraceAbiLookup(api, CHAIN_ID, root);
    expect(second.summary).toEqual({ addressesChecked: 2, addressesWithAbi: 0, errors: [] });
    expect(calls).toHaveLength(2);
  });

  it('stops querying once the backend is unreachable and still returns what was gathered', async () => {
    const { ExplorerApi, mod } = await fresh();
    const { api, calls } = apiWith(ExplorerApi, () => null);
    const root = frame(TARGET, BALANCE_OF, [frame(OTHER, TOTAL_SUPPLY)]);
    const { lookup, summary } = await mod.resolveTraceAbiLookup(api, CHAIN_ID, root);
    expect(calls).toHaveLength(1);
    expect(summary.addressesChecked).toBe(1);
    expect(summary.addressesWithAbi).toBe(0);
    expect(summary.errors).toHaveLength(1);
    expect(summary.errors[0]).toContain('Explorer backend unreachable');
    expect(summary.errors[0]).toContain('0xa0b8…eb48');
    expect(lookup(TARGET_LOWER)).toBeUndefined();
    expect(lookup(OTHER)).toBeUndefined();
  });

  it('keeps earlier candidates when a later address is unreachable, then stops', async () => {
    const { ExplorerApi, mod } = await fresh();
    const { api, calls } = apiWith(ExplorerApi, path => {
      if (path === sourcePath(TARGET_LOWER)) {
        return {
          status: 200,
          body: { contractSource: { abi: ERC20_ABI, verificationStatus: 'verified' } },
        };
      }
      return null;
    });
    const root = frame(TARGET, BALANCE_OF, [
      frame(OTHER, TOTAL_SUPPLY, [frame(IMPL, TOTAL_SUPPLY)]),
    ]);
    const { lookup, summary } = await mod.resolveTraceAbiLookup(api, CHAIN_ID, root);
    expect(calls).toHaveLength(2);
    expect(summary.addressesChecked).toBe(2);
    expect(summary.addressesWithAbi).toBe(1);
    expect(summary.errors).toHaveLength(1);
    expect(lookup(TARGET_LOWER)).toEqual([{ abi: ERC20_ABI, kind: 'verified', label: 'verified' }]);
    expect(lookup(OTHER)).toBeUndefined();
    expect(lookup(IMPL)).toBeUndefined();
  });

  it('caps recorded lookup errors at 5 while continuing past non-unreachable failures', async () => {
    const { ExplorerApi, mod } = await fresh();
    const addressOf = (index: number): string => `0x${index.toString(16).padStart(40, '0')}`;
    const targets = Array.from({ length: 7 }, (_, index) => addressOf(index + 1));
    const { api, calls } = apiWith(ExplorerApi, () => ({
      status: 500,
      body: { error: 'internal_error', message: 'boom' },
    }));
    const root = frame(
      targets[0],
      BALANCE_OF,
      targets.slice(1).map(t => frame(t, BALANCE_OF)),
    );
    const { summary } = await mod.resolveTraceAbiLookup(api, CHAIN_ID, root);
    expect(calls).toHaveLength(7);
    expect(summary.addressesChecked).toBe(7);
    expect(summary.addressesWithAbi).toBe(0);
    expect(summary.errors).toHaveLength(5);
  });

  it('looks up at most 25 addresses and explains the cap', async () => {
    const { ExplorerApi, mod } = await fresh();
    const addressOf = (index: number): string => `0x${index.toString(16).padStart(40, '0')}`;
    const targets = Array.from({ length: 30 }, (_, index) => addressOf(index + 1));
    const { api, calls } = apiWith(ExplorerApi, () => ({
      status: 200,
      body: { contractSource: { abi: ERC20_ABI, verificationStatus: 'verified' } },
    }));
    const root = frame(
      targets[0],
      BALANCE_OF,
      targets.slice(1).map(t => frame(t, BALANCE_OF)),
    );
    const { lookup, summary } = await mod.resolveTraceAbiLookup(api, CHAIN_ID, root);
    expect(summary.addressesChecked).toBe(25);
    expect(summary.addressesWithAbi).toBe(25);
    expect(summary.errors).toEqual(['Only the first 25 of 30 addresses were looked up']);
    expect(calls).toHaveLength(25);
    expect(lookup(targets[24])).toBeDefined();
    expect(lookup(targets[25])).toBeUndefined();
    expect(calls).not.toContain(sourcePath(targets[29]));
  });
});
