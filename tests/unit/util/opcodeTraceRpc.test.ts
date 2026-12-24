import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  OPCODE_TRACE_BUDGET_MS,
  OpcodeTraceUnsupportedError,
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
