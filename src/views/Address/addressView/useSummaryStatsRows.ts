import { useMemo } from 'react';
import { ownResult } from '@/util/useQuery';
import { useBalanceHistoryQuery, withBlockTimes } from '@/views/Address/BalanceHistory';

export function useSummaryStatsRows(
  currentChainId: number,
  address: string,
  txSearchWindow: number | undefined,
) {
  const balanceHistoryQuery = useBalanceHistoryQuery([currentChainId, address, txSearchWindow]);
  const balanceHistoryPage = ownResult(balanceHistoryQuery.data, { chainId: currentChainId });
  const summaryStatsRows = useMemo(
    () => (balanceHistoryPage === undefined ? [] : withBlockTimes(balanceHistoryPage)),
    [balanceHistoryPage],
  );
  return { balanceHistoryPage, summaryStatsRows };
}
