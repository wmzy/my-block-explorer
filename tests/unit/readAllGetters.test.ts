import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createPublicClient,
  custom,
  decodeFunctionData,
  encodeErrorResult,
  encodeFunctionData,
  encodeFunctionResult,
  multicall3Abi,
  parseAbi,
  RpcRequestError,
  type Hex,
} from 'viem';
import { parseContractFunctionsUnified, type EnhancedContractFunction } from '@/util/contractAbi';
import { MULTICALL3_ADDRESS } from '@/util/multicall';
import {
  pickZeroArgGetters,
  readAllZeroArgGetters,
  type GetterReadOutcome,
} from '@/util/readAllGetters';
import { createRpcClient } from '@/util/realTimeData';

vi.mock('@/util/realTimeData', () => ({ createRpcClient: vi.fn() }));

const CHAIN_ID = 1;
const CONTRACT = '0x1111111111111111111111111111111111111111';

type RpcRequest = { method: string; params: readonly unknown[] };
type RpcResponder = (request: RpcRequest) => unknown | Promise<unknown>;
type EthCall = { to: string; data: Hex; block: unknown };
type Aggregate3Outcome = { success: boolean; returnData: Hex };

const asEthCall = (params: readonly unknown[]): EthCall => {
  const [tx, block] = params as [{ to?: string; data: Hex }, unknown];
  return { to: tx.to ?? '', data: tx.data, block };
};

/** Real viem client over an in-memory RPC: records every request, answers via `respond`. */
const installRpc = (respond: RpcResponder): RpcRequest[] => {
  const requests: RpcRequest[] = [];
  const request = async ({ method, params }: { method: string; params?: unknown[] }) => {
    const recorded: RpcRequest = { method, params: params ?? [] };
    requests.push(recorded);
    return respond(recorded);
  };
  vi.mocked(createRpcClient).mockResolvedValue(
    createPublicClient({ transport: custom({ request }) }),
  );
  return requests;
};

const aggregate3Calls = (data: Hex) => {
  const decoded = decodeFunctionData({ abi: multicall3Abi, data });
  if (decoded.functionName !== 'aggregate3') {
    throw new Error(`unexpected multicall function ${decoded.functionName}`);
  }
  return decoded.args[0];
};

const aggregate3Reply = (results: readonly Aggregate3Outcome[]): Hex =>
  encodeFunctionResult({ abi: multicall3Abi, functionName: 'aggregate3', result: results });

const functionsFrom = (abi: unknown): EnhancedContractFunction[] =>
  parseContractFunctionsUnified(JSON.stringify(abi), undefined);

const guessedGetter = (
  selector: `0x${string}`,
  overrides: Partial<EnhancedContractFunction> = {},
): EnhancedContractFunction => ({
  name: selector,
  type: 'function',
  inputs: [],
  outputs: [],
  stateMutability: 'view',
  selector,
  interactionType: 'read',
  source: 'impl',
  guessed: true,
  ...overrides,
});

const successValue = (outcome: GetterReadOutcome): unknown => {
  if (outcome.status !== 'success') throw new Error(`expected success, got ${outcome.reason}`);
  return outcome.value;
};

const failureReason = (outcome: GetterReadOutcome): string => {
  if (outcome.status !== 'failure')
    throw new Error(`expected failure, got ${String(outcome.value)}`);
  return outcome.reason;
};

describe('readAllZeroArgGetters', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('reads 20 zero-arg getters with a single aggregate3 eth_call', async () => {
    const abi = parseAbi([
      'function g0() view returns (uint256)',
      'function g1() view returns (uint256)',
      'function g2() view returns (uint256)',
      'function g3() view returns (uint256)',
      'function g4() view returns (uint256)',
      'function g5() view returns (uint256)',
      'function g6() view returns (uint256)',
      'function g7() view returns (uint256)',
      'function g8() view returns (uint256)',
      'function g9() view returns (uint256)',
      'function g10() view returns (uint256)',
      'function g11() view returns (uint256)',
      'function g12() view returns (uint256)',
      'function g13() view returns (uint256)',
      'function g14() view returns (uint256)',
      'function g15() view returns (uint256)',
      'function g16() view returns (uint256)',
      'function g17() view returns (uint256)',
      'function g18() view returns (uint256)',
      'function g19() view returns (uint256)',
    ]);
    const names = abi.map(item => item.name);
    const dataByName = new Map<Hex, (typeof names)[number]>(
      names.map(name => [encodeFunctionData({ abi, functionName: name, args: [] }), name]),
    );
    const requests = installRpc(request => {
      const outcomes = aggregate3Calls(asEthCall(request.params).data).map(({ callData }) => {
        const name = dataByName.get(callData);
        if (name === undefined) throw new Error(`unexpected calldata ${callData}`);
        return {
          success: true,
          returnData: encodeFunctionResult({
            abi,
            functionName: name,
            result: BigInt(name.slice(1)),
          }),
        };
      });
      return aggregate3Reply(outcomes);
    });

    const result = await readAllZeroArgGetters({
      chainId: CHAIN_ID,
      contractAddress: CONTRACT,
      functions: functionsFrom(abi),
      abi,
    });

    expect(requests).toHaveLength(1);
    expect(requests[0].method).toBe('eth_call');
    expect(asEthCall(requests[0].params).to).toBe(MULTICALL3_ADDRESS);
    expect(result.mode).toBe('multicall');
    expect(result.requestCount).toBe(1);
    expect(result.items).toHaveLength(20);
    expect(result.items.map(item => item.func.name)).toEqual(names);
    expect(result.items.map(item => String(successValue(item.outcome)))).toEqual(
      names.map(name => name.slice(1)),
    );
  });

  it('keeps successful values and per-item revert reasons in one aggregate3 call', async () => {
    const abi = parseAbi([
      'function a() view returns (uint256)',
      'function b() view returns (uint256)',
      'function c() view returns (uint256)',
      'function d() view returns (uint256)',
      'error Boom(uint256)',
    ]);
    const errorAbi = parseAbi(['error Error(string)']);
    const boomAbi = parseAbi(['error Boom(uint256)']);
    const requests = installRpc(() =>
      aggregate3Reply([
        {
          success: true,
          returnData: encodeFunctionResult({ abi, functionName: 'a', result: 42n }),
        },
        {
          success: false,
          returnData: encodeErrorResult({ abi: errorAbi, errorName: 'Error', args: ['nope'] }),
        },
        {
          success: false,
          returnData: encodeErrorResult({ abi: boomAbi, errorName: 'Boom', args: [7n] }),
        },
        { success: false, returnData: '0x' },
      ]),
    );

    const result = await readAllZeroArgGetters({
      chainId: CHAIN_ID,
      contractAddress: CONTRACT,
      functions: functionsFrom(abi),
      abi,
    });

    expect(requests).toHaveLength(1);
    expect(asEthCall(requests[0].params).to).toBe(MULTICALL3_ADDRESS);
    expect(result.mode).toBe('multicall');
    expect(result.requestCount).toBe(1);
    expect(result.items[0].outcome).toEqual({ status: 'success', value: '42' });
    expect(result.items[1].outcome).toEqual({ status: 'failure', reason: 'nope' });
    expect(result.items[2].outcome).toEqual({ status: 'failure', reason: 'Boom(7)' });
    expect(failureReason(result.items[3].outcome).length).toBeGreaterThan(0);
  });

  it('formats Error, Panic, unknown and empty revert payloads', async () => {
    const abi = parseAbi([
      'function a() view returns (uint256)',
      'function b() view returns (uint256)',
      'function c() view returns (uint256)',
      'function d() view returns (uint256)',
      'function e() view returns (uint256)',
      'function f() view returns (uint256)',
    ]);
    const errorAbi = parseAbi(['error Error(string)']);
    const panicAbi = parseAbi(['error Panic(uint256)']);
    const unknownData = `0xdeadbeef${'00'.repeat(36)}` as Hex;
    installRpc(() =>
      aggregate3Reply([
        {
          success: false,
          returnData: encodeErrorResult({ abi: errorAbi, errorName: 'Error', args: [''] }),
        },
        {
          success: false,
          returnData: encodeErrorResult({ abi: panicAbi, errorName: 'Panic', args: [0x11n] }),
        },
        {
          success: false,
          returnData: encodeErrorResult({ abi: panicAbi, errorName: 'Panic', args: [1n] }),
        },
        { success: false, returnData: unknownData },
        { success: false, returnData: '0x' },
        { success: false, returnData: '0x1234' },
      ]),
    );

    const result = await readAllZeroArgGetters({
      chainId: CHAIN_ID,
      contractAddress: CONTRACT,
      functions: functionsFrom(abi),
      abi,
    });

    expect(result.items.map(item => item.outcome)).toEqual([
      { status: 'failure', reason: 'Error (no reason)' },
      { status: 'failure', reason: 'Panic(0x11)' },
      { status: 'failure', reason: 'Panic(0x01)' },
      {
        status: 'failure',
        reason: `reverted: ${unknownData.slice(0, 71)}...`,
      },
      { status: 'failure', reason: 'reverted (no reason)' },
      { status: 'failure', reason: 'reverted: 0x1234' },
    ]);
  });

  it('falls back to individual calls when Multicall3 has no code', async () => {
    const abi = parseAbi([
      'function g0() view returns (uint256)',
      'function g1() view returns (uint256)',
      'function g2() view returns (uint256)',
    ]);
    const names = abi.map(item => item.name);
    const dataByName = new Map<Hex, (typeof names)[number]>(
      names.map(name => [encodeFunctionData({ abi, functionName: name, args: [] }), name]),
    );
    const errorAbi = parseAbi(['error Error(string)']);
    const requests = installRpc(request => {
      const call = asEthCall(request.params);
      if (call.to === MULTICALL3_ADDRESS) {
        return '0x';
      }
      const name = dataByName.get(call.data);
      if (name === undefined) throw new Error(`unexpected calldata ${call.data}`);
      if (name === 'g1') {
        // A node's JSON-RPC revert response, as viem's HTTP transport surfaces it.
        throw new RpcRequestError({
          body: { method: 'eth_call' },
          error: {
            code: 3,
            message: 'execution reverted',
            data: encodeErrorResult({ abi: errorAbi, errorName: 'Error', args: ['nope'] }),
          },
          url: 'http://localhost:8545',
        });
      }
      return encodeFunctionResult({ abi, functionName: name, result: BigInt(name.slice(1)) });
    });

    const result = await readAllZeroArgGetters({
      chainId: CHAIN_ID,
      contractAddress: CONTRACT,
      functions: functionsFrom(abi),
      abi,
      blockNumber: 9n,
    });

    expect(result.mode).toBe('individual');
    expect(result.requestCount).toBe(3);
    expect(result.items.map(item => item.func.name)).toEqual(['g0', 'g1', 'g2']);
    expect(result.items[0].outcome).toEqual({ status: 'success', value: '0' });
    expect(result.items[2].outcome).toEqual({ status: 'success', value: '2' });
    const reason = failureReason(result.items[1].outcome);
    expect(reason).toMatch(/revert/i);
    expect(reason).toContain('nope');
    expect(requests.every(request => request.method === 'eth_call')).toBe(true);
    expect(requests.map(request => asEthCall(request.params).block)).toEqual([
      '0x9',
      '0x9',
      '0x9',
      '0x9',
    ]);
  });

  it('falls back when the aggregate3 reply cannot be decoded', async () => {
    const abi = parseAbi(['function a() view returns (uint256)']);
    const encoded = encodeFunctionResult({ abi, functionName: 'a', result: 3n });
    const requests = installRpc(request =>
      asEthCall(request.params).to === MULTICALL3_ADDRESS ? '0x1234' : encoded,
    );

    const result = await readAllZeroArgGetters({
      chainId: CHAIN_ID,
      contractAddress: CONTRACT,
      functions: functionsFrom(abi),
      abi,
    });

    expect(requests).toHaveLength(2);
    expect(result.mode).toBe('individual');
    expect(result.requestCount).toBe(1);
    expect(result.items[0].outcome).toEqual({ status: 'success', value: '3' });
  });

  it('falls back when aggregate3 returns fewer results than were sent', async () => {
    const abi = parseAbi([
      'function a() view returns (uint256)',
      'function b() view returns (uint256)',
    ]);
    const names = abi.map(item => item.name);
    const dataByName = new Map<Hex, (typeof names)[number]>(
      names.map(name => [encodeFunctionData({ abi, functionName: name, args: [] }), name]),
    );
    const encodedA = encodeFunctionResult({ abi, functionName: 'a', result: 1n });
    const encodedB = encodeFunctionResult({ abi, functionName: 'b', result: 2n });
    const requests = installRpc(request => {
      const call = asEthCall(request.params);
      if (call.to === MULTICALL3_ADDRESS) {
        return aggregate3Reply([{ success: true, returnData: encodedA }]);
      }
      return dataByName.get(call.data) === 'a' ? encodedA : encodedB;
    });

    const result = await readAllZeroArgGetters({
      chainId: CHAIN_ID,
      contractAddress: CONTRACT,
      functions: functionsFrom(abi),
      abi,
    });

    expect(requests).toHaveLength(3);
    expect(result.mode).toBe('individual');
    expect(result.requestCount).toBe(2);
    expect(result.items.map(item => item.outcome)).toEqual([
      { status: 'success', value: '1' },
      { status: 'success', value: '2' },
    ]);
  });

  it('falls back when the aggregate3 eth_call itself fails', async () => {
    const abi = parseAbi(['function a() view returns (uint256)']);
    const encoded = encodeFunctionResult({ abi, functionName: 'a', result: 4n });
    const requests = installRpc(request => {
      if (asEthCall(request.params).to === MULTICALL3_ADDRESS) {
        throw new RpcRequestError({
          body: { method: 'eth_call' },
          error: { code: 3, message: 'execution reverted' },
          url: 'http://localhost:8545',
        });
      }
      return encoded;
    });

    const result = await readAllZeroArgGetters({
      chainId: CHAIN_ID,
      contractAddress: CONTRACT,
      functions: functionsFrom(abi),
      abi,
    });

    expect(requests).toHaveLength(2);
    expect(result.mode).toBe('individual');
    expect(result.requestCount).toBe(1);
    expect(result.items[0].outcome).toEqual({ status: 'success', value: '4' });
  });

  it('reports an encode failure inline and excludes the getter from aggregate3', async () => {
    const contractAbi = parseAbi(['function present() view returns (uint256)']);
    const proxyAbi = parseAbi(['function ghost() view returns (uint256)']);
    const functions = parseContractFunctionsUnified(
      JSON.stringify(proxyAbi),
      JSON.stringify(contractAbi),
    );
    let sentCount = 0;
    const requests = installRpc(request => {
      sentCount = aggregate3Calls(asEthCall(request.params).data).length;
      return aggregate3Reply([
        {
          success: true,
          returnData: encodeFunctionResult({
            abi: contractAbi,
            functionName: 'present',
            result: 5n,
          }),
        },
      ]);
    });

    const result = await readAllZeroArgGetters({
      chainId: CHAIN_ID,
      contractAddress: CONTRACT,
      functions,
      abi: contractAbi,
    });

    expect(requests).toHaveLength(1);
    expect(sentCount).toBe(1);
    expect(result.mode).toBe('multicall');
    expect(result.requestCount).toBe(1);
    expect(result.items.map(item => item.func.name)).toEqual(['present', 'ghost']);
    expect(result.items[0].outcome).toEqual({ status: 'success', value: '5' });
    expect(failureReason(result.items[1].outcome)).toMatch(/^cannot encode call: \S/);
  });

  it('reports an inline failure when return data cannot be decoded', async () => {
    const abi = parseAbi(['function a() view returns (uint256)']);
    const requests = installRpc(() => aggregate3Reply([{ success: true, returnData: '0x' }]));

    const result = await readAllZeroArgGetters({
      chainId: CHAIN_ID,
      contractAddress: CONTRACT,
      functions: functionsFrom(abi),
      abi,
    });

    expect(requests).toHaveLength(1);
    expect(result.mode).toBe('multicall');
    expect(result.requestCount).toBe(1);
    expect(failureReason(result.items[0].outcome)).toMatch(/^cannot decode return data: .+/);
  });

  it('returns raw hex for a verified getter with no declared outputs', async () => {
    const abi = parseAbi(['function ping() view']);
    const requests = installRpc(() => aggregate3Reply([{ success: true, returnData: '0x1234' }]));

    const result = await readAllZeroArgGetters({
      chainId: CHAIN_ID,
      contractAddress: CONTRACT,
      functions: functionsFrom(abi),
      abi,
    });

    expect(requests).toHaveLength(1);
    expect(result.items[0].outcome).toEqual({ status: 'success', value: '0x1234' });
  });

  it('reads a guessed getter by its selector and returns raw return data', async () => {
    const guessed = guessedGetter('0xdeadbeef');
    let sentCalls: ReturnType<typeof aggregate3Calls> = [];
    const requests = installRpc(request => {
      sentCalls = aggregate3Calls(asEthCall(request.params).data);
      return aggregate3Reply([{ success: true, returnData: '0x1234' }]);
    });

    const result = await readAllZeroArgGetters({
      chainId: CHAIN_ID,
      contractAddress: CONTRACT,
      functions: [guessed],
      abi: [],
    });

    expect(requests).toHaveLength(1);
    expect(sentCalls).toEqual([{ target: CONTRACT, allowFailure: true, callData: '0xdeadbeef' }]);
    expect(result).toEqual({
      mode: 'multicall',
      requestCount: 1,
      items: [{ func: guessed, outcome: { status: 'success', value: '0x1234' } }],
    });
  });

  it('normalizes an upper-case guessed selector', async () => {
    let sentCalls: ReturnType<typeof aggregate3Calls> = [];
    const requests = installRpc(request => {
      sentCalls = aggregate3Calls(asEthCall(request.params).data);
      return aggregate3Reply([{ success: true, returnData: '0x' }]);
    });

    await readAllZeroArgGetters({
      chainId: CHAIN_ID,
      contractAddress: CONTRACT,
      functions: [guessedGetter('0xDEADBEEF')],
      abi: [],
    });

    expect(requests).toHaveLength(1);
    expect(sentCalls[0].callData).toBe('0xdeadbeef');
  });

  it('fails an invalid guessed selector inline without any RPC', async () => {
    const result = await readAllZeroArgGetters({
      chainId: CHAIN_ID,
      contractAddress: CONTRACT,
      functions: [guessedGetter('0xdead')],
      abi: [],
    });

    expect(createRpcClient).not.toHaveBeenCalled();
    expect(result).toEqual({
      mode: 'multicall',
      requestCount: 0,
      items: [
        {
          func: guessedGetter('0xdead'),
          outcome: { status: 'failure', reason: 'cannot encode call: invalid selector 0xdead' },
        },
      ],
    });
  });

  it('reads a guessed getter with a raw eth_call in individual fallback mode', async () => {
    const calls: EthCall[] = [];
    const requests = installRpc(request => {
      const call = asEthCall(request.params);
      calls.push(call);
      return call.to === MULTICALL3_ADDRESS ? '0x' : '0xabcd';
    });

    const result = await readAllZeroArgGetters({
      chainId: CHAIN_ID,
      contractAddress: CONTRACT,
      functions: [guessedGetter('0xdeadbeef')],
      abi: [],
      blockNumber: 7n,
    });

    expect(requests).toHaveLength(2);
    expect(calls[1]).toEqual({ to: CONTRACT, data: '0xdeadbeef', block: '0x7' });
    expect(result.mode).toBe('individual');
    expect(result.requestCount).toBe(1);
    expect(result.items[0].outcome).toEqual({ status: 'success', value: '0xabcd' });
  });

  it('decodes a custom revert error in individual mode through the ABI', async () => {
    const abi = parseAbi(['error Boom(uint256)']);
    const requests = installRpc(request => {
      if (asEthCall(request.params).to === MULTICALL3_ADDRESS) {
        return '0x';
      }
      throw new RpcRequestError({
        body: { method: 'eth_call' },
        error: {
          code: 3,
          message: 'execution reverted',
          data: encodeErrorResult({ abi, errorName: 'Boom', args: [7n] }),
        },
        url: 'http://localhost:8545',
      });
    });

    const result = await readAllZeroArgGetters({
      chainId: CHAIN_ID,
      contractAddress: CONTRACT,
      functions: [guessedGetter('0xdeadbeef')],
      abi,
    });

    expect(requests).toHaveLength(2);
    expect(result.mode).toBe('individual');
    expect(result.requestCount).toBe(1);
    expect(failureReason(result.items[0].outcome)).toBe('ContractFunctionReverted: Boom(7)');
  });

  it('caps individual fallback concurrency at four', async () => {
    const abi = parseAbi([
      'function g0() view returns (uint256)',
      'function g1() view returns (uint256)',
      'function g2() view returns (uint256)',
      'function g3() view returns (uint256)',
      'function g4() view returns (uint256)',
      'function g5() view returns (uint256)',
      'function g6() view returns (uint256)',
      'function g7() view returns (uint256)',
      'function g8() view returns (uint256)',
      'function g9() view returns (uint256)',
    ]);
    const encoded = encodeFunctionResult({ abi, functionName: 'g0', result: 1n });
    let inFlight = 0;
    let maxInFlight = 0;
    const requests = installRpc(async request => {
      if (asEthCall(request.params).to === MULTICALL3_ADDRESS) {
        return '0x';
      }
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      inFlight -= 1;
      return encoded;
    });

    const result = await readAllZeroArgGetters({
      chainId: CHAIN_ID,
      contractAddress: CONTRACT,
      functions: functionsFrom(abi),
      abi,
    });

    expect(requests).toHaveLength(11);
    expect(result.mode).toBe('individual');
    expect(result.requestCount).toBe(10);
    expect(maxInFlight).toBe(4);
    expect(result.items.every(item => item.outcome.status === 'success')).toBe(true);
  });

  it('returns every getter as a failure when the RPC client cannot be created', async () => {
    vi.mocked(createRpcClient).mockRejectedValue(new Error('rpc unavailable'));
    const abi = parseAbi([
      'function a() view returns (uint256)',
      'function b() view returns (uint256)',
    ]);

    const result = await readAllZeroArgGetters({
      chainId: CHAIN_ID,
      contractAddress: CONTRACT,
      functions: functionsFrom(abi),
      abi,
    });

    expect(result.mode).toBe('multicall');
    expect(result.requestCount).toBe(0);
    expect(result.items.map(item => item.outcome)).toEqual([
      { status: 'failure', reason: 'rpc unavailable' },
      { status: 'failure', reason: 'rpc unavailable' },
    ]);
  });

  it('returns no items without creating an RPC client when there are no zero-arg getters', async () => {
    const abi = parseAbi(['function set(uint256 v) nonpayable']);

    const result = await readAllZeroArgGetters({
      chainId: CHAIN_ID,
      contractAddress: CONTRACT,
      functions: functionsFrom(abi),
      abi,
    });

    expect(result).toEqual({ mode: 'multicall', items: [], requestCount: 0 });
    expect(createRpcClient).not.toHaveBeenCalled();
  });
});

describe('pickZeroArgGetters', () => {
  it('keeps only zero-input read functions, once per signature, in order', () => {
    const abi = parseAbi([
      'function a() view returns (uint256)',
      'function b(uint256 x) view returns (uint256)',
      'function c() nonpayable',
      'function d() pure returns (uint256)',
      'function e(uint256 x, uint256 y) nonpayable',
    ]);
    const functions = parseContractFunctionsUnified(JSON.stringify(abi), undefined);

    const picked = pickZeroArgGetters([...functions, functions[0]]);

    expect(picked.map(func => func.name)).toEqual(['a', 'd']);
  });

  it('dedupes guessed getters by signature and excludes ones with inputs', () => {
    const guessed = guessedGetter('0xdeadbeef');
    const withInput = guessedGetter('0xdeadbeef', { inputs: [{ name: 'x', type: 'uint256' }] });

    expect(pickZeroArgGetters([guessed, withInput, guessed])).toEqual([guessed]);
  });
});
