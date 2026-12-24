import { useEffect, useMemo, useState } from 'react';
import {
  computeAddressSummaryStats,
  formatNativeTotal,
  formatSeenBoundary,
  type SummaryTxRow,
} from '@/views/Address/summaryStats';
import { t, useLocale } from '@/i18n';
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
  rows: readonly SummaryTxRow[];
  symbol: string;
  decimals: number;
  discoveredTotal?: number;
}) {
  useLocale();
  const stats = useMemo(() => computeAddressSummaryStats(rows, address), [rows, address]);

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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingKey]);

  if (stats.txCount === 0 || stats.firstSeen === null || stats.lastSeen === null) {
    return null;
  }

  const cells = [
    {
      label: t('address.summaryStats.firstSeen'),
      value: formatSeenBoundary(withCachedTimestamp(chainId, stats.firstSeen), formatDateTime),
    },
    {
      label: t('address.summaryStats.lastSeen'),
      value: formatSeenBoundary(withCachedTimestamp(chainId, stats.lastSeen), formatDateTime),
    },
    {
      label: t('address.summaryStats.totalIn'),
      value: formatNativeTotal(stats.totalIn, decimals, symbol),
    },
    {
      label: t('address.summaryStats.totalOut'),
      value: formatNativeTotal(stats.totalOut, decimals, symbol),
    },
  ];
  const scope =
    discoveredTotal !== undefined && discoveredTotal > stats.txCount
      ? t('address.summaryStats.scope.newest', {
          shown: formatNumber(stats.txCount),
          total: formatNumber(discoveredTotal),
        })
      : t('address.summaryStats.scope.discovered', { count: formatNumber(stats.txCount) });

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
      <p className={summaryStatsCaveat}>{t('address.summaryStats.caveat', { scope })}</p>
    </div>
  );
}
