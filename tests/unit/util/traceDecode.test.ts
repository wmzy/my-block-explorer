import { describe, expect, it, vi } from 'vitest';
import {
  encodeAbiParameters,
  encodeErrorResult,
  encodeFunctionData,
  encodeFunctionResult,
  parseAbi,
  toFunctionSelector,
  type Abi,
} from 'viem';

import {
  abiHasFunctionSelector,
  collectTraceAbiTargets,
  decodeTrace,
  type TraceAbiCandidate,
} from '@/util/traceDecode';
import type { CallTraceNode } from '@/util/traceFormat';

const SENDER = '0x1111111111111111111111111111111111111111';
const TOKEN = '0x2222222222222222222222222222222222222222';
const HOLDER = '0x3333333333333333333333333333333333333333';
const MULTICALL = '0x4444444444444444444444444444444444444444';
const MIXED = '0xAb5801a7D398351b8bE11C439e05C5B3259aeC9B';

const selectorOf = (input: string): string => input.slice(0, 10).toLowerCase();

const frame = (overrides: Partial<CallTraceNode> = {}): CallTraceNode => ({
  type: 'CALL',
  from: SENDER,
  to: TOKEN,
  value: null,
  gas: null,
  gasUsed: null,
  input: null,
  output: null,
  selector: null,
  error: null,
  revertReason: null,
  depth: 0,
  calls: [],
  ...overrides,
});

const callFrame = (input: string, overrides: Partial<CallTraceNode> = {}): CallTraceNode =>
  frame({ input, selector: selectorOf(input), ...overrides });

const verified = (abi: Abi, label = 'full match'): TraceAbiCandidate => ({
  abi,
  kind: 'verified',
  label,
});

const pingAbi = parseAbi(['function ping()']);
const pingInput = encodeFunctionData({ abi: pingAbi, functionName: 'ping' });

describe('decodeTrace', () => {
  it('decodes a named function call with named args and return values', () => {
    const abi = parseAbi(['function transfer(address to, uint256 amount) returns (bool ok)']);
    const input = encodeFunctionData({ abi, functionName: 'transfer', args: [HOLDER, 1000n] });
    const output = encodeAbiParameters([{ type: 'bool' }], [true]);

    const decoded = decodeTrace(callFrame(input, { output }), () => [verified(abi)]);

    expect(decoded.frame.selector).toBe(toFunctionSelector(abi[0]));
    expect(decoded.calls).toEqual([
      {
        abiKind: 'verified',
        abiLabel: 'full match',
        functionName: 'transfer',
        args: [
          { path: 'to', type: 'address', value: HOLDER, childIndex: null },
          { path: 'amount', type: 'uint256', value: '1000', childIndex: null },
        ],
        outputs: [{ path: 'ok', type: 'bool', value: 'true', childIndex: null }],
      },
    ]);
    expect(decoded.revert).toBeNull();
    expect(decoded.children).toEqual([]);
  });

  it('names unnamed inputs arg<i> and unnamed outputs return / return[i]', () => {
    const abi = parseAbi([
      'function balanceOf(address) returns (uint256)',
      'function bounds() returns (uint256, uint256)',
    ]);
    const balanceInput = encodeFunctionData({ abi, functionName: 'balanceOf', args: [HOLDER] });
    const balanceOutput = encodeAbiParameters([{ type: 'uint256' }], [7n]);
    const balance = decodeTrace(callFrame(balanceInput, { output: balanceOutput }), () => [
      verified(abi),
    ]);
    expect(balance.calls[0].args).toEqual([
      { path: 'arg0', type: 'address', value: HOLDER, childIndex: null },
    ]);
    expect(balance.calls[0].outputs).toEqual([
      { path: 'return', type: 'uint256', value: '7', childIndex: null },
    ]);

    const boundsInput = encodeFunctionData({ abi, functionName: 'bounds' });
    const boundsOutput = encodeAbiParameters([{ type: 'uint256' }, { type: 'uint256' }], [1n, 2n]);
    const bounds = decodeTrace(callFrame(boundsInput, { output: boundsOutput }), () => [
      verified(abi),
    ]);
    expect(bounds.calls[0].outputs?.map(leaf => leaf.path)).toEqual(['return[0]', 'return[1]']);
  });

  it('flattens tuple arrays and pairs bytes args with direct child calldata', () => {
    const multicallAbi = parseAbi([
      'function aggregate3((address target, bool allowFailure, bytes callData)[] calls) returns ((bool success, bytes returnData)[])',
      'function balanceOf(address account) returns (uint256)',
    ]);
    const tokenAbi = parseAbi(['function transfer(address to, uint256 amount)']);
    const innerA = encodeFunctionData({
      abi: multicallAbi,
      functionName: 'balanceOf',
      args: [HOLDER],
    });
    const innerB = encodeFunctionData({
      abi: tokenAbi,
      functionName: 'transfer',
      args: [HOLDER, 5n],
    });
    const input = encodeFunctionData({
      abi: multicallAbi,
      functionName: 'aggregate3',
      args: [
        [
          { target: TOKEN, allowFailure: false, callData: innerA },
          { target: MULTICALL, allowFailure: true, callData: innerB },
        ],
      ],
    });
    const output = encodeFunctionResult({
      abi: multicallAbi,
      functionName: 'aggregate3',
      result: [
        { success: true, returnData: '0x1234' },
        { success: false, returnData: '0x' },
      ],
    });
    const root = callFrame(input, {
      to: MULTICALL,
      output,
      calls: [
        callFrame(innerA, { from: MULTICALL, to: MULTICALL }),
        callFrame(innerB, { from: MULTICALL, to: TOKEN }),
      ],
    });

    const decoded = decodeTrace(root, address =>
      address === MULTICALL ? [verified(multicallAbi)] : [verified(tokenAbi)],
    );

    expect(decoded.calls).toHaveLength(1);
    expect(decoded.calls[0].args).toEqual([
      { path: 'calls[0].target', type: 'address', value: TOKEN, childIndex: null },
      { path: 'calls[0].allowFailure', type: 'bool', value: 'false', childIndex: null },
      { path: 'calls[0].callData', type: 'bytes', value: innerA, childIndex: 0 },
      { path: 'calls[1].target', type: 'address', value: MULTICALL, childIndex: null },
      { path: 'calls[1].allowFailure', type: 'bool', value: 'true', childIndex: null },
      { path: 'calls[1].callData', type: 'bytes', value: innerB, childIndex: 1 },
    ]);
    expect(decoded.calls[0].outputs).toEqual([
      { path: 'return[0].success', type: 'bool', value: 'true', childIndex: null },
      { path: 'return[0].returnData', type: 'bytes', value: '0x1234', childIndex: null },
      { path: 'return[1].success', type: 'bool', value: 'false', childIndex: null },
      { path: 'return[1].returnData', type: 'bytes', value: '0x', childIndex: null },
    ]);
    expect(decoded.children).toHaveLength(2);
    expect(decoded.children[0].calls[0].args).toEqual([
      { path: 'account', type: 'address', value: HOLDER, childIndex: null },
    ]);
    expect(decoded.children[1].calls[0].args).toEqual([
      { path: 'to', type: 'address', value: HOLDER, childIndex: null },
      { path: 'amount', type: 'uint256', value: '5', childIndex: null },
    ]);
  });

  it('consumes duplicate identical child inputs in order', () => {
    const abi = parseAbi(['function run(bytes a, bytes b)']);
    const other = encodeFunctionData({
      abi: parseAbi(['function pong()']),
      functionName: 'pong',
    });
    const input = encodeFunctionData({ abi, functionName: 'run', args: [pingInput, pingInput] });
    const root = callFrame(input, {
      calls: [callFrame(other), callFrame(pingInput), callFrame(pingInput)],
    });

    const decoded = decodeTrace(root, () => [verified(abi)]);

    expect(decoded.calls[0].args.map(arg => arg.childIndex)).toEqual([1, 2]);
  });

  it('never pairs empty calldata and skips create-family children', () => {
    const abi = parseAbi(['function run(bytes a, bytes b, bytes c)']);
    const input = encodeFunctionData({
      abi,
      functionName: 'run',
      args: ['0x', pingInput, pingInput],
    });
    const root = callFrame(input, {
      calls: [
        frame({ input: '0x', selector: null }),
        frame({ type: 'CREATE2', input: pingInput, selector: selectorOf(pingInput) }),
        frame({ type: 'SELFDESTRUCT' }),
        callFrame(pingInput),
        frame({ type: 'STATICCALL', input: pingInput, selector: selectorOf(pingInput) }),
      ],
    });

    const decoded = decodeTrace(root, () => [verified(abi)]);

    expect(decoded.calls[0].args.map(arg => arg.childIndex)).toEqual([null, 3, 4]);
    expect(decoded.calls[0].args[0].value).toBe('0x');
  });

  it('keeps colliding decodings side by side and dedupes identical ones', () => {
    const abiA = parseAbi(['function f119432(address to, uint256 amount)']);
    const abiB = parseAbi(['function g17400(uint256 id, bytes data)']);
    // A real 4-byte selector collision (both functions hash to 0xbd695e49).
    expect(toFunctionSelector(abiA[0])).toBe('0xbd695e49');
    expect(toFunctionSelector(abiB[0])).toBe('0xbd695e49');

    const input = encodeFunctionData({ abi: abiB, functionName: 'g17400', args: [7n, pingInput] });
    const decoded = decodeTrace(callFrame(input, { calls: [callFrame(pingInput)] }), () => [
      verified(abiA, 'full match'),
      { abi: abiB, kind: 'custom', label: 'custom ABI' },
    ]);

    expect(decoded.calls.map(call => call.functionName)).toEqual(['f119432', 'g17400']);
    expect(decoded.calls[0].args).toEqual([
      {
        path: 'to',
        type: 'address',
        value: '0x0000000000000000000000000000000000000007',
        childIndex: null,
      },
      { path: 'amount', type: 'uint256', value: '64', childIndex: null },
    ]);
    expect(decoded.calls[1].args).toEqual([
      { path: 'id', type: 'uint256', value: '7', childIndex: null },
      { path: 'data', type: 'bytes', value: pingInput, childIndex: 0 },
    ]);

    const deduped = decodeTrace(callFrame(input), () => [
      verified(abiB, 'full match'),
      { abi: abiB, kind: 'implementation', label: 'implementation 0x222222…222222' },
    ]);
    expect(deduped.calls).toHaveLength(1);
    expect(deduped.calls[0]).toMatchObject({ abiKind: 'verified', abiLabel: 'full match' });
  });

  it('returns decoded outputs on success and null when they cannot be decoded', () => {
    const abi = parseAbi(['function total() view returns (uint256 value)', 'function poke()']);
    const totalInput = encodeFunctionData({ abi, functionName: 'total' });
    const pokeInput = encodeFunctionData({ abi, functionName: 'poke' });
    const okOutput = encodeAbiParameters([{ type: 'uint256' }], [42n]);
    const decodeOutputs = (node: CallTraceNode) =>
      decodeTrace(node, () => [verified(abi)]).calls[0].outputs;

    expect(decodeOutputs(callFrame(totalInput, { output: okOutput }))).toEqual([
      { path: 'value', type: 'uint256', value: '42', childIndex: null },
    ]);
    expect(decodeOutputs(callFrame(totalInput, { output: '0x00000001' }))).toBeNull();
    expect(decodeOutputs(callFrame(totalInput, { output: '0x' }))).toBeNull();
    expect(decodeOutputs(callFrame(totalInput, { output: null }))).toBeNull();
    expect(decodeOutputs(callFrame(pokeInput, { output: okOutput }))).toBeNull();
    expect(
      decodeOutputs(callFrame(totalInput, { output: okOutput, error: 'execution reverted' })),
    ).toBeNull();
  });

  it('decodes Error(string) reversions without an ABI and custom errors with one', () => {
    const errorAbi = parseAbi(['error Error(string)', 'error NotOwner(address caller)']);
    const stringRevert = encodeErrorResult({
      abi: errorAbi,
      errorName: 'Error',
      args: ['not owner'],
    });
    const notOwnerAbi = parseAbi(['error NotOwner(address caller)']);
    const customRevert = encodeErrorResult({
      abi: notOwnerAbi,
      errorName: 'NotOwner',
      args: [HOLDER],
    });

    const builtin = decodeTrace(
      callFrame(pingInput, { output: stringRevert, error: 'execution reverted' }),
      () => [],
    );
    expect(builtin.revert).toEqual({ abiLabel: null, text: 'not owner' });

    const custom = decodeTrace(
      callFrame(pingInput, { output: customRevert, revertReason: 'execution reverted' }),
      () => [verified(notOwnerAbi, 'partial match')],
    );
    expect(custom.revert).toEqual({ abiLabel: 'partial match', text: `NotOwner(${HOLDER})` });

    expect(
      decodeTrace(
        callFrame(pingInput, { output: customRevert, error: 'execution reverted' }),
        () => [],
      ).revert,
    ).toBeNull();
    expect(decodeTrace(callFrame(pingInput, { output: stringRevert }), () => []).revert).toBeNull();
    expect(
      decodeTrace(
        callFrame(pingInput, { output: '0x08c379a0', error: 'execution reverted' }),
        () => [],
      ).revert,
    ).toBeNull();
  });

  it('decodes Panic(uint256) and leaves unknown reverts undecoded', () => {
    const panicAbi = parseAbi(['error Panic(uint256)']);
    const panicOutput = encodeErrorResult({ abi: panicAbi, errorName: 'Panic', args: [0x11n] });
    const panic = decodeTrace(
      callFrame(pingInput, { output: panicOutput, error: 'execution reverted' }),
      () => [],
    );
    expect(panic.revert).toEqual({
      abiLabel: null,
      text: 'Panic 0x11: arithmetic overflow/underflow',
    });

    const labeledPanic = decodeTrace(
      callFrame(pingInput, { output: panicOutput, error: 'execution reverted' }),
      () => [verified(panicAbi, 'full match')],
    );
    expect(labeledPanic.revert).toEqual({
      abiLabel: 'full match',
      text: 'Panic 0x11: arithmetic overflow/underflow',
    });

    const unknown = decodeTrace(
      callFrame(pingInput, { output: '0x12345678deadbeef', error: 'execution reverted' }),
      () => [],
    );
    expect(unknown.revert).toBeNull();
  });

  it('never throws on malformed ABIs, garbage calldata or throwing lookups', () => {
    const transferAbi = parseAbi(['function transfer(address to, uint256 amount)']);
    const transferSelector = toFunctionSelector(transferAbi[0]);
    const junkAbis = [
      'not an abi',
      [{ type: 'function', inputs: 'nope' }],
      [null, 42, { type: 'event', name: 'Transfer', inputs: [] }],
      [{ type: 'function', name: 'broken', inputs: [{ component: true }] }],
    ] as unknown as Abi[];

    for (const abi of junkAbis) {
      const decoded = decodeTrace(callFrame(pingInput), () => [
        { abi, kind: 'verified', label: 'junk' },
      ]);
      expect(decoded.calls).toEqual([]);
    }

    const truncated = decodeTrace(callFrame(`${transferSelector}deadbeef`), () => [
      verified(transferAbi),
    ]);
    expect(truncated.calls).toEqual([]);

    const nonHex = decodeTrace(callFrame(`${transferSelector}zzzz`), () => [verified(transferAbi)]);
    expect(nonHex.calls).toEqual([]);

    const evilAbi = [
      {
        type: 'function',
        name: 'poke',
        inputs: [{ type: 'uint256', name: 'x', components: [{ type: 'uint256' }] }],
      },
    ] as unknown as Abi;
    const evilInput = encodeFunctionData({
      abi: parseAbi(['function poke(uint256 x)']),
      functionName: 'poke',
      args: [5n],
    });
    const evil = decodeTrace(callFrame(evilInput), () => [
      { abi: evilAbi, kind: 'verified', label: 'junk' },
    ]);
    expect(evil.calls).toEqual([expect.objectContaining({ functionName: 'poke', args: [] })]);

    const throwingLookup = decodeTrace(callFrame(pingInput), () => {
      throw new Error('boom');
    });
    expect(throwingLookup.calls).toEqual([]);
    expect(throwingLookup.revert).toBeNull();

    const malformedCandidates = decodeTrace(callFrame(pingInput), () => [
      { abi: 'nope', kind: 'verified', label: 'junk' } as unknown as TraceAbiCandidate,
      null as unknown as TraceAbiCandidate,
    ]);
    expect(malformedCandidates.calls).toEqual([]);
    expect(decodeTrace(callFrame(pingInput), () => null).calls).toEqual([]);
    expect(decodeTrace(callFrame(pingInput), () => undefined).calls).toEqual([]);
  });

  it('skips create-family frames and still recurses into their children', () => {
    const abi = parseAbi(['function poke()']);
    const pokeInput = encodeFunctionData({ abi, functionName: 'poke' });
    const spy = vi.fn(() => [verified(abi)]);
    const root = frame({
      type: 'CREATE2',
      to: TOKEN,
      input: pokeInput,
      selector: selectorOf(pokeInput),
      calls: [callFrame(pokeInput, { depth: 1 })],
    });

    const decoded = decodeTrace(root, spy);

    expect(decoded.calls).toEqual([]);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith(TOKEN);
    expect(decoded.children[0].calls[0].functionName).toBe('poke');
  });
});

describe('collectTraceAbiTargets', () => {
  it('walks top-down, merges selectors per address and skips non-call frames', () => {
    const selA = '0xa9059cbb';
    const selB = '0x18160ddd';
    const zeroAddress = '0x0000000000000000000000000000000000000000';
    const root = frame({
      to: MIXED,
      selector: selA,
      input: `${selA}${'00'.repeat(32)}`,
      calls: [
        frame({ to: MIXED.toLowerCase(), selector: selB.toUpperCase() }),
        frame({ type: 'CREATE2', to: TOKEN, selector: selB }),
        frame({ type: 'SELFDESTRUCT', to: TOKEN, selector: selB }),
        frame({ to: zeroAddress, selector: selB }),
        frame({ to: MIXED, selector: null, input: '0x' }),
        frame({ to: null, selector: selB }),
        frame({
          to: TOKEN,
          selector: selB,
          calls: [frame({ to: MIXED, selector: selB, input: selB })],
        }),
      ],
    });

    expect(collectTraceAbiTargets(root)).toEqual([
      { address: MIXED.toLowerCase(), selectors: [selA, selB] },
      { address: TOKEN, selectors: [selB] },
    ]);
  });

  it('returns no targets for a trace without decodable frames', () => {
    const root = frame({ selector: null, input: '0x', calls: [frame({ to: null })] });
    expect(collectTraceAbiTargets(root)).toEqual([]);
  });
});

describe('abiHasFunctionSelector', () => {
  it('matches overloaded functions by selector and ignores invalid items', () => {
    const abi = parseAbi([
      'function safeTransferFrom(address from, address to, uint256 tokenId)',
      'function safeTransferFrom(address from, address to, uint256 tokenId, bytes data)',
      'event Transfer(address indexed from, address indexed to, uint256 value)',
    ]);
    const [threeArgs, fourArgs] = abi;

    expect(abiHasFunctionSelector(abi, toFunctionSelector(threeArgs))).toBe(true);
    expect(abiHasFunctionSelector(abi, toFunctionSelector(fourArgs).toUpperCase())).toBe(true);
    expect(abiHasFunctionSelector(abi, '0x00000000')).toBe(false);
    expect(abiHasFunctionSelector(abi, toFunctionSelector(threeArgs).slice(0, 8))).toBe(false);

    const junk = [
      null,
      42,
      { type: 'function', inputs: 'nope' },
      { type: 'event', name: 'Transfer', inputs: [] },
      { type: 'function', name: 'broken', inputs: [{ component: true }] },
    ] as unknown as Abi;
    expect(abiHasFunctionSelector(junk, '0x00000000')).toBe(false);
  });
});
