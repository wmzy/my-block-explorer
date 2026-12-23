import { rpcRequest } from './callTraceRpc';
import { normalizePrestateDiff, normalizeReplayStateDiff, type StateDiff } from './stateDiffFormat';
import { errorChainText, isTraceUnsupportedError } from './traceFormat';
import { withTimeout } from './withTimeout';

export const STATE_DIFF_BUDGET_MS = 10_000;

export class StateDiffUnsupportedError extends Error {
  constructor() {
    super('state diff needs debug_traceTransaction (prestateTracer) or trace_replayTransaction');
    this.name = 'StateDiffUnsupportedError';
  }
}

export const isStateDiffUnsupportedError = (error: unknown): boolean =>
  error instanceof StateDiffUnsupportedError;

const TRACER_MISSING_PATTERN = /tracer not found|unknown tracer|invalid tracer/i;

const isUnsupportedAttempt = (error: unknown): boolean =>
  isTraceUnsupportedError(error) || TRACER_MISSING_PATTERN.test(errorChainText(error));

const requestPrestate = async (chainId: number, txHash: string): Promise<StateDiff> => {
  const raw = await rpcRequest(chainId, {
    method: 'debug_traceTransaction',
    params: [txHash, { tracer: 'prestateTracer', tracerConfig: { diffMode: true } }],
  });
  const diff = normalizePrestateDiff(raw);
  if (diff === null) {
    throw new Error('Unexpected state diff result: the prestate tracer returned no pre/post maps');
  }
  return diff;
};

const requestReplay = async (chainId: number, txHash: string): Promise<StateDiff> => {
  const raw = await rpcRequest(chainId, {
    method: 'trace_replayTransaction',
    params: [txHash, ['stateDiff']],
  });
  const diff = normalizeReplayStateDiff(raw);
  if (diff === null) {
    throw new Error('Unexpected state diff result: trace_replayTransaction returned no stateDiff');
  }
  return diff;
};

const requestWithFallback = async (chainId: number, txHash: string): Promise<StateDiff> => {
  let firstError: unknown;
  try {
    return await requestPrestate(chainId, txHash);
  } catch (error) {
    firstError = error;
  }
  try {
    return await requestReplay(chainId, txHash);
  } catch (error) {
    if (isUnsupportedAttempt(firstError) && isUnsupportedAttempt(error)) {
      throw new StateDiffUnsupportedError();
    }
    throw error;
  }
};

export function fetchStateDiff(chainId: number, txHash: string): Promise<StateDiff> {
  return withTimeout(requestWithFallback(chainId, txHash), STATE_DIFF_BUDGET_MS, 'State diff');
}
