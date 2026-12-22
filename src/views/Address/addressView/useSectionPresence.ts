import { useMemo } from 'react';
import { useKnownTokenBalances } from '@/services/knownTokenBalances';
import { knownTokensForChain } from '@/config/knownTokens';
import { ownResult } from '@/util/useQuery';
import { aggregateNftHoldings } from '@/views/Address/nftHoldings';
import type { SharedTokenClass } from '@/views/Address/holdings';
import type { TokenTransfer, useTokenTransfers } from '@/services/tokenTransfers';

export function useSectionPresence({
  currentChainId,
  address,
  holdingsTransfers,
  classifyShared,
  holdingsQuery,
}: {
  currentChainId: number;
  address: string;
  holdingsTransfers: TokenTransfer[];
  classifyShared: (token: string) => SharedTokenClass;
  holdingsQuery: ReturnType<typeof useTokenTransfers>;
}) {
  const knownTokensCurated = knownTokensForChain(currentChainId);
  const knownTokensOwner = address.trim().toLowerCase();
  const knownTokensQuery = useKnownTokenBalances(currentChainId, knownTokensOwner);
  const knownTokensData = ownResult(knownTokensQuery.data, {
    chainId: currentChainId,
    address: knownTokensOwner,
  });
  const knownTokensPresent = knownTokensCurated.length > 0 && knownTokensData !== undefined;

  const holdingsScanning = holdingsQuery.loading && !holdingsQuery.data;
  const nftHoldingsAggregated = useMemo(
    () => aggregateNftHoldings(holdingsTransfers, address, classifyShared),
    [holdingsTransfers, address, classifyShared],
  );
  const nftHoldingsPresent =
    !(holdingsScanning && holdingsTransfers.length === 0) &&
    nftHoldingsAggregated.holdings.length > 0;
  return { knownTokensPresent, holdingsScanning, nftHoldingsPresent };
}
