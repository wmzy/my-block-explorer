import { useCallback, useEffect, useMemo, useState } from 'react';
import { TRANSFER_LIMIT, useTokenMetas } from '@/views/Address/TokenTransfers';
import {
  aggregateTokenHoldings,
  estimateHoldingsUsd,
  type SharedTokenClass,
  type TokenHolding,
} from '@/views/Address/holdings';
import { computeDiscoveredHolders } from '@/views/Address/tokenOverview';
import type { ActivityTabId } from '@/views/Address/search';
import type { TokenClassification } from '@/services/tokenClassification';
import { useTokenUsdPrices } from '@/services/prices';
import { useTokenTransfers } from '@/services/tokenTransfers';

export function useAddressTokenHoldings({
  currentChainId,
  address,
  activityTab,
  ttWindowParam,
  tokenClassification,
}: {
  currentChainId: number;
  address: string;
  activityTab: ActivityTabId;
  ttWindowParam: number | undefined;
  tokenClassification: TokenClassification | null;
}) {
  const [transfersScanned, setTransfersScanned] = useState(activityTab === 'transfers');
  useEffect(() => {
    if (activityTab === 'transfers') setTransfersScanned(true);
  }, [activityTab]);

  const holdingsQuery = useTokenTransfers(
    transfersScanned ? currentChainId : 0,
    address,
    '0',
    TRANSFER_LIMIT,
    ttWindowParam,
  );
  const holdingsTransfers = useMemo(
    () => holdingsQuery.data?.transfers ?? [],
    [holdingsQuery.data],
  );

  const tokenHoldersQuery = useTokenTransfers(
    transfersScanned && tokenClassification !== null ? currentChainId : 0,
    address,
    '0',
    TRANSFER_LIMIT,
    ttWindowParam,
    'token',
  );
  const tokenHoldersData =
    tokenHoldersQuery.data?.mode === 'participant' ? undefined : tokenHoldersQuery.data;
  const tokenHoldersTransfers = useMemo(
    () => tokenHoldersData?.transfers ?? [],
    [tokenHoldersData],
  );
  const metaTokens = useMemo(
    () => [
      ...new Set(
        holdingsTransfers
          .filter(transfer => transfer.standard === 'erc20-or-erc721')
          .map(transfer => transfer.token.toLowerCase()),
      ),
    ],
    [holdingsTransfers],
  );
  const tokenMetas = useTokenMetas(currentChainId, metaTokens);

  const classifyShared = useCallback(
    (token: string): SharedTokenClass => {
      const meta = tokenMetas[token.toLowerCase()];
      if (meta?.decimals !== undefined) return 'erc20';
      if (meta?.symbol !== undefined) return 'erc721';
      return 'unknown';
    },
    [tokenMetas],
  );
  const holdings = useMemo(
    () => aggregateTokenHoldings(holdingsTransfers, classifyShared, address),
    [holdingsTransfers, classifyShared, address],
  );

  const erc20Holdings = useMemo(
    () =>
      holdings.filter(
        (holding): holding is Extract<TokenHolding, { kind: 'erc20' }> => holding.kind === 'erc20',
      ),
    [holdings],
  );
  const erc20HoldingPrices = useTokenUsdPrices(
    currentChainId,
    erc20Holdings.map(holding => holding.token),
  );
  const holdingsUsdEstimate = useMemo(
    () =>
      erc20HoldingPrices === undefined
        ? null
        : estimateHoldingsUsd(
            erc20Holdings.map(holding => ({
              amount: holding.net,
              decimals: tokenMetas[holding.token.toLowerCase()]?.decimals,
              price: erc20HoldingPrices.get(holding.token.toLowerCase()),
            })),
          ),
    [erc20HoldingPrices, erc20Holdings, tokenMetas],
  );

  const tokenIsErc20 = tokenClassification?.isErc20 === true;
  const tokenHolders = useMemo(
    () => (tokenIsErc20 ? computeDiscoveredHolders(tokenHoldersTransfers, address, true) : null),
    [tokenIsErc20, tokenHoldersTransfers, address],
  );
  return {
    transfersScanned,
    holdingsQuery,
    holdingsTransfers,
    tokenHoldersQuery,
    tokenHoldersData,
    tokenMetas,
    classifyShared,
    holdings,
    holdingsUsdEstimate,
    tokenIsErc20,
    tokenHolders,
  };
}
