import {
  MAX_INTERNAL_TRACE_DEPTH,
  flattenTraceTree,
  MAX_ROWS_PER_TX,
  onlyUnsupported,
  partitionTraceOutcomes,
  selectTraceScope,
  type FailedTraceTx,
  type TraceTxOutcome,
} from '@/util/internalTxScan';
import { formatNumber } from '@/util/format';
import type { CallTraceNode } from '@/util/traceFormat';
import { t, tPlural } from '@/i18n';

export const MAX_BLOCK_TRACED_TXS = 50;

export const MAX_BLOCK_TOTAL_ROWS = 1000;

export type BlockInternalTxRow = {
  txHash: string;
  from: string | null;
  to: string | null;
  value: bigint | null;
  depth: number;
  type: string;
  selector: string | null;
  error: string | null;
  revertReason: string | null;
};

type BlockInternalTxFlattenOptions = {
  maxDepth?: number;
  maxRowsPerTx?: number;
};

type BlockInternalTxFlattenResult = {
  rows: BlockInternalTxRow[];
  truncated: boolean;
};

export function flattenBlockInternalFrames(
  txHash: string,
  root: CallTraceNode,
  options: BlockInternalTxFlattenOptions = {},
): BlockInternalTxFlattenResult {
  return flattenTraceTree<BlockInternalTxRow>(root, {
    maxDepth: options.maxDepth ?? MAX_INTERNAL_TRACE_DEPTH,
    maxRows: options.maxRowsPerTx ?? MAX_ROWS_PER_TX,
    toRow: node => ({
      txHash,
      from: node.from,
      to: node.to,
      value: node.value,
      depth: node.depth,
      type: node.type,
      selector: node.selector,
      error: node.error,
      revertReason: node.revertReason,
    }),
  });
}

export function rowCarriesValue(value: bigint | null): value is bigint {
  return value !== null && value > 0n;
}

export type BlockTraceTxOutcome = TraceTxOutcome<BlockInternalTxRow>;

export type BlockInternalTxGroup = {
  hash: string;
  rows: BlockInternalTxRow[];
  truncated: boolean;
};

export type BlockInternalTxnsAggregate = {
  groups: BlockInternalTxGroup[];
  truncated: boolean;
  failedTxs: FailedTraceTx[];
  tracedCount: number;
  unsupported: boolean;
  totalRows: number;
};

export function groupBlockInternalTxns(
  outcomes: readonly BlockTraceTxOutcome[],
  options: { maxTotalRows?: number } = {},
): BlockInternalTxnsAggregate {
  const maxTotalRows = options.maxTotalRows ?? MAX_BLOCK_TOTAL_ROWS;
  const { traced, failedTxs } = partitionTraceOutcomes(outcomes);
  const groups: BlockInternalTxGroup[] = [];
  let truncated = false;
  let totalRows = 0;
  let capHit = false;

  for (const outcome of traced) {
    if (outcome.truncated) truncated = true;
    if (outcome.rows.length === 0) continue;
    if (capHit || totalRows + outcome.rows.length > maxTotalRows) {
      capHit = true;
      truncated = true;
      continue;
    }
    groups.push({ hash: outcome.hash, rows: outcome.rows, truncated: outcome.truncated });
    totalRows += outcome.rows.length;
  }

  return {
    groups,
    truncated,
    failedTxs,
    tracedCount: traced.length,
    unsupported: onlyUnsupported(traced, failedTxs),
    totalRows,
  };
}

export function blockInternalTxnsSummary(aggregate: BlockInternalTxnsAggregate): string {
  const { totalRows, tracedCount } = aggregate;
  return t('blocks.internalTxns.summary', {
    calls: formatNumber(totalRows),
    callUnit: tPlural('blocks.internalTxns.unit.call', totalRows),
    txs: formatNumber(tracedCount),
    txUnit: tPlural('blocks.internalTxns.unit.tracedTx', tracedCount),
  });
}

export function blockTraceTruncationLabel(tracedCount: number, totalCount: number): string | null {
  if (tracedCount >= totalCount) return null;
  return t('blocks.internalTxns.capLabel', {
    traced: formatNumber(tracedCount),
    total: formatNumber(totalCount),
  });
}

export function selectBlockTraceScope<T extends { hash: string }>(
  txs: readonly T[],
): { txs: T[]; truncated: boolean } {
  return selectTraceScope(txs, MAX_BLOCK_TRACED_TXS);
}

export function extractBlockTxHashes(block: unknown): string[] | null {
  if (typeof block !== 'object' || block === null) return null;
  const txs = (block as Record<string, unknown>).transactions;
  if (!Array.isArray(txs)) return null;
  const hashes: string[] = [];
  for (const tx of txs) {
    if (typeof tx === 'string') {
      hashes.push(tx);
      continue;
    }
    if (typeof tx === 'object' && tx !== null) {
      const hash = (tx as Record<string, unknown>).hash;
      if (typeof hash === 'string' && hash !== '') {
        hashes.push(hash);
        continue;
      }
    }
    return null;
  }
  return hashes;
}
