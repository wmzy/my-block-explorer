import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  OPCODE_STACK_BUDGET_MS,
  OPCODE_TRACE_BUDGET_MS,
  OpcodeTraceUnsupportedError,
  fetchFrameCode,
  fetchOpcodeStackTrace,
  fetchOpcodeTrace,
  isOpcodeTraceUnsupportedError,
  resetOpcodeTraceFor,
} from '@/util/opcodeTraceRpc';
import { createRpcClient } from '@/util/realTimeData';
import { TimeoutError } from '@/util/withTimeout';

vi.mock('@/util/realTimeData', () => ({
  createRpcClient: vi.fn(),
}));

const CHAIN_ID = 31337;
const TX_HASH = `0x${'ab'.repeat(32)}`;
const SENDER = '0x1111111111111111111111111111111111111111';
const ROOT_TO = '0x5fbd6a0b7a4e1c2d3e4f5a6b7c8d9e0f1a2b0aa3';
const CHILD_TO = '0xa16e02e8f5b5d2be00000000000000000000c0de';
const STRUCT_OPTIONS = { disableStack: true, disableMemory: true, disableStorage: true };

const requestMock = vi.fn<(args: unknown) => Promise<unknown>>();

const structRaw = () => ({
  failed: false,
  gas: 300,
  returnValue: '0x',
  structLogs: [
    { pc: 0, op: 'PUSH1', gas: 1000, gasCost: 3, depth: 1 },
    { pc: 2, op: 'CALL', gas: 997, gasCost: 400, depth: 1 },
    { pc: 0, op: 'SSTORE', gas: 300, gasCost: 200, depth: 2 },
    { pc: 1, op: 'STOP', gas: 100, gasCost: 0, depth: 2 },
    { pc: 3, op: 'STOP', gas: 500, gasCost: 0, depth: 1 },
  ],
});

const callTreeRaw = () => ({
  type: 'CALL',
  from: SENDER,
  to: ROOT_TO,
  value: '0x0',
  gas: '0x186a0',
  gasUsed: '0x12c',
  input: `0x12345678${'00'.repeat(32)}`,
  output: '0x',
  calls: [
    {
      type: 'CALL',
      from: ROOT_TO,
      to: CHILD_TO,
      value: '0x0',
      gas: '0x12c',
      gasUsed: '0xc8',
      input: `0xabcdef01${'00'.repeat(32)}`,
      output: '0x',
    },
  ],
});

type TraceRequest = { method: string; params: unknown[] };

const tracerOf = (args: unknown): string | null => {
  const request = args as TraceRequest;
  const config = request.params[1];
  if (typeof config !== 'object' || config === null) return null;
  const tracer = (config as { tracer?: unknown }).tracer;
  return typeof tracer === 'string' ? tracer : null;
};

const isCallTreeRequest = (args: unknown): boolean => tracerOf(args) === 'callTracer';

const structRequests = () =>
  requestMock.mock.calls
    .map(([args]) => args as TraceRequest)
    .filter(args => !isCallTreeRequest(args));

const serveTrace = (
  options: {
    struct?: () => Promise<unknown>;
    callTree?: () => Promise<unknown>;
  } = {},
): void => {
  const struct = options.struct ?? (() => Promise.resolve(structRaw()));
  const callTree = options.callTree ?? (() => Promise.resolve(callTreeRaw()));
  requestMock.mockImplementation((args: unknown) =>
    isCallTreeRequest(args) ? callTree() : struct(),
  );
};

const methodMissing = (message: string, code = -32601): Error =>
  Object.assign(new Error(message), { code });

describe('fetchOpcodeTrace', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    resetOpcodeTraceFor(CHAIN_ID, TX_HASH);
    vi.mocked(createRpcClient).mockResolvedValue({ request: requestMock } as never);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('sends the struct logger and call tracer requests in parallel with the expected params', async () => {
    let resolveStruct: (value: unknown) => void = () => {};
    let resolveTree: (value: unknown) => void = () => {};
    const structPromise = new Promise<unknown>(resolve => {
      resolveStruct = resolve;
    });
    const treePromise = new Promise<unknown>(resolve => {
      resolveTree = resolve;
    });
    requestMock.mockImplementation((args: unknown) =>
      isCallTreeRequest(args) ? treePromise : structPromise,
    );

    const fetchPromise = fetchOpcodeTrace(CHAIN_ID, TX_HASH);
    await vi.waitFor(() => expect(requestMock).toHaveBeenCalledTimes(2));
    resolveStruct(structRaw());
    resolveTree(callTreeRaw());
    const analysis = await fetchPromise;

    expect(OPCODE_TRACE_BUDGET_MS).toBe(15_000);
    const calls = requestMock.mock.calls.map(([args]) => args);
    expect(calls).toContainEqual({
      method: 'debug_traceTransaction',
      params: [TX_HASH, STRUCT_OPTIONS],
    });
    expect(calls).toContainEqual({
      method: 'debug_traceTransaction',
      params: [TX_HASH, { tracer: 'callTracer' }],
    });
    expect(analysis.callTracerAvailable).toBe(true);
    expect(analysis.totalSteps).toBe(5);
    expect(analysis.totalGas).toBe(303);
    expect(analysis.frames.map(frame => frame.label)).toEqual([
      '#0 CALL 0x5fbd…0aa3 0x12345678',
      '#1 CALL 0xa16e…c0de 0xabcdef01',
    ]);
    expect(analysis.frames.map(frame => frame.stepCount)).toEqual([3, 2]);
    expect(analysis.opcodeGas.map(row => [row.op, row.gas])).toEqual([
      ['SSTORE', 200],
      ['CALL', 100],
      ['PUSH1', 3],
      ['STOP', 0],
    ]);
  });

  it('degrades to depth-only alignment when the call tracer fails', async () => {
    serveTrace({ callTree: () => Promise.reject(new Error('tracer not supported')) });
    const analysis = await fetchOpcodeTrace(CHAIN_ID, TX_HASH);
    expect(analysis.callTracerAvailable).toBe(false);
    expect(analysis.frames.map(frame => frame.label)).toEqual([
      '#0 depth 1 frame',
      '#1 depth 2 frame',
    ]);
    expect(analysis.frames.map(frame => [frame.stepCount, frame.gas])).toEqual([
      [3, 103],
      [2, 200],
    ]);
    expect(analysis.totalGas).toBe(303);
  });

  it('rejects with OpcodeTraceUnsupportedError when the default tracer method is missing', async () => {
    serveTrace({
      struct: () =>
        Promise.reject(methodMissing('Method debug_traceTransaction is not found', -32601)),
    });
    const error = await fetchOpcodeTrace(CHAIN_ID, TX_HASH).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(OpcodeTraceUnsupportedError);
    expect(isOpcodeTraceUnsupportedError(error)).toBe(true);
    expect((error as Error).message).toBe(
      'opcode trace needs debug_traceTransaction with the default struct logger',
    );
    expect(structRequests()).toHaveLength(1);
  });

  it('treats a -32004 error code as unsupported', async () => {
    serveTrace({
      struct: () => Promise.reject(methodMissing('Unhandled method', -32004)),
    });
    const error = await fetchOpcodeTrace(CHAIN_ID, TX_HASH).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(OpcodeTraceUnsupportedError);
    expect(isOpcodeTraceUnsupportedError(error)).toBe(true);
    expect(structRequests()).toHaveLength(1);
  });

  it('retries once without tracer options for invalid-param style errors', async () => {
    let attempts = 0;
    const failure = methodMissing('Invalid params', -32602);
    serveTrace({
      struct: () => {
        attempts += 1;
        return attempts === 1 ? Promise.reject(failure) : Promise.resolve(structRaw());
      },
    });
    const analysis = await fetchOpcodeTrace(CHAIN_ID, TX_HASH);
    expect(structRequests()).toHaveLength(2);
    expect(structRequests()[0].params).toEqual([TX_HASH, STRUCT_OPTIONS]);
    expect(structRequests()[1].params).toEqual([TX_HASH]);
    expect(analysis.callTracerAvailable).toBe(true);
    expect(analysis.frames[0].stepCount).toBe(3);
  });

  it('retries for unknown-field errors without a numeric code', async () => {
    let attempts = 0;
    serveTrace({
      struct: () => {
        attempts += 1;
        return attempts === 1
          ? Promise.reject(new Error('unknown field `disableStack`, expected one of ...'))
          : Promise.resolve(structRaw());
      },
    });
    const analysis = await fetchOpcodeTrace(CHAIN_ID, TX_HASH);
    expect(structRequests()).toHaveLength(2);
    expect(structRequests()[1].params).toEqual([TX_HASH]);
    expect(analysis.totalGas).toBe(303);
  });

  it('rejects when the bare retry hits an unsupported method error', async () => {
    let attempts = 0;
    serveTrace({
      struct: () => {
        attempts += 1;
        return Promise.reject(
          attempts === 1
            ? methodMissing('Invalid params', -32602)
            : methodMissing('method does not exist', -32601),
        );
      },
    });
    const error = await fetchOpcodeTrace(CHAIN_ID, TX_HASH).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(OpcodeTraceUnsupportedError);
    expect(structRequests()).toHaveLength(2);
  });

  it('propagates other errors without retrying and drops the failed entry', async () => {
    let attempts = 0;
    serveTrace({
      struct: () => {
        attempts += 1;
        return attempts === 1
          ? Promise.reject(new Error('gateway timeout'))
          : Promise.resolve(structRaw());
      },
    });
    const firstError = await fetchOpcodeTrace(CHAIN_ID, TX_HASH).catch((caught: unknown) => caught);
    expect(firstError).toBeInstanceOf(Error);
    expect((firstError as Error).message).toBe('gateway timeout');
    expect(isOpcodeTraceUnsupportedError(firstError)).toBe(false);
    expect(structRequests()).toHaveLength(1);

    const analysis = await fetchOpcodeTrace(CHAIN_ID, TX_HASH);
    expect(structRequests()).toHaveLength(2);
    expect(analysis.totalSteps).toBe(5);
  });

  it('caches a settled analysis until it is reset', async () => {
    serveTrace();
    const first = fetchOpcodeTrace(CHAIN_ID, TX_HASH);
    const second = fetchOpcodeTrace(CHAIN_ID, TX_HASH);
    expect(second).toBe(first);
    const analysis = await first;
    expect(requestMock).toHaveBeenCalledTimes(2);

    const third = fetchOpcodeTrace(CHAIN_ID, TX_HASH);
    expect(third).toBe(first);
    expect(await third).toBe(analysis);
    expect(requestMock).toHaveBeenCalledTimes(2);

    resetOpcodeTraceFor(CHAIN_ID, TX_HASH);
    const refetched = await fetchOpcodeTrace(CHAIN_ID, TX_HASH);
    expect(requestMock).toHaveBeenCalledTimes(4);
    expect(refetched).not.toBe(analysis);
    expect(refetched.totalGas).toBe(analysis.totalGas);
  });

  it('rejects a result without a structLogs array with a generic error', async () => {
    serveTrace({ struct: () => Promise.resolve({ structLogs: 'nope' }) });
    const error = await fetchOpcodeTrace(CHAIN_ID, TX_HASH).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(Error);
    expect(isOpcodeTraceUnsupportedError(error)).toBe(false);
    expect((error as Error).message).toBe(
      'Unexpected opcode trace result: the node returned no structLogs array',
    );
  });

  it('accepts an empty structLogs array as a successful trace', async () => {
    serveTrace({
      struct: () =>
        Promise.resolve({ failed: false, gas: 21_000, returnValue: '0x', structLogs: [] }),
      callTree: () => Promise.resolve(null),
    });
    const analysis = await fetchOpcodeTrace(CHAIN_ID, TX_HASH);
    expect(analysis.totalSteps).toBe(0);
    expect(analysis.analyzedSteps).toBe(0);
    expect(analysis.partial).toBe(false);
    expect(analysis.steps).toEqual([]);
    expect(analysis.frames).toEqual([]);
    expect(analysis.callTracerAvailable).toBe(false);
    expect(analysis.gasUsed).toBe(21_000);
  });

  it('times out a hung default tracer request and drops the timed-out entry', async () => {
    vi.useFakeTimers();
    requestMock.mockImplementation((args: unknown) =>
      isCallTreeRequest(args) ? Promise.resolve(null) : new Promise<unknown>(() => {}),
    );
    const fetchPromise = fetchOpcodeTrace(CHAIN_ID, TX_HASH);
    const rejection = expect(fetchPromise).rejects.toBeInstanceOf(TimeoutError);
    await vi.advanceTimersByTimeAsync(OPCODE_TRACE_BUDGET_MS);
    const error = await fetchPromise.catch((caught: unknown) => caught);
    await rejection;
    expect(error).toBeInstanceOf(TimeoutError);
    expect((error as TimeoutError).message).toBe('Opcode trace timed out after 15000ms');
    expect(vi.getTimerCount()).toBe(0);

    vi.useRealTimers();
    serveTrace();
    const analysis = await fetchOpcodeTrace(CHAIN_ID, TX_HASH);
    expect(analysis.totalSteps).toBe(5);
    expect(requestMock).toHaveBeenCalledTimes(4);
  });
});

const STACK_OPTIONS = { disableStack: false, disableMemory: true, disableStorage: true };

const stackRaw = () => ({
  failed: false,
  gas: 300,
  returnValue: '0x',
  structLogs: [
    { pc: 0, op: 'PUSH1', gas: 1000, gasCost: 3, depth: 1, stack: [] },
    { pc: 2, op: 'CALL', gas: 997, gasCost: 400, depth: 1, stack: ['0x0', '0x40'] },
    { pc: 0, op: 'SSTORE', gas: 300, gasCost: 200, depth: 2, stack: ['0x80', '0x40'] },
    { pc: 1, op: 'STOP', gas: 100, gasCost: 0, depth: 2, stack: [] },
    { pc: 3, op: 'STOP', gas: 500, gasCost: 0, depth: 1, stack: ['0x1'] },
  ],
});

const mockRpcBackend = (): void => {
  vi.resetAllMocks();
  resetOpcodeTraceFor(CHAIN_ID, TX_HASH);
  vi.mocked(createRpcClient).mockResolvedValue({ request: requestMock } as never);
};

describe('fetchOpcodeStackTrace', () => {
  beforeEach(mockRpcBackend);

  afterEach(() => {
    vi.useRealTimers();
  });

  it('requests the stack-enabled struct logger and the call tracer in parallel', async () => {
    let resolveStruct: (value: unknown) => void = () => {};
    let resolveTree: (value: unknown) => void = () => {};
    const structPromise = new Promise<unknown>(resolve => {
      resolveStruct = resolve;
    });
    const treePromise = new Promise<unknown>(resolve => {
      resolveTree = resolve;
    });
    requestMock.mockImplementation((args: unknown) =>
      isCallTreeRequest(args) ? treePromise : structPromise,
    );

    const fetchPromise = fetchOpcodeStackTrace(CHAIN_ID, TX_HASH, 0);
    await vi.waitFor(() => expect(requestMock).toHaveBeenCalledTimes(2));
    const calls = requestMock.mock.calls.map(([args]) => args);
    expect(calls).toContainEqual({
      method: 'debug_traceTransaction',
      params: [TX_HASH, STACK_OPTIONS],
    });
    expect(calls).toContainEqual({
      method: 'debug_traceTransaction',
      params: [TX_HASH, { tracer: 'callTracer' }],
    });
    resolveStruct(stackRaw());
    resolveTree(callTreeRaw());
    const frame = await fetchPromise;

    expect(OPCODE_STACK_BUDGET_MS).toBe(20_000);
    expect(frame).toEqual({
      frameIndex: 0,
      frameLabel: '#0 CALL 0x5fbd…0aa3 0x12345678',
      steps: [
        { pc: 0, op: 'PUSH1', gas: 1000, gasCost: 3, depth: 1, stack: [] },
        { pc: 2, op: 'CALL', gas: 997, gasCost: 400, depth: 1, stack: ['0x0', '0x40'] },
        { pc: 3, op: 'STOP', gas: 500, gasCost: 0, depth: 1, stack: ['0x1'] },
      ],
      totalSteps: 3,
      truncated: false,
    });
  });

  it('returns the selected child frame steps with their stacks', async () => {
    serveTrace({ struct: () => Promise.resolve(stackRaw()) });
    const frame = await fetchOpcodeStackTrace(CHAIN_ID, TX_HASH, 1);
    expect(frame.frameLabel).toBe('#1 CALL 0xa16e…c0de 0xabcdef01');
    expect(frame.steps).toEqual([
      { pc: 0, op: 'SSTORE', gas: 300, gasCost: 200, depth: 2, stack: ['0x80', '0x40'] },
      { pc: 1, op: 'STOP', gas: 100, gasCost: 0, depth: 2, stack: [] },
    ]);
    expect([frame.frameIndex, frame.totalSteps, frame.truncated]).toEqual([1, 2, false]);
  });

  it('caches per frame, shares in-flight promises and re-requests after reset', async () => {
    serveTrace({ struct: () => Promise.resolve(stackRaw()) });
    const first = fetchOpcodeStackTrace(CHAIN_ID, TX_HASH, 0);
    expect(fetchOpcodeStackTrace(CHAIN_ID, TX_HASH, 0)).toBe(first);
    const frame = await first;
    expect(requestMock).toHaveBeenCalledTimes(2);

    expect(await fetchOpcodeStackTrace(CHAIN_ID, TX_HASH, 0)).toBe(frame);
    expect(requestMock).toHaveBeenCalledTimes(2);

    await fetchOpcodeStackTrace(CHAIN_ID, TX_HASH, 1);
    expect(requestMock).toHaveBeenCalledTimes(4);

    resetOpcodeTraceFor(CHAIN_ID, TX_HASH);
    await fetchOpcodeStackTrace(CHAIN_ID, TX_HASH, 0);
    expect(requestMock).toHaveBeenCalledTimes(6);
  });

  it('retries once without options when the node rejects the stack options', async () => {
    let attempts = 0;
    serveTrace({
      struct: () => {
        attempts += 1;
        return attempts === 1
          ? Promise.reject(methodMissing('Invalid params', -32602))
          : Promise.resolve(stackRaw());
      },
    });
    const frame = await fetchOpcodeStackTrace(CHAIN_ID, TX_HASH, 0);
    expect(structRequests()).toHaveLength(2);
    expect(structRequests()[0].params).toEqual([TX_HASH, STACK_OPTIONS]);
    expect(structRequests()[1].params).toEqual([TX_HASH]);
    expect(frame.totalSteps).toBe(3);
  });

  it('rejects with OpcodeTraceUnsupportedError when the node rejects the stack tracer', async () => {
    serveTrace({
      struct: () => Promise.reject(methodMissing('Method not supported', -32004)),
    });
    const error = await fetchOpcodeStackTrace(CHAIN_ID, TX_HASH, 0).catch(
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(OpcodeTraceUnsupportedError);
    expect(isOpcodeTraceUnsupportedError(error)).toBe(true);
    expect(structRequests()).toHaveLength(1);
  });

  it('still extracts the frame when the call tracer fails', async () => {
    serveTrace({
      struct: () => Promise.resolve(stackRaw()),
      callTree: () => Promise.reject(new Error('tracer not supported')),
    });
    const frame = await fetchOpcodeStackTrace(CHAIN_ID, TX_HASH, 1);
    expect(frame.frameLabel).toBe('#1 depth 2 frame');
    expect(frame.steps.map(step => step.pc)).toEqual([0, 1]);
  });

  it('rejects when the frame has no steps', async () => {
    serveTrace({ struct: () => Promise.resolve(stackRaw()) });
    const error = await fetchOpcodeStackTrace(CHAIN_ID, TX_HASH, 9).catch(
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe(
      'Unexpected opcode stack trace result: frame #9 returned no steps',
    );
    expect(isOpcodeTraceUnsupportedError(error)).toBe(false);

    serveTrace({
      struct: () =>
        Promise.resolve({ failed: false, gas: 21_000, returnValue: '0x', structLogs: [] }),
    });
    const empty = await fetchOpcodeStackTrace(CHAIN_ID, TX_HASH, 0).catch(
      (caught: unknown) => caught,
    );
    expect((empty as Error).message).toBe(
      'Unexpected opcode stack trace result: frame #0 returned no steps',
    );
  });

  it('times out a hung stack request and drops the timed-out entry', async () => {
    vi.useFakeTimers();
    requestMock.mockImplementation((args: unknown) =>
      isCallTreeRequest(args) ? Promise.resolve(null) : new Promise<unknown>(() => {}),
    );
    const fetchPromise = fetchOpcodeStackTrace(CHAIN_ID, TX_HASH, 0);
    const rejection = expect(fetchPromise).rejects.toBeInstanceOf(TimeoutError);
    await vi.advanceTimersByTimeAsync(OPCODE_STACK_BUDGET_MS);
    const error = await fetchPromise.catch((caught: unknown) => caught);
    await rejection;
    expect(error).toBeInstanceOf(TimeoutError);
    expect((error as Error).message).toBe('Opcode stack trace timed out after 20000ms');
    expect(vi.getTimerCount()).toBe(0);

    vi.useRealTimers();
    serveTrace({ struct: () => Promise.resolve(stackRaw()) });
    const frame = await fetchOpcodeStackTrace(CHAIN_ID, TX_HASH, 0);
    expect(frame.totalSteps).toBe(3);
    expect(requestMock).toHaveBeenCalledTimes(4);
  });

  it('does not cache a failed stack request', async () => {
    let attempts = 0;
    serveTrace({
      struct: () => {
        attempts += 1;
        return attempts === 1
          ? Promise.reject(new Error('gateway timeout'))
          : Promise.resolve(stackRaw());
      },
    });
    const error = await fetchOpcodeStackTrace(CHAIN_ID, TX_HASH, 0).catch(
      (caught: unknown) => caught,
    );
    expect((error as Error).message).toBe('gateway timeout');
    expect(structRequests()).toHaveLength(1);

    const frame = await fetchOpcodeStackTrace(CHAIN_ID, TX_HASH, 0);
    expect(structRequests()).toHaveLength(2);
    expect(frame.totalSteps).toBe(3);
  });
});

describe('fetchFrameCode', () => {
  const addressOf = (digit: string): string => `0x${digit.repeat(40)}`;
  const MIXED_CASE = '0xA16E02E8F5B5D2BE00000000000000000000C0de';
  const CODE_A = '0x6080604052';
  const CODE_LOWER = '0x60abFE';

  beforeEach(mockRpcBackend);

  const serveCode = (impl: (tag: string) => Promise<unknown>): void => {
    requestMock.mockImplementation((args: unknown) => {
      const request = args as TraceRequest;
      if (request.method !== 'eth_getCode') {
        return Promise.reject(new Error(`unexpected ${request.method}`));
      }
      return impl(String(request.params[1]));
    });
  };

  const codeRequests = (): TraceRequest[] =>
    requestMock.mock.calls
      .map(([args]) => args as TraceRequest)
      .filter(request => request.method === 'eth_getCode');

  it('reads the code from the block before the transaction', async () => {
    serveCode(() => Promise.resolve(CODE_A));
    const address = addressOf('1');
    expect(await fetchFrameCode(CHAIN_ID, address, 12)).toEqual({
      code: CODE_A,
      at: 'prior-block',
    });
    expect(codeRequests()).toEqual([{ method: 'eth_getCode', params: [address, '0xb'] }]);
  });

  it('reads the transaction block when the prior block has no code', async () => {
    serveCode(tag => Promise.resolve(tag === '0xb' ? '0x' : CODE_A));
    expect(await fetchFrameCode(CHAIN_ID, addressOf('2'), 12)).toEqual({
      code: CODE_A,
      at: 'block',
    });
    expect(codeRequests().map(request => request.params[1])).toEqual(['0xb', '0xc']);
  });

  it('reports an account with no code as prior-block 0x', async () => {
    serveCode(() => Promise.resolve('0x'));
    expect(await fetchFrameCode(CHAIN_ID, addressOf('3'), 12)).toEqual({
      code: '0x',
      at: 'prior-block',
    });
    expect(codeRequests().map(request => request.params[1])).toEqual(['0xb', '0xc']);
  });

  it('falls back to latest when the prior block request fails', async () => {
    serveCode(tag =>
      tag === 'latest' ? Promise.resolve(CODE_A) : Promise.reject(new Error('missing trie node')),
    );
    expect(await fetchFrameCode(CHAIN_ID, addressOf('4'), 12)).toEqual({
      code: CODE_A,
      at: 'latest',
    });
    expect(codeRequests().map(request => request.params[1])).toEqual(['0xb', 'latest']);
  });

  it('rejects when latest fails for a null block number', async () => {
    serveCode(() => Promise.reject(new Error('state pruned')));
    const error = await fetchFrameCode(CHAIN_ID, addressOf('5'), null).catch(
      (caught: unknown) => caught,
    );
    expect((error as Error).message).toBe('state pruned');
    expect(codeRequests().map(request => request.params[1])).toEqual(['latest']);
  });

  it('reads latest for a null block number', async () => {
    serveCode(() => Promise.resolve(CODE_A));
    expect(await fetchFrameCode(CHAIN_ID, addressOf('6'), null)).toEqual({
      code: CODE_A,
      at: 'latest',
    });
    expect(codeRequests().map(request => request.params[1])).toEqual(['latest']);
  });

  it('reads block zero at 0x0 and falls back to latest when it fails', async () => {
    serveCode(tag => Promise.resolve(tag === '0x0' ? CODE_A : '0x'));
    expect(await fetchFrameCode(CHAIN_ID, addressOf('7'), 0)).toEqual({
      code: CODE_A,
      at: 'block',
    });
    expect(codeRequests().map(request => request.params[1])).toEqual(['0x0']);

    serveCode(tag =>
      tag === 'latest' ? Promise.resolve(CODE_A) : Promise.reject(new Error('missing trie node')),
    );
    expect(await fetchFrameCode(CHAIN_ID, addressOf('8'), 0)).toEqual({
      code: CODE_A,
      at: 'latest',
    });
    expect(codeRequests().map(request => request.params[1])).toEqual(['0x0', '0x0', 'latest']);
  });

  it('caches per chain, address (case-insensitive) and block', async () => {
    serveCode(() => Promise.resolve(CODE_A));
    const first = fetchFrameCode(CHAIN_ID, MIXED_CASE, 12);
    expect(fetchFrameCode(CHAIN_ID, MIXED_CASE.toLowerCase(), 12)).toBe(first);
    await first;
    expect(requestMock).toHaveBeenCalledTimes(1);

    await fetchFrameCode(CHAIN_ID, MIXED_CASE, 13);
    expect(requestMock).toHaveBeenCalledTimes(2);
    await fetchFrameCode(CHAIN_ID + 1, MIXED_CASE, 12);
    expect(requestMock).toHaveBeenCalledTimes(3);
    await fetchFrameCode(CHAIN_ID, MIXED_CASE, null);
    expect(requestMock).toHaveBeenCalledTimes(4);
  });

  it('lowercases the returned hex', async () => {
    serveCode(() => Promise.resolve(CODE_LOWER));
    expect(await fetchFrameCode(CHAIN_ID, addressOf('9'), 12)).toEqual({
      code: CODE_LOWER.toLowerCase(),
      at: 'prior-block',
    });
  });

  it('rejects malformed code results without caching them', async () => {
    const address = addressOf('a');
    for (const malformed of ['0xzz', '0X60', '60', '', null, 42, ['0x60']]) {
      serveCode(() => Promise.resolve(malformed));
      const error = await fetchFrameCode(CHAIN_ID, address, 12).catch((caught: unknown) => caught);
      expect(error, String(malformed)).toBeInstanceOf(Error);
      expect((error as Error).message, String(malformed)).toBe('Unexpected eth_getCode result');
      expect(isOpcodeTraceUnsupportedError(error)).toBe(false);
    }
    expect(codeRequests()).toHaveLength(7);
  });

  it('rejects a malformed prior-block result instead of falling back to latest', async () => {
    serveCode(() => Promise.resolve(null));
    const error = await fetchFrameCode(CHAIN_ID, addressOf('b'), 12).catch(
      (caught: unknown) => caught,
    );
    expect((error as Error).message).toBe('Unexpected eth_getCode result');
    expect(codeRequests().map(request => request.params[1])).toEqual(['0xb']);
  });

  it('does not cache a failed code request', async () => {
    let attempts = 0;
    serveCode(() => {
      attempts += 1;
      return attempts === 1 ? Promise.reject(new Error('rate limited')) : Promise.resolve(CODE_A);
    });
    const address = addressOf('c');
    const error = await fetchFrameCode(CHAIN_ID, address, null).catch((caught: unknown) => caught);
    expect((error as Error).message).toBe('rate limited');
    expect(await fetchFrameCode(CHAIN_ID, address, null)).toEqual({
      code: CODE_A,
      at: 'latest',
    });
    expect(codeRequests()).toHaveLength(2);
  });
});
