import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPublicClient, custom, encodeFunctionData, parseAbi } from 'viem';
import type { StateOverride } from 'viem';

import { buildCastCommand, type CastableFunction } from '@/util/castCommand';
import { encodeGuessedCalldata, readRawContract, simulateRawContract } from '@/util/guessedCalls';
import { createRpcClient } from '@/util/realTimeData';
import { buildViemScript, type ViemChainInfo } from '@/util/viemScript';
import type { ContractFunctionInput } from '@/types/contractInteraction';

vi.mock('@/util/realTimeData', () => ({ createRpcClient: vi.fn() }));

const CONTRACT = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const FROM = '0x1111111111111111111111111111111111111111';
const SPENDER = '0x2222222222222222222222222222222222222222';
const RPC = 'https://rpc.example';

const TRANSFER_INPUTS: ContractFunctionInput[] = [
  { name: 'to', type: 'address' },
  { name: 'amount', type: 'uint256' },
];
const TRANSFER_CALLDATA =
  '0xa9059cbb000000000000000000000000222222222222222222222222222222222222222200000000000000000000000000000000000000000000000000000000000003e8';
const BALANCEOF_CALLDATA =
  '0x70a082310000000000000000000000001111111111111111111111111111111111111111';

type Recorded = { method: string; params: unknown[] };

let recorded: Recorded[];
let respond: (method: string) => unknown;

beforeEach(() => {
  recorded = [];
  respond = method => (method === 'eth_estimateGas' ? '0x5208' : '0x1234');
  const request = vi.fn(async ({ method, params }: { method: string; params?: unknown[] }) => {
    recorded.push({ method, params: params ?? [] });
    return respond(method);
  });
  vi.mocked(createRpcClient).mockResolvedValue(
    createPublicClient({ transport: custom({ request }) }),
  );
});

afterEach(() => {
  vi.useRealTimers();
});

describe('encodeGuessedCalldata', () => {
  it('returns the selector alone for zero inputs', () => {
    expect(encodeGuessedCalldata('0x8da5cb5b', [], [])).toEqual({ ok: true, data: '0x8da5cb5b' });
  });

  it('normalizes the selector case', () => {
    expect(encodeGuessedCalldata('0x8DA5CB5B', [], [])).toEqual({ ok: true, data: '0x8da5cb5b' });
  });

  it('prefixes the selector to ABI-encoded (address,uint256) arguments', () => {
    expect(encodeGuessedCalldata('0xa9059cbb', TRANSFER_INPUTS, [SPENDER, 1000n])).toEqual({
      ok: true,
      data: TRANSFER_CALLDATA,
    });
  });

  it('encodes tuple inputs through their components', () => {
    const inputs: ContractFunctionInput[] = [
      {
        name: 's',
        type: 'tuple',
        components: [
          { name: 'a', type: 'uint256' },
          { name: 'b', type: 'address' },
        ],
      },
    ];
    expect(encodeGuessedCalldata('0x12345678', inputs, [[7n, SPENDER]])).toEqual({
      ok: true,
      data:
        '0x123456780000000000000000000000000000000000000000000000000000000000000007' +
        '0000000000000000000000002222222222222222222222222222222222222222',
    });
  });

  it('encodes dynamic arrays with an offset', () => {
    const inputs: ContractFunctionInput[] = [{ name: 'values', type: 'uint256[]' }];
    expect(encodeGuessedCalldata('0x12345678', inputs, [[1n, 2n]])).toEqual({
      ok: true,
      data:
        '0x123456780000000000000000000000000000000000000000000000000000000000000020' +
        '0000000000000000000000000000000000000000000000000000000000000002' +
        '0000000000000000000000000000000000000000000000000000000000000001' +
        '0000000000000000000000000000000000000000000000000000000000000002',
    });
  });

  it.each([undefined, '', '0x', '0x12345', '0xa9059c', '0xa9059cbb00', '0xzzzzzzzz', 'a9059cbb'])(
    'rejects missing or malformed selector %j',
    selector => {
      expect(encodeGuessedCalldata(selector, [], [])).toEqual({
        ok: false,
        reason: 'invalid function selector',
      });
    },
  );

  it('rejects an argument count that does not match the inputs', () => {
    expect(encodeGuessedCalldata('0xa9059cbb', TRANSFER_INPUTS, [SPENDER])).toEqual({
      ok: false,
      reason: expect.stringMatching(/^cannot encode calldata: /),
    });
  });

  it('rejects an argument that cannot be encoded', () => {
    expect(encodeGuessedCalldata('0xa9059cbb', TRANSFER_INPUTS, [SPENDER, 'many'])).toEqual({
      ok: false,
      reason: expect.stringMatching(/^cannot encode calldata: /),
    });
  });
});

describe('readRawContract', () => {
  it('sends eth_call with to/data at the latest block and returns the raw hex', async () => {
    const result = await readRawContract({
      chainId: 1,
      contractAddress: CONTRACT,
      data: BALANCEOF_CALLDATA,
    });
    expect(result).toEqual({ success: true, result: '0x1234' });
    expect(recorded).toHaveLength(1);
    const [call] = recorded;
    expect(call?.method).toBe('eth_call');
    expect(call?.params).toHaveLength(2);
    expect(call?.params[0]).toMatchObject({ to: CONTRACT, data: BALANCEOF_CALLDATA });
    expect(call?.params[1]).toBe('latest');
  });

  it('targets the requested block', async () => {
    await readRawContract({
      chainId: 1,
      contractAddress: CONTRACT,
      data: BALANCEOF_CALLDATA,
      blockNumber: 16n,
    });
    expect(recorded[0]?.params[1]).toBe('0x10');
  });

  it('returns 0x when the call returns no data', async () => {
    respond = () => '0x';
    expect(
      await readRawContract({ chainId: 1, contractAddress: CONTRACT, data: BALANCEOF_CALLDATA }),
    ).toEqual({ success: true, result: '0x' });
  });

  it('reports a failed call', async () => {
    vi.useFakeTimers(); // withRetry backs off 1s/2s/4s between its retries.
    respond = () => {
      throw { code: -32000, message: 'execution reverted: boom' };
    };
    const pending = readRawContract({
      chainId: 1,
      contractAddress: CONTRACT,
      data: BALANCEOF_CALLDATA,
    });
    await vi.advanceTimersByTimeAsync(10_000);
    const result = await pending;
    expect(result).toEqual({ success: false, error: expect.stringContaining('boom') });
  });
});

describe('simulateRawContract', () => {
  it('runs eth_call then eth_estimateGas and returns the raw data with the gas estimate', async () => {
    const result = await simulateRawContract({
      chainId: 1,
      contractAddress: CONTRACT,
      data: TRANSFER_CALLDATA,
    });
    expect(result).toEqual({ success: true, result: '0x1234', gasUsed: 21000n });
    expect(recorded.map(call => call.method)).toEqual(['eth_call', 'eth_estimateGas']);
    const [call, gas] = recorded;
    expect(call?.params).toHaveLength(2);
    expect(call?.params[0]).toMatchObject({ to: CONTRACT, data: TRANSFER_CALLDATA });
    expect(call?.params[1]).toBe('latest');
    expect(gas?.params[0]).toMatchObject({ to: CONTRACT, data: TRANSFER_CALLDATA });
    for (const request of [call, gas]) {
      expect(request?.params[0]).not.toHaveProperty('from');
      expect(request?.params[0]).not.toHaveProperty('value');
    }
  });

  it('passes from, value and the state override to both requests', async () => {
    const stateOverride: StateOverride = [{ address: CONTRACT, balance: 5n }];
    await simulateRawContract({
      chainId: 1,
      contractAddress: CONTRACT,
      data: TRANSFER_CALLDATA,
      value: 1n,
      from: FROM,
      stateOverride,
    });
    expect(recorded.map(call => call.method)).toEqual(['eth_call', 'eth_estimateGas']);
    const [call, gas] = recorded;
    for (const request of [call, gas]) {
      expect(request?.params).toHaveLength(3);
      expect(request?.params[0]).toMatchObject({
        to: CONTRACT,
        data: TRANSFER_CALLDATA,
        from: FROM,
        value: '0x1',
      });
      expect(request?.params[1]).toBe('latest');
      expect(request?.params[2]).toEqual({ [CONTRACT]: { balance: '0x5' } });
    }
  });

  it('reports a failed simulation', async () => {
    vi.useFakeTimers();
    respond = method => {
      if (method === 'eth_estimateGas') {
        throw { code: -32000, message: 'execution reverted: boom' };
      }
      return '0x1234';
    };
    const pending = simulateRawContract({
      chainId: 1,
      contractAddress: CONTRACT,
      data: TRANSFER_CALLDATA,
    });
    await vi.advanceTimersByTimeAsync(10_000);
    const result = await pending;
    expect(result).toEqual({ success: false, error: expect.stringContaining('boom') });
  });
});

describe('buildCastCommand', () => {
  const build = (
    func: CastableFunction,
    rawArgs: readonly (string | null | undefined)[],
    valueWei?: string,
  ) => buildCastCommand({ func, rawArgs, contractAddress: CONTRACT, rpcUrl: RPC, valueWei });

  it('embeds selector-prefixed calldata for a guessed write function', () => {
    const result = build(
      {
        name: 'guessed_0',
        selector: '0xa9059cbb',
        inputs: TRANSFER_INPUTS,
        stateMutability: 'nonpayable',
      },
      [SPENDER, '1000'],
      '5',
    );
    expect(result).toEqual({
      ok: true,
      mode: 'send',
      form: 'calldata',
      command:
        `cast send ${CONTRACT} ${TRANSFER_CALLDATA} --value 5 --rpc-url ${RPC}` +
        ' --private-key <ENTER_YOUR_KEY>',
      calldata: TRANSFER_CALLDATA,
    });
  });

  it('embeds selector-prefixed calldata for a guessed read function', () => {
    const result = build(
      {
        name: 'guessed_1',
        selector: '0x70a08231',
        inputs: [{ name: 'account', type: 'address' }],
        stateMutability: 'view',
      },
      [FROM],
    );
    expect(result).toEqual({
      ok: true,
      mode: 'call',
      form: 'calldata',
      command: `cast call ${CONTRACT} ${BALANCEOF_CALLDATA} --rpc-url ${RPC}`,
      calldata: BALANCEOF_CALLDATA,
    });
  });

  it.each(['0x12345', '0xzzzzzzzz'])('rejects the malformed selector %s', selector => {
    expect(build({ name: 'guessed_0', selector, inputs: [], stateMutability: 'view' }, [])).toEqual(
      { ok: false, reason: 'invalid function selector' },
    );
  });

  it('still encodes a function without a selector by signature', () => {
    const result = build(
      { name: 'transfer', inputs: TRANSFER_INPUTS, stateMutability: 'nonpayable' },
      [SPENDER, '1000'],
    );
    expect(result).toEqual({
      ok: true,
      mode: 'send',
      form: 'signature',
      command:
        `cast send ${CONTRACT} "transfer(address,uint256)" ${SPENDER} 1000` +
        ` --rpc-url ${RPC} --private-key <ENTER_YOUR_KEY>`,
      calldata: encodeFunctionData({
        abi: parseAbi(['function transfer(address to, uint256 amount) returns (bool)']),
        functionName: 'transfer',
        args: [SPENDER, 1000n],
      }),
    });
  });
});

describe('buildViemScript', () => {
  const CHAIN: ViemChainInfo = {
    id: 1,
    name: 'Ethereum',
    nativeSymbol: 'ETH',
    rpcUrls: [RPC],
  };
  const build = (
    func: CastableFunction,
    rawArgs: readonly (string | null | undefined)[],
    valueWei?: string,
  ) =>
    buildViemScript({
      func,
      rawArgs,
      contractAddress: CONTRACT,
      rpcUrl: RPC,
      valueWei,
      chain: CHAIN,
    });

  const scriptOf = (result: ReturnType<typeof buildViemScript>): string => {
    if (!result.ok) throw new Error(result.reason);
    return result.script;
  };

  it('emits a raw client.call for a guessed read function', () => {
    const result = build(
      {
        name: 'guessed_1',
        selector: '0x70a08231',
        inputs: [{ name: 'account', type: 'address' }],
        stateMutability: 'view',
      },
      [FROM],
    );
    const script = scriptOf(result);
    expect(script).toContain('import { createPublicClient, http } from \'viem\';');
    expect(script).toContain('const result = await client.call({');
    expect(script).toContain(`  to: '${CONTRACT}',`);
    expect(script).toContain(`  data: '${BALANCEOF_CALLDATA}',`);
    expect(script).toContain('console.log(result.data);');
    expect(script).not.toContain('functionName');
    expect(script).not.toContain('const abi');
    expect(script).not.toContain('readContract');
    expect(script).not.toContain('sendTransaction');
  });

  it('emits a raw client.sendTransaction with the value for a payable guessed write function', () => {
    const result = build(
      {
        name: 'guessed_0',
        selector: '0xa9059cbb',
        inputs: TRANSFER_INPUTS,
        stateMutability: 'payable',
      },
      [SPENDER, '1000'],
      '1000000000000000000',
    );
    const script = scriptOf(result);
    expect(script).toContain('const hash = await client.sendTransaction({');
    expect(script).toContain(`  to: '${CONTRACT}',`);
    expect(script).toContain(`  data: '${TRANSFER_CALLDATA}',`);
    expect(script).toContain('  value: 1000000000000000000n,');
    expect(script).toContain('console.log(hash);');
    expect(script).not.toContain('functionName');
    expect(script).not.toContain('writeContract');
  });

  it('omits the value for a non-payable guessed write function', () => {
    const script = scriptOf(
      build(
        {
          name: 'guessed_0',
          selector: '0xa9059cbb',
          inputs: TRANSFER_INPUTS,
          stateMutability: 'nonpayable',
        },
        [SPENDER, '1000'],
        '1000',
      ),
    );
    expect(script).toContain('const hash = await client.sendTransaction({');
    expect(script).not.toMatch(/^\s+value:/m);
  });

  it('rejects a malformed selector', () => {
    expect(
      build({ name: 'guessed_0', selector: '0x12345', inputs: [], stateMutability: 'view' }, []),
    ).toEqual({ ok: false, reason: 'invalid function selector' });
  });

  it('keeps the readContract snippet for a named function', () => {
    const script = scriptOf(
      build(
        {
          name: 'balanceOf',
          inputs: [{ name: 'account', type: 'address' }],
          stateMutability: 'view',
        },
        [FROM],
      ),
    );
    expect(script).toContain('const result = await client.readContract({');
    expect(script).toContain('functionName: \'balanceOf\'');
    expect(script).toContain('const abi = [');
    expect(script).not.toContain('client.call(');
  });
});
