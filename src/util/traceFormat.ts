import { selectorOf } from './txDecode';
import { parseQuantity } from './strictInteger';
import { METHOD_UNSUPPORTED_PATTERN } from './errorHandler';

export type UntypedRpcRequestArgs = { method: string; params: unknown[] };

export function clientRequest(client: unknown, args: UntypedRpcRequestArgs): Promise<unknown> {
  return (client as { request: (a: UntypedRpcRequestArgs) => Promise<unknown> }).request(args);
}

export type CallTraceNode = {
  type: string;
  from: string | null;
  to: string | null;
  value: bigint | null;
  gas: bigint | null;
  gasUsed: bigint | null;
  input: string | null;
  output: string | null;
  selector: string | null;
  error: string | null;
  revertReason: string | null;
  depth: number;
  calls: CallTraceNode[];
};

const optionalString = (raw: unknown): string | null =>
  typeof raw === 'string' && raw !== '' ? raw : null;

const normalizeNode = (raw: unknown, depth: number): CallTraceNode | null => {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  if (typeof record.type !== 'string' || record.type === '') return null;
  const input = optionalString(record.input);
  const calls = Array.isArray(record.calls)
    ? record.calls
        .map(child => normalizeNode(child, depth + 1))
        .filter((child): child is CallTraceNode => child !== null)
    : [];
  return {
    type: record.type,
    from: optionalString(record.from),
    to: optionalString(record.to),
    value: parseQuantity(record.value),
    gas: parseQuantity(record.gas),
    gasUsed: parseQuantity(record.gasUsed),
    input,
    output: optionalString(record.output),
    selector: selectorOf(input ?? undefined),
    error: optionalString(record.error),
    revertReason: optionalString(record.revertReason),
    depth,
    calls,
  };
};

export function normalizeCallTrace(raw: unknown): CallTraceNode | null {
  return normalizeNode(raw, 0);
}

export function countNodes(node: CallTraceNode): number {
  return 1 + node.calls.reduce((total, child) => total + countNodes(child), 0);
}

export function maxDepth(node: CallTraceNode): number {
  return node.calls.reduce((deepest, child) => Math.max(deepest, maxDepth(child) + 1), 0);
}

export function countFailedCalls(node: CallTraceNode): number {
  const self = node.error !== null || node.revertReason !== null ? 1 : 0;
  return self + node.calls.reduce((total, child) => total + countFailedCalls(child), 0);
}

export const errorChainText = (error: unknown): string => {
  const parts: string[] = [];
  let current: unknown = error;
  for (let hop = 0; hop < 8 && typeof current === 'object' && current !== null; hop += 1) {
    const record = current as Record<string, unknown>;
    if (typeof record.message === 'string') parts.push(record.message);
    if (record.code !== undefined) parts.push(String(record.code));
    current = record.cause;
  }
  return parts.join('\n');
};

export function isTraceUnsupportedError(error: unknown): boolean {
  const text = typeof error === 'string' ? error : errorChainText(error);
  return METHOD_UNSUPPORTED_PATTERN.test(text) || text.includes('-32601');
}
