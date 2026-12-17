import { useMemo } from 'react';
import { useKnownTokenBalances } from '@/services/knownTokenBalances';
import { knownTokensForChain } from '@/config/knownTokens';
import { ownResult } from '@/util/useQuery';
import { aggregateNftHoldings } from '@/views/Address/nftHoldings';
import type { SharedTokenClass } from '@/views/Address/holdings';
import type { TokenTransfer, useTokenTransfers } from '@/services/tokenTransfers';

// Presence mirrors of the optional Overview sections (Known Tokens, NFT
// Holdings) — what the section-anchor derivation and the anchor wrappers
// render on — plus the exact scanning flag NftHoldings receives.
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
  // --- Section-anchor presence mirrors (./sectionAnchors derivation) ---
  //
  // Known Tokens presence mirrors the component's own gate EXACTLY (same
  // shared-cache hook + cross-args guard — the labelCoverageQuery pattern:
  // ONE cache entry, zero extra requests): a curated list for the chain
  // AND a settled same-key payload. In-flight/error checks render nothing
  // in the component, so they anchor nothing here either.
  const knownTokensCurated = knownTokensForChain(currentChainId);
  const knownTokensOwner = address.trim().toLowerCase();
  const knownTokensQuery = useKnownTokenBalances(currentChainId, knownTokensOwner);
  const knownTokensData = ownResult(knownTokensQuery.data, {
    chainId: currentChainId,
    address: knownTokensOwner,
  });
  const knownTokensPresent = knownTokensCurated.length > 0 && knownTokensData !== undefined;

  // NFT-holdings presence mirrors NftHoldings' own gate over the SAME
  // inputs (same transfers rows, same shared metadata cache → the same
  // aggregation): nothing renders while the scan is still empty-handed
  // or when the window holds no NFT rows. `holdingsScanning` is the
  // exact expression the component's loading prop receives below.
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
