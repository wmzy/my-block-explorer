import type { CallTraceNode } from '../../util/traceFormat';

const RECORDED_CALL_TYPES: readonly string[] = ['call', 'callcode', 'delegatecall', 'staticcall'];

type FlattenedTraceFrame = {
  tracePath: string;
  from: string;
  to: string;
  value: bigint;
  callType: string;
  reverted: boolean;
  transactionIndex: number;
};

const frameSideMatches = (side: string | null, address: string): boolean =>
  side !== null && side.toLowerCase() === address.toLowerCase();

export const flattenTraceFramesForAddress = (
  root: CallTraceNode,
  address: string,
  transactionIndex: number,
): FlattenedTraceFrame[] => {
  const frames: FlattenedTraceFrame[] = [];
  const walk = (node: CallTraceNode, path: readonly number[]): void => {
    const callType = node.type.toLowerCase();
    if (
      node.depth >= 1 &&
      RECORDED_CALL_TYPES.includes(callType) &&
      node.from !== null &&
      node.to !== null &&
      (frameSideMatches(node.from, address) || frameSideMatches(node.to, address))
    ) {
      frames.push({
        tracePath: path.join('.'),
        from: node.from,
        to: node.to,
        value: node.value ?? 0n,
        callType,
        reverted: node.error !== null || node.revertReason !== null,
        transactionIndex,
      });
    }
    node.calls.forEach((child, childIndex) => walk(child, [...path, childIndex]));
  };
  walk(root, []);
  return frames;
};
