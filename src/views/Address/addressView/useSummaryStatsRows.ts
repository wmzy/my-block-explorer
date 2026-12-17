import { useMemo } from 'react';
import { ownResult } from '@/util/useQuery';
import { useBalanceHistoryQuery, withBlockTimes } from '@/views/Address/BalanceHistory';

// The Overview's summary-stats data: the shared balance-history page
// (behind the cross-chain guard) and the row slice SummaryStatsRow renders.
export function useSummaryStatsRows(
  currentChainId: number,
  address: string,
  txSearchWindow: number | undefined,
) {
  // Shared balance-history page: SAME cache entry the BalanceHistory
  // chart consumes (identical args — zero extra requests), the widest
  // single-page slice of the discovered set (limit 50) with
  // backend-aligned timestamps. Feeds the Overview's SummaryStatsRow so
  // the stats strip and the chart can never disagree.
  const balanceHistoryQuery = useBalanceHistoryQuery([currentChainId, address, txSearchWindow]);
  // Cross-chain guard (the chart's own pattern): the query layer keeps
  // the last settle across an args switch — only same-chain data serves.
  const balanceHistoryPage = ownResult(balanceHistoryQuery.data, { chainId: currentChainId });
  const summaryStatsRows = useMemo(
    () => (balanceHistoryPage === undefined ? [] : withBlockTimes(balanceHistoryPage)),
    [balanceHistoryPage],
  );
  return { balanceHistoryPage, summaryStatsRows };
}
