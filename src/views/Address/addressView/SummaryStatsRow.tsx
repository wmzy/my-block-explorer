import { useEffect, useMemo, useState } from 'react';
import {
  computeAddressSummaryStats,
  formatNativeTotal,
  formatSeenBoundary,
  type SummaryTxRow,
} from '@/views/Address/summaryStats';
import { createRpcClient } from '@/util/realTimeData';
import { formatDateTime, formatNumber } from '@/util/format';
import {
  summaryStatsCaveat,
  summaryStatsCell,
  summaryStatsGrid,
  summaryStatsLabel,
  summaryStatsStyle,
  summaryStatsValue,
} from '@/views/Address/addressView/styles/overviewCard';
import { blockTimestampCache } from '@/views/Address/addressView/blockTimestampCache';

// The row-carrying boundary wins as-is; a boundary whose row carried no
// timestamp reads the RPC lookup cache (number → date, null/absent → the
// "Block N" fallback below).
const withCachedTimestamp = (
  chainId: number,
  seen: { blockNumber: number; timestamp?: number },
): { blockNumber: number; timestamp?: number } => {
  if (seen.timestamp !== undefined) return seen;
  const cached = blockTimestampCache.get(`${chainId}:${seen.blockNumber}`);
  return cached === undefined || cached === null
    ? seen
    : { blockNumber: seen.blockNumber, timestamp: cached };
};

// Exported for its focused test file (the same pattern as
// InvalidAddressError): pure props + one lazy RPC effect, no router.
export function SummaryStatsRow({
  chainId,
  address,
  rows,
  symbol,
  decimals,
  discoveredTotal,
}: {
  chainId: number;
  address: string;
  // Structural minimum: satisfied by both the tx tab's TxRecord and the
  // balance-history page's BalanceTxInput (the current data source).
  rows: readonly SummaryTxRow[];
  symbol: string;
  decimals: number;
  /** Full discovered count for the window — rows may be a capped slice; the caveat says which. */
  discoveredTotal?: number;
}) {
  const stats = useMemo(() => computeAddressSummaryStats(rows, address), [rows, address]);

  // Boundaries still needing a timestamp: the row carried none and no
  // cached lookup (success or failure) answered yet.
  const pendingBlocks = [stats.firstSeen, stats.lastSeen].reduce<number[]>((acc, boundary) => {
    if (
      boundary !== null &&
      boundary.timestamp === undefined &&
      !blockTimestampCache.has(`${chainId}:${boundary.blockNumber}`) &&
      !acc.includes(boundary.blockNumber)
    ) {
      acc.push(boundary.blockNumber);
    }
    return acc;
  }, []);
  const pendingKey = `${chainId}:${pendingBlocks.join(',')}`;
  // Lookup outcomes only re-render the strip (the cache itself is the
  // display's source of truth above).
  const [, bumpLookupTick] = useState(0);
  useEffect(() => {
    if (pendingBlocks.length === 0) return;
    let cancelled = false;
    void (async () => {
      const client = await createRpcClient(chainId).catch(() => null);
      for (const blockNumber of pendingBlocks) {
        const block =
          client === null
            ? null
            : await client.getBlock({ blockNumber: BigInt(blockNumber) }).catch(() => null);
        if (cancelled) return;
        blockTimestampCache.set(
          `${chainId}:${blockNumber}`,
          block === null ? null : Number(block.timestamp) * 1000,
        );
        bumpLookupTick(tick => tick + 1);
      }
    })();
    return () => {
      cancelled = true;
    };
    // pendingKey pins the exact (chain, blocks) request set.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingKey]);

  // Clean absence: no discovered rows → no strip, never zeros-as-facts.
  if (stats.txCount === 0 || stats.firstSeen === null || stats.lastSeen === null) {
    return null;
  }

  const cells = [
    {
      label: 'First Seen',
      value: formatSeenBoundary(withCachedTimestamp(chainId, stats.firstSeen), formatDateTime),
    },
    {
      label: 'Last Seen',
      value: formatSeenBoundary(withCachedTimestamp(chainId, stats.lastSeen), formatDateTime),
    },
    { label: 'Total In', value: formatNativeTotal(stats.totalIn, decimals, symbol) },
    { label: 'Total Out', value: formatNativeTotal(stats.totalOut, decimals, symbol) },
  ];

  return (
    <div className={summaryStatsStyle} data-testid="summary-stats-row">
      <div className={summaryStatsGrid}>
        {cells.map(cell => (
          <div key={cell.label} className={summaryStatsCell}>
            <span className={summaryStatsLabel}>{cell.label}</span>
            <span className={summaryStatsValue}>{cell.value}</span>
          </div>
        ))}
      </div>
      <p className={summaryStatsCaveat}>
        ◍ Over{' '}
        {discoveredTotal !== undefined && discoveredTotal > stats.txCount
          ? `the newest ${formatNumber(stats.txCount)} of ${formatNumber(discoveredTotal)} discovered transactions`
          : `the ${formatNumber(stats.txCount)} discovered transactions`}{' '}
        of the selected window — not lifetime totals.
      </p>
    </div>
  );
}
