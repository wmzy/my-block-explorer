import type { CallTraceNode } from '@/util/traceFormat';
import { formatNumber } from '@/util/format';
import { runBoundedPool } from '@/util/boundedPool';

export type InternalTxRow = {
  txHash: string;
  from: string | null;
  to: string | null;
  value: bigint | null;
  depth: number;
  type: string;
};

export const MAX_INTERNAL_TRACE_DEPTH = 128;

export const MAX_ROWS_PER_TX = 200;

const MAX_TOTAL_ROWS = 1000;

export const DEFAULT_INTERNAL_TX_DEPTH = 25;

export const MIN_INTERNAL_TX_DEPTH = 10;
export const MAX_INTERNAL_TX_DEPTH = 200;

export const clampInternalTxDepth = (depth: number): number =>
  Math.min(MAX_INTERNAL_TX_DEPTH, Math.max(MIN_INTERNAL_TX_DEPTH, Math.floor(depth)));

type InternalTxScope<T> = {
  txs: T[];
  truncated: boolean;
};

export function selectTraceScope<T extends { hash: string }>(
  txs: readonly T[],
  depth: number,
): InternalTxScope<T> {
  const bounded = Math.max(0, Math.floor(depth));
  return {
    txs: txs.slice(0, bounded),
    truncated: txs.length > bounded,
  };
}

type InternalTxFlattenOptions = {
  maxDepth?: number;
  maxRowsPerTx?: number;
};

type InternalTxFlattenResult = {
  rows: InternalTxRow[];
  truncated: boolean;
};

const sameAddress = (a: string | null, b: string): boolean =>
  a !== null && a.toLowerCase() === b.toLowerCase();

export function isInternalTxRow(node: CallTraceNode, viewedAddress: string): boolean {
  if (node.value !== null && node.value > 0n) return true;
  return sameAddress(node.from, viewedAddress) || sameAddress(node.to, viewedAddress);
}

// Depth-first (pre-order) walk of a callTracer tree: collect at most maxRows rows (the
// root frame at depth 0 is never a row) and report whether either limit cut the walk short.
export function flattenTraceTree<Row>(
  root: CallTraceNode,
  options: {
    maxDepth: number;
    maxRows: number;
    toRow: (node: CallTraceNode) => Row | null;
  },
): { rows: Row[]; truncated: boolean } {
  const { maxDepth, maxRows, toRow } = options;
  const rows: Row[] = [];
  let truncated = false;

  const walk = (node: CallTraceNode): boolean => {
    if (rows.length >= maxRows) {
      truncated = true;
      return true;
    }
    if (node.depth > 0) {
      const row = toRow(node);
      if (row !== null) rows.push(row);
    }
    if (node.depth >= maxDepth) {
      if (node.calls.length > 0) truncated = true;
      return false;
    }
    return node.calls.some(child => walk(child));
  };

  walk(root);
  return { rows, truncated };
}

export function flattenInternalTxTree(
  txHash: string,
  root: CallTraceNode,
  viewedAddress: string,
  options: InternalTxFlattenOptions = {},
): InternalTxFlattenResult {
  return flattenTraceTree<InternalTxRow>(root, {
    maxDepth: options.maxDepth ?? MAX_INTERNAL_TRACE_DEPTH,
    maxRows: options.maxRowsPerTx ?? MAX_ROWS_PER_TX,
    toRow: node =>
      isInternalTxRow(node, viewedAddress)
        ? {
            txHash,
            from: node.from,
            to: node.to,
            value: node.value,
            depth: node.depth,
            type: node.type,
          }
        : null,
  });
}

export type TraceTxOutcome<Row = InternalTxRow> =
  | { hash: string; status: 'traced'; rows: Row[]; truncated: boolean }
  | { hash: string; status: 'failed'; message: string }
  | { hash: string; status: 'unsupported'; message: string };

export type FailedTraceTx = {
  hash: string;
  message: string;
  unsupported: boolean;
};

export type InternalTxAggregate = {
  rows: InternalTxRow[];
  truncated: boolean;
  failedTxs: FailedTraceTx[];
  tracedCount: number;
  unsupported: boolean;
};

type TracedOutcome<Row> = Extract<TraceTxOutcome<Row>, { status: 'traced' }>;

// Splits outcomes into the traced ones and the recorded failures.
export function partitionTraceOutcomes<Row>(outcomes: readonly TraceTxOutcome<Row>[]): {
  traced: TracedOutcome<Row>[];
  failedTxs: FailedTraceTx[];
} {
  const traced: TracedOutcome<Row>[] = [];
  const failedTxs: FailedTraceTx[] = [];
  for (const outcome of outcomes) {
    if (outcome.status === 'traced') traced.push(outcome);
    else {
      failedTxs.push({
        hash: outcome.hash,
        message: outcome.message,
        unsupported: outcome.status === 'unsupported',
      });
    }
  }
  return { traced, failedTxs };
}

// Unsupported is a verdict about the whole scan: it needs a failed unsupported attempt and no traced tx.
export const onlyUnsupported = (
  traced: readonly unknown[],
  failedTxs: readonly FailedTraceTx[],
): boolean => traced.length === 0 && failedTxs.some(f => f.unsupported);

export function tracedSummary(rowCount: number, rowNoun: string, tracedCount: number): string {
  return `${pluralize(rowCount, rowNoun)} across ${pluralize(tracedCount, 'traced transaction')}`;
}

export function aggregateInternalTxns(
  outcomes: readonly TraceTxOutcome[],
  options: { maxTotalRows?: number } = {},
): InternalTxAggregate {
  const maxTotalRows = options.maxTotalRows ?? MAX_TOTAL_ROWS;
  const { traced, failedTxs } = partitionTraceOutcomes(outcomes);
  const rows: InternalTxRow[] = [];
  let truncated = traced.some(outcome => outcome.truncated);
  for (const outcome of traced) {
    for (const row of outcome.rows) {
      if (rows.length >= maxTotalRows) {
        truncated = true;
        break;
      }
      rows.push(row);
    }
  }

  return {
    rows,
    truncated,
    failedTxs,
    tracedCount: traced.length,
    unsupported: onlyUnsupported(traced, failedTxs),
  };
}

const pluralize = (count: number, singular: string): string =>
  `${formatNumber(count)} ${singular}${count === 1 ? '' : 's'}`;

export function internalTxSummary(aggregate: InternalTxAggregate): string {
  return tracedSummary(aggregate.rows.length, 'internal transfer', aggregate.tracedCount);
}

export function tracedScopeLabel(tracedCount: number, page: number): string {
  const count = formatNumber(tracedCount);
  return page > 1
    ? `Traced ${count} discovered transactions (page ${formatNumber(page)} of the discovered set)`
    : `Traced the first ${count} discovered transactions`;
}

export const TRACE_CONCURRENCY = 4;

export const shortTraceFailureMessage = (message: string): string =>
  message.length > 160 ? `${message.slice(0, 160)}…` : message;

export async function runTracePool<T>(
  hashes: readonly string[],
  concurrency: number,
  traceOne: (hash: string) => Promise<T>,
  onSettled: (settled: number) => void,
): Promise<T[]> {
  return runBoundedPool(hashes, concurrency, traceOne, { onSettled });
}
