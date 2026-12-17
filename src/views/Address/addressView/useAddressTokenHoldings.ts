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

// Token-transfer scans of the address page and everything derived from
// them: the participant holdings (+ the shared-signature classifier), the
// USD estimate over the ERC-20 rows, and the token-mode holders of a token
// contract.
export function useAddressTokenHoldings({
  currentChainId,
  address,
  activityTab,
  ttWindowParam,
  tokenClassification,
}: {
  currentChainId: number;
  address: string;
  /** Active recent-activity tab — visiting the transfers tab arms the scans (sticky). */
  activityTab: ActivityTabId;
  ttWindowParam: number | undefined;
  tokenClassification: TokenClassification | null;
}) {
  // Token-holdings Overview section (discovered): the scan is the
  // transfers tab's own query — the Overview piggybacks on it with the
  // SAME cache key (first page), so a scan already triggered by the tab
  // never re-runs here (in-flight sharing through the query cache).
  // Sticky arming: once the user visits the transfers tab (or presses
  // Scan in the section) the query stays armed forever; before that the
  // section shows the not-scanned hint and holds NO scan at all —
  // chainId 0 is the services' disabled-key shape (resolves undefined,
  // zero network), the same gate txTabActive uses.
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
  // Memoized: a fresh [] fallback per render would invalidate every memo
  // that depends on it (exhaustive-deps "logical expression" warning).
  const holdingsTransfers = useMemo(
    () => holdingsQuery.data?.transfers ?? [],
    [holdingsQuery.data],
  );

  // Token-side holders feed: a token contract gets its own scan in TOKEN
  // mode (every row's token === the viewed contract — exactly what
  // computeDiscoveredHolders aggregates). Keyed identically to the
  // transfers tab's page-1 token-mode query, so the tab's scan populates
  // the holders for free through the query cache. The PARTICIPANT rows
  // above keep feeding aggregateTokenHoldings: token-mode rows carry
  // direction 'none' (mints/burns) which the holdings nets would
  // misclassify. Same lazy gate (transfersScanned) plus the settled token
  // verdict — chainId 0 until both hold (the services' disabled-key
  // shape, zero network).
  const tokenHoldersQuery = useTokenTransfers(
    transfersScanned && tokenClassification !== null ? currentChainId : 0,
    address,
    '0',
    TRANSFER_LIMIT,
    ttWindowParam,
    'token',
  );
  // Mode guard: the result store keeps the previous settle across args
  // switches, and a participant settle must never feed the holders
  // aggregation (pre-mode legacy payloads without a mode field are
  // trusted as-is).
  const tokenHoldersData =
    tokenHoldersQuery.data?.mode === 'participant' ? undefined : tokenHoldersQuery.data;
  const tokenHoldersTransfers = useMemo(
    () => tokenHoldersData?.transfers ?? [],
    [tokenHoldersData],
  );
  // Metadata is only meaningful for the shared ERC-20/721 signature —
  // ERC-1155 rows carry their ids/amounts on the log themselves.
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

  // Shared-signature classification for the aggregator: decimals resolved
  // → ERC-20; symbol only (decimals() reverted) → ERC-721; both
  // unreadable (or still loading) → unknown (raw-magnitude fallback).
  const classifyShared = useCallback(
    (token: string): SharedTokenClass => {
      const meta = tokenMetas[token.toLowerCase()];
      if (meta?.decimals !== undefined) return 'erc20';
      if (meta?.symbol !== undefined) return 'erc721';
      return 'unknown';
    },
    [tokenMetas],
  );
  // The holder address rides in: the nets are derived from each row's
  // from/to against it, so a self-transfer (which the backend serves as a
  // single 'out' row) nets to zero instead of being charged as an outflow.
  const holdings = useMemo(
    () => aggregateTokenHoldings(holdingsTransfers, classifyShared, address),
    [holdingsTransfers, classifyShared, address],
  );

  // USD estimate over the discovered ERC-20 holdings rows: prices come
  // from the browser-side DefiLlama layer in ONE batched request (≤30
  // uncached ids per GET; unknown chains/tokens never fetch). The hook
  // digests the token list itself, so the fresh map literal is safe.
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
  // Discovered holders of the viewed token itself: net per-participant
  // balances from the token-mode scan rows (each row IS this token),
  // ERC-20 semantics only, ids excluded.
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
