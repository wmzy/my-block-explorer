import { rpcRequest } from './callTraceRpc';
import { analyzeOpcodeTrace, type OpcodeTraceAnalysis } from './opcodeTrace';
import { createTtlLruCache } from './ttlLruCache';
import { errorChainText, isTraceUnsupportedError, normalizeCallTrace } from './traceFormat';
import { withTimeout } from './withTimeout';

export const OPCODE_TRACE_BUDGET_MS = 15_000;

// One opcode trace per tx shared by every card that shows it. A settled entry is served
// again; a failed, unsupported or timed-out request is dropped so the next caller reaches
// the node again.
const OPCODE_TRACE_CACHE_TTL_MS = 5 * 60_000;
const OPCODE_TRACE_CACHE_MAX_ENTRIES = 32;
const opcodeTraceRequests = createTtlLruCache<Promise<OpcodeTraceAnalysis>>({
  ttlMs: OPCODE_TRACE_CACHE_TTL_MS,
  maxEntries: OPCODE_TRACE_CACHE_MAX_ENTRIES,
});

const opcodeTraceKey = (chainId: number, txHash: string): string => `${chainId}:${txHash}`;

export class OpcodeTraceUnsupportedError extends Error {
  constructor() {
    super('opcode trace needs debug_traceTransaction with the default struct logger');
    this.name = 'OpcodeTraceUnsupportedError';
  }
}

export const isOpcodeTraceUnsupportedError = (error: unknown): boolean =>
  error instanceof OpcodeTraceUnsupportedError;

const STRUCT_LOG_OPTIONS = { disableStack: true, disableMemory: true, disableStorage: true };

const UNSUPPORTED_CODE_PATTERN = /-32004\b/;
const INVALID_PARAM_PATTERN = /-32602|invalid|unknown field|expected/i;

const failureText = (error: unknown): string =>
  typeof error === 'string' ? error : errorChainText(error);

const isUnsupportedFailure = (error: unknown): boolean =>
  isTraceUnsupportedError(error) || UNSUPPORTED_CODE_PATTERN.test(failureText(error));

const requestStructLogs = async (chainId: number, txHash: string): Promise<unknown> => {
  try {
    return await rpcRequest(chainId, {
      method: 'debug_traceTransaction',
      params: [txHash, STRUCT_LOG_OPTIONS],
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
    requestStructLogs(chainId, txHash),
    requestCallTrace(chainId, txHash),
  ]);
  const analysis = analyzeOpcodeTrace(raw, callTrace);
  if (analysis === null) {
    throw new Error('Unexpected opcode trace result: the node returned no structLogs array');
  }
  return analysis;
};

export function fetchOpcodeTrace(chainId: number, txHash: string): Promise<OpcodeTraceAnalysis> {
  const key = opcodeTraceKey(chainId, txHash);
  const cached = opcodeTraceRequests.get(key);
  if (cached !== undefined) return cached;
  const entry = withTimeout(requestTrace(chainId, txHash), OPCODE_TRACE_BUDGET_MS, 'Opcode trace');
  opcodeTraceRequests.set(key, entry);
  entry.catch(() => {
    if (opcodeTraceRequests.get(key) === entry) opcodeTraceRequests.delete(key);
  });
  return entry;
}

export function resetOpcodeTraceFor(chainId: number, txHash: string): void {
  opcodeTraceRequests.delete(opcodeTraceKey(chainId, txHash));
}
