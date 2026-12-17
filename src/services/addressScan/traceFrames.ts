import type { CallTraceNode } from '../../util/traceFormat';

// ============================================
// Trace flattening (pure) — internal-tx frames for one address
// ============================================

// Only the four call-frame types become internal-tx rows: CREATE/CREATE2
// describe code deployment (their `to` is the created contract) and
// SELFDESTRUCT a refund — none is a call between two existing addresses.
// Compared lowercased against the normalized node's verbatim type.
const RECORDED_CALL_TYPES: readonly string[] = ['call', 'callcode', 'delegatecall', 'staticcall'];

/** One flattened callTracer frame that involves the scanned address. */
export type FlattenedTraceFrame = {
  /** Depth-joined child-index path from the traced root ('0' = the root's first sub-call, '0.1' that child's second). */
  tracePath: string;
  /** Frame sender, verbatim from the normalized tree. */
  from: string;
  /** Frame callee, verbatim from the normalized tree. */
  to: string;
  /** Exact wei moved by the frame; 0n when the node reported no value (honest absence — see the walk comment). */
  value: bigint;
  /** call/callcode/delegatecall/staticcall, lowercase. */
  callType: string;
  /** True when the frame reported an error or revert reason. */
  reverted: boolean;
  /** The parent transaction's position in block.transactions. */
  transactionIndex: number;
};

const frameSideMatches = (side: string | null, address: string): boolean =>
  side !== null && side.toLowerCase() === address.toLowerCase();

/**
 * Flatten one normalized callTracer tree into the internal-tx frames the
 * walk records for the scanned address: frames BELOW the root
 * (depth >= 1 — the root IS the external transaction the tx list already
 * shows) whose from OR to equals the address (case-insensitive) and
 * whose type is one of the four recorded call types. DFS pre-order =
 * execution order, so output is deterministic. tracePath indexes count
 * EVERY child of the tree — dropped frames (other types, other
 * addresses) still occupy their positional slot, keeping paths stable
 * against the raw trace. Frames missing from/to (degenerate provider
 * data — the four call types always report both) cannot be stored
 * honestly and are skipped.
 */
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
        // Kept frames always involve the address, but value-carrying is
        // not guaranteed (STATICCALL commonly omits it): null stores as
        // 0n — honest absence of a reported value, never a fabricated
        // transfer.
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
