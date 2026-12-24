import { rpcRequest } from './callTraceRpc';
import {
  analyzeOpcodeTrace,
  extractFrameStackTrace,
  type FrameStackTrace,
  type OpcodeTraceAnalysis,
} from './opcodeTrace';
import { createTtlLruCache, type TtlLruCache } from './ttlLruCache';
import { errorChainText, isTraceUnsupportedError, normalizeCallTrace } from './traceFormat';
import { withTimeout } from './withTimeout';

export const OPCODE_TRACE_BUDGET_MS = 15_000;

// One opcode trace per tx shared by every card that shows it. A settled entry is served
// again; a failed, unsupported or timed-out request is dropped so the next caller reaches
// the node again. The stack and frame-code caches below follow the same rules.
const OPCODE_TRACE_CACHE_TTL_MS = 5 * 60_000;
const OPCODE_TRACE_CACHE_MAX_ENTRIES = 32;
const opcodeTraceRequests = createTtlLruCache<Promise<OpcodeTraceAnalysis>>({
  ttlMs: OPCODE_TRACE_CACHE_TTL_MS,
  maxEntries: OPCODE_TRACE_CACHE_MAX_ENTRIES,
});

const opcodeTraceKey = (chainId: number, txHash: string): string => `${chainId}:${txHash}`;

const sharedRequest = <T>(
  cache: TtlLruCache<Promise<T>>,
  key: string,
  start: () => Promise<T>,
): Promise<T> => {
  const cached = cache.get(key);
  if (cached !== undefined) return cached;
  const entry = start();
  cache.set(key, entry);
  entry.catch(() => {
    if (cache.get(key) === entry) cache.delete(key);
  });
  return entry;
};

export class OpcodeTraceUnsupportedError extends Error {
  constructor() {
    super('opcode trace needs debug_traceTransaction with the default struct logger');
    this.name = 'OpcodeTraceUnsupportedError';
  }
}

export const isOpcodeTraceUnsupportedError = (error: unknown): boolean =>
  error instanceof OpcodeTraceUnsupportedError;

type StructLogOptions = {
  disableStack: boolean;
  disableMemory: boolean;
  disableStorage: boolean;
};

const STRUCT_LOG_OPTIONS: StructLogOptions = {
  disableStack: true,
  disableMemory: true,
  disableStorage: true,
};

const STACK_LOG_OPTIONS: StructLogOptions = {
  disableStack: false,
  disableMemory: true,
  disableStorage: true,
};

const UNSUPPORTED_CODE_PATTERN = /-32004\b/;
const INVALID_PARAM_PATTERN = /-32602|invalid|unknown field|expected/i;

const failureText = (error: unknown): string =>
  typeof error === 'string' ? error : errorChainText(error);

const isUnsupportedFailure = (error: unknown): boolean =>
  isTraceUnsupportedError(error) || UNSUPPORTED_CODE_PATTERN.test(failureText(error));

const requestStructLogs = async (
  chainId: number,
  txHash: string,
  options: StructLogOptions,
): Promise<unknown> => {
  try {
    return await rpcRequest(chainId, {
      method: 'debug_traceTransaction',
      params: [txHash, options],
    });
  } catch (error) {
    if (isUnsupportedFailure(error)) throw new OpcodeTraceUnsupportedError();
    if (!INVALID_PARAM_PATTERN.test(failureText(error))) throw error;
  }
  // Some nodes reject the tracer options object; fall back to the node's defaults.
  try {
    return await rpcRequest(chainId, { method: 'debug_traceTransaction', params: [txHash] });
  } catch (error) {
    if (isUnsupportedFailure(error)) throw new OpcodeTraceUnsupportedError();
    throw error;
  }
};

const requestCallTrace = async (
  chainId: number,
  txHash: string,
): Promise<ReturnType<typeof normalizeCallTrace>> => {
  try {
    const raw = await rpcRequest(chainId, {
      method: 'debug_traceTransaction',
      params: [txHash, { tracer: 'callTracer' }],
    });
    return normalizeCallTrace(raw);
  } catch {
    // Frame alignment degrades to depth-only inference; the card still renders.
    return null;
  }
};

const requestTrace = async (chainId: number, txHash: string): Promise<OpcodeTraceAnalysis> => {
  const [raw, callTrace] = await Promise.all([
    requestStructLogs(chainId, txHash, STRUCT_LOG_OPTIONS),
    requestCallTrace(chainId, txHash),
  ]);
  const analysis = analyzeOpcodeTrace(raw, callTrace);
  if (analysis === null) {
    throw new Error('Unexpected opcode trace result: the node returned no structLogs array');
  }
  return analysis;
};

export function fetchOpcodeTrace(chainId: number, txHash: string): Promise<OpcodeTraceAnalysis> {
  return sharedRequest(opcodeTraceRequests, opcodeTraceKey(chainId, txHash), () =>
    withTimeout(requestTrace(chainId, txHash), OPCODE_TRACE_BUDGET_MS, 'Opcode trace'),
  );
}

/** Budget for a stack-enabled trace request (larger payload than the default trace). */
export const OPCODE_STACK_BUDGET_MS = 20_000;

// Stack traces are large and requested per frame: only a handful is kept.
const OPCODE_STACK_CACHE_TTL_MS = 5 * 60_000;
const OPCODE_STACK_CACHE_MAX_ENTRIES = 8;
const opcodeStackRequests = createTtlLruCache<Promise<FrameStackTrace>>({
  ttlMs: OPCODE_STACK_CACHE_TTL_MS,
  maxEntries: OPCODE_STACK_CACHE_MAX_ENTRIES,
});

const requestStackTrace = async (
  chainId: number,
  txHash: string,
  frameIndex: number,
): Promise<FrameStackTrace> => {
  const [raw, callTrace] = await Promise.all([
    requestStructLogs(chainId, txHash, STACK_LOG_OPTIONS),
    requestCallTrace(chainId, txHash),
  ]);
  const frameStack = extractFrameStackTrace(raw, callTrace, frameIndex);
  if (frameStack === null) {
    throw new Error(`Unexpected opcode stack trace result: frame #${frameIndex} returned no steps`);
  }
  return frameStack;
};

export function resetOpcodeTraceFor(chainId: number, txHash: string): void {
  opcodeTraceRequests.delete(opcodeTraceKey(chainId, txHash));
  // Stack entries are keyed per frame and at most eight exist: dropping all of
  // them re-requests this tx without tracking which keys belong to it.
  opcodeStackRequests.clear();
}

/**
 * Fetch one frame's steps with stack snapshots. Requests a stack-enabled trace
 * (falling back to node defaults when the options object is rejected) plus the
 * call tracer for alignment; returns the frame's steps capped at
 * `FRAME_STACK_MAX_STEPS`. Throws `OpcodeTraceUnsupportedError` when the node
 * lacks the default struct logger. Failures are not cached.
 */
export function fetchOpcodeStackTrace(
  chainId: number,
  txHash: string,
  frameIndex: number,
): Promise<FrameStackTrace> {
  return sharedRequest(
    opcodeStackRequests,
    `${opcodeTraceKey(chainId, txHash)}:${frameIndex}`,
    () =>
      withTimeout(
        requestStackTrace(chainId, txHash, frameIndex),
        OPCODE_STACK_BUDGET_MS,
        'Opcode stack trace',
      ),
  );
}

/** Which block the frame code was read at. */
export type FrameCodeSource = 'prior-block' | 'block' | 'latest';

export type FrameCode = {
  /** Bytecode hex; `0x` when the account has no code. */
  code: string;
  /** Where the code came from, for the honesty caveat. */
  at: FrameCodeSource;
};

const FRAME_CODE_CACHE_TTL_MS = 5 * 60_000;
const FRAME_CODE_CACHE_MAX_ENTRIES = 32;
const frameCodeRequests = createTtlLruCache<Promise<FrameCode>>({
  ttlMs: FRAME_CODE_CACHE_TTL_MS,
  maxEntries: FRAME_CODE_CACHE_MAX_ENTRIES,
});

const frameCodeKey = (chainId: number, address: string, blockNumber: number | null): string =>
  `${chainId}:${address.toLowerCase()}:${blockNumber ?? 'latest'}`;

const requestCode = async (chainId: number, address: string, tag: string): Promise<unknown> =>
  rpcRequest(chainId, { method: 'eth_getCode', params: [address, tag] });

const normalizeCode = (raw: unknown): string => {
  if (typeof raw !== 'string' || !/^0x[0-9a-fA-F]*$/.test(raw)) {
    throw new Error('Unexpected eth_getCode result');
  }
  return raw.toLowerCase();
};

const requestFrameCode = async (
  chainId: number,
  address: string,
  blockNumber: number | null,
): Promise<FrameCode> => {
  const readLatest = async (): Promise<FrameCode> => ({
    code: normalizeCode(await requestCode(chainId, address, 'latest')),
    at: 'latest',
  });
  if (blockNumber === null) return readLatest();

  // The frame ran the prior block's code unless the contract was deployed
  // earlier in the same block (`block`). Only an RPC failure (the node cannot
  // serve historical state) falls back to `latest`.
  const beforeTag = blockNumber === 0 ? '0x0' : `0x${(blockNumber - 1).toString(16)}`;
  const beforeRaw = await requestCode(chainId, address, beforeTag).catch(() => undefined);
  if (beforeRaw === undefined) return readLatest();
  const before = normalizeCode(beforeRaw);
  if (blockNumber === 0) return { code: before, at: 'block' };
  if (before !== '0x') return { code: before, at: 'prior-block' };

  const code = normalizeCode(await requestCode(chainId, address, `0x${blockNumber.toString(16)}`));
  return code === '0x' ? { code, at: 'prior-block' } : { code, at: 'block' };
};

/**
 * Read an account's bytecode as of the block before a transaction: tries
 * `blockNumber - 1`, then `blockNumber` when the prior block has no code
 * (contract deployed earlier in the same block), and falls back to `latest`
 * when historical state is unavailable. Cached per (chain, address, block).
 */
export function fetchFrameCode(
  chainId: number,
  address: string,
  blockNumber: number | null,
): Promise<FrameCode> {
  return sharedRequest(frameCodeRequests, frameCodeKey(chainId, address, blockNumber), () =>
    requestFrameCode(chainId, address, blockNumber),
  );
}
