import { createRpcClient } from './realTimeData';
import {
  clientRequest,
  normalizeCallTrace,
  type CallTraceNode,
  type UntypedRpcRequestArgs,
} from './traceFormat';

export async function rpcRequest(chainId: number, args: UntypedRpcRequestArgs): Promise<unknown> {
  const client = await createRpcClient(chainId);
  return clientRequest(client, args);
}

export async function fetchCallTraceTree(
  chainId: number,
  txHash: string,
): Promise<CallTraceNode | null> {
  const raw = await rpcRequest(chainId, {
    method: 'debug_traceTransaction',
    params: [txHash, { tracer: 'callTracer' }],
  });
  return normalizeCallTrace(raw);
}
