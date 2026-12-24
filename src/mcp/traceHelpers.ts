import { isRecord } from '@/util/isRecord';
import { parseQuantity } from '@/util/strictInteger';
import type { DecodedFrameCall, DecodedRevert, DecodedTraceNode } from '@/util/traceDecode';
import type { CallTraceNode } from '@/util/traceFormat';

/** One call-tracer frame of the decoded tree, flattened in depth-first preorder. */
export type FlatTraceFrame = {
  /** Preorder index; 0 is the transaction root frame. */
  index: number;
  parentIndex: number | null;
  depth: number;
  type: string;
  from: string | null;
  to: string | null;
  value: bigint | null;
  gas: bigint | null;
  gasUsed: bigint | null;
  selector: string | null;
  error: string | null;
  revertReason: string | null;
  /** Byte length of the frame's calldata (init code for CREATE types); null when absent. */
  inputBytes: number | null;
  /** Byte length of the frame's return data; null when absent. */
  outputBytes: number | null;
  /** Raw calldata hex; null unless raw data was requested. */
  input: string | null;
  /** Raw return data hex; null unless raw data was requested. */
  output: string | null;
  decodedCalls: DecodedFrameCall[];
  revert: DecodedRevert | null;
};

export type TrimmedTraceFrames = {
  frames: FlatTraceFrame[];
  totalFrames: number;
  truncated: boolean;
};

const hexByteLength = (hex: string | null): number | null =>
  hex?.startsWith('0x') === true ? (hex.length - 2) / 2 : null;

/** Depth-first preorder flattening: the root is row 0 and every row points at its parent row. */
export function flattenDecodedFrames(
  root: DecodedTraceNode,
  includeRawData: boolean,
): FlatTraceFrame[] {
  const frames: FlatTraceFrame[] = [];
  const visit = (node: DecodedTraceNode, parentIndex: number | null): void => {
    const { frame } = node;
    const index = frames.length;
    frames.push({
      index,
      parentIndex,
      depth: frame.depth,
      type: frame.type,
      from: frame.from,
      to: frame.to,
      value: frame.value,
      gas: frame.gas,
      gasUsed: frame.gasUsed,
      selector: frame.selector,
      error: frame.error,
      revertReason: frame.revertReason,
      inputBytes: hexByteLength(frame.input),
      outputBytes: hexByteLength(frame.output),
      input: includeRawData ? frame.input : null,
      output: includeRawData ? frame.output : null,
      decodedCalls: node.calls,
      revert: node.revert,
    });
    for (const child of node.children) visit(child, index);
  };
  visit(root, null);
  return frames;
}

export function trimTraceFrames(
  frames: readonly FlatTraceFrame[],
  maxFrames: number,
): TrimmedTraceFrames {
  return {
    frames: frames.slice(0, maxFrames),
    totalFrames: frames.length,
    truncated: frames.length > maxFrames,
  };
}

/** A child frame of the top-level transaction call (an internal call or value transfer). */
export type InternalFrame = {
  /** Preorder index over ALL child frames; stable when zero-value frames are omitted. */
  index: number;
  depth: number;
  type: string;
  from: string | null;
  to: string | null;
  value: bigint | null;
  gas: bigint | null;
  gasUsed: bigint | null;
  selector: string | null;
  error: string | null;
  revertReason: string | null;
};

export type InternalTransfers = {
  frames: InternalFrame[];
  totalChildFrames: number;
  valueChildFrames: number;
  omittedZeroValue: number;
};

/**
 * Child frames (the root is excluded) in execution order. With `includeZeroValue`
 * false only value-bearing frames are returned, keeping their original indices.
 */
export function flattenInternalTransfers(
  root: CallTraceNode,
  includeZeroValue: boolean,
): InternalTransfers {
  const frames: InternalFrame[] = [];
  let totalChildFrames = 0;
  let valueChildFrames = 0;
  const visit = (node: CallTraceNode): void => {
    for (const child of node.calls) {
      const index = totalChildFrames;
      totalChildFrames += 1;
      const hasValue = (child.value ?? 0n) > 0n;
      if (hasValue) valueChildFrames += 1;
      if (includeZeroValue || hasValue) {
        frames.push({
          index,
          depth: child.depth,
          type: child.type,
          from: child.from,
          to: child.to,
          value: child.value,
          gas: child.gas,
          gasUsed: child.gasUsed,
          selector: child.selector,
          error: child.error,
          revertReason: child.revertReason,
        });
      }
      visit(child);
    }
  };
  visit(root);
  return {
    frames,
    totalChildFrames,
    valueChildFrames,
    omittedZeroValue: totalChildFrames - frames.length,
  };
}

export type ReceiptLog = {
  address: string;
  topics: string[];
  data: string;
  logIndex: number | null;
  removed: boolean;
};

const readTopics = (raw: unknown): string[] => {
  if (!Array.isArray(raw)) return [];
  const items: unknown[] = raw;
  return items.filter((topic): topic is string => typeof topic === 'string');
};

const readLogIndex = (raw: unknown): number | null => {
  if (raw === null || raw === undefined) return null;
  const quantity = parseQuantity(raw);
  if (quantity === null) return null;
  const index = Number(quantity);
  return Number.isSafeInteger(index) ? index : null;
};

/**
 * Logs of a viem `TransactionReceipt` or a plain JSON receipt (quantities as
 * number / bigint / hex). Null when `receipt` carries no `logs` array; entries
 * without a string address and 0x-prefixed data are skipped.
 */
export function readReceiptLogs(receipt: unknown): ReceiptLog[] | null {
  if (!isRecord(receipt) || !Array.isArray(receipt.logs)) return null;
  const logs: ReceiptLog[] = [];
  for (const entry of receipt.logs as unknown[]) {
    if (!isRecord(entry)) continue;
    const { address, data } = entry;
    if (typeof address !== 'string' || typeof data !== 'string' || !data.startsWith('0x')) {
      continue;
    }
    logs.push({
      address,
      topics: readTopics(entry.topics),
      data,
      logIndex: readLogIndex(entry.logIndex),
      removed: entry.removed === true,
    });
  }
  return logs;
}
