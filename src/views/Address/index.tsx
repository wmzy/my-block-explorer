import { useEffect, useState } from 'react';
import { cx } from '@linaria/core';
import { TypedLink, useMatched, useSearch, useSetSearch } from '@native-router/react';
import { Alert } from 'haze-ui';
import { getChainInfo, getChainName, getChainSymbol } from '@/config/chains';
import { parseChainIdParam } from '@/util/chainParam';
// Hard ceiling of the address-tx search window (blocks) — the scanLadder
// MAX_WINDOW_BLOCKS canonical the backend clamp uses, imported so the
// "Search deeper" cap can never drift from it.
import { MAX_WINDOW_BLOCKS } from '@/util/scanLadder';
import TopNavigation from '@/components/TopNavigation';
import TokenTransfers from '@/views/Address/TokenTransfers';
import { classifyTokenOverview } from '@/services/tokenClassification';
import { TokenFactsRows, TokenStandardBadge } from '@/components/ui/TokenOverviewFacts';
import { classifyAddressType, delegationTarget } from '@/views/Address/addressType';
import { checkAddressValidity } from '@/util/addressValidity';
import {
  addressSearchSchema,
  clampPage,
  effectiveActivityTab,
  effectiveTxFilters,
  hasActiveTxFilters,
  type ActivityTabId,
} from '@/views/Address/search';
import { TxFilterBar, distinctRowSelectors } from '@/views/Address/TxFilterBar';
import { deriveAddressCoverage } from '@/views/Address/coverage';
import { DeepScan } from '@/views/Address/DeepScan';
import { scanJobFromTxPayload } from '@/services/addressScan';
import { isBackendUnreachable } from '@/util/http';
import { getApiBase } from '@/util/apiBase';
import { ownResult } from '@/util/useQuery';
import { useAddressLabel } from '@/services/labels';
import {
  useAddressInfo,
  useAddressTransactions,
  type AddressInfoResponse,
} from '@/services/addresses';
import { UsdValue } from '@/components/ui/UsdValue';
import { useContractCode, useRealTimeAddressData } from '@/services/addressRealTime';
import { useTokenOverview } from '@/services/tokenMetadata';
import { BalanceHistory } from '@/views/Address/BalanceHistory';
import KnownTokens from '@/views/Address/KnownTokens';
import NftHoldings from '@/views/Address/NftHoldings';
import InternalTxns from '@/views/Address/InternalTxns';
import { CrossChainStrip } from '@/views/Address/CrossChainStrip';
import { ApprovalSection } from '@/views/Address/approvals';
import {
  ACTIVITY_ANCHOR_ID,
  APPROVALS_ANCHOR_ID,
  KNOWN_TOKENS_ANCHOR_ID,
  NFT_HOLDINGS_ANCHOR_ID,
  OVERVIEW_ANCHOR_ID,
  TOKEN_HOLDINGS_ANCHOR_ID,
  deriveAddressSectionAnchors,
} from '@/views/Address/sectionAnchors';
import { useEnsName } from '@/services/ens';
import {
  cellText,
  formatDecimalString,
  formatHash,
  formatNativeDisplay,
  formatNumber,
  formatRawUnits,
  formatRelativeTime,
} from '@/util/format';
import { codeVerdict } from '@/util/address';
import { getExternalToolLinks } from '@/config/externalTools';
import { chainRedirect } from '@/views/chainNav';
import { UnsupportedChainState } from '@/views/Home/UnsupportedChainState';
import { PageContainer, PageHeader } from '@/components/ui/PageLayout';
import { TxStatusBadge } from '@/components/ui/TxStatusBadge';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/Card';
import { InfoGrid, InfoItem } from '@/components/ui/InfoGrid';
import { DataTable, Pagination, linkStyle } from '@/components/ui/DataTable';
import { LoadingState } from '@/components/ui/LoadingState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Badge } from '@/components/ui/Badge';
import { CoverageBadge } from '@/components/ui/CoverageBadge';
import { Button } from '@/components/ui/Button';
import { CopyableHash } from '@/components/ui/CopyableHash';
import { ExternalLinks } from '@/components/ui/ExternalLinks';
import { AddressQr } from '@/components/ui/AddressQr';
import { InvalidAddressError } from '@/views/Address/addressView/InvalidAddressError';
import { HoldingsList } from '@/views/Address/addressView/HoldingsList';
import { AddressLabelRow } from '@/views/Address/addressView/AddressLabelRow';
import { SummaryStatsRow } from '@/views/Address/addressView/SummaryStatsRow';
import { SectionAnchorNav } from '@/views/Address/addressView/SectionAnchorNav';
import { useSummaryStatsRows } from '@/views/Address/addressView/useSummaryStatsRows';
import { useAddressTokenHoldings } from '@/views/Address/addressView/useAddressTokenHoldings';
import { useSectionPresence } from '@/views/Address/addressView/useSectionPresence';
import {
  addressHeaderStyle,
  addressTitleRow,
  coverageBadgeRow,
  ensHeaderRow,
  headerRow,
  tokenBadgeStyle,
} from '@/views/Address/addressView/styles/header';
import { anchorGridRow, anchorTarget } from '@/views/Address/addressView/styles/anchors';
import { nonceHint } from '@/views/Address/addressView/styles/overviewCard';
import {
  holdingsCaveat,
  holdingsEstimateStyle,
  holdingsHint,
  holdingsMuted,
  holderRow,
} from '@/views/Address/addressView/styles/holdings';
import { segmentedTabs, tabButton } from '@/views/Address/addressView/styles/tabs';
import {
  bannerLinks,
  emptyPageCell,
  exportCsvLink,
  exportCsvLinkDisabled,
  tokenNotice,
  transactionsCard,
  valueCell,
} from '@/views/Address/addressView/styles/tables';
import { offlineNotice, tokenOverviewCard } from '@/views/Address/addressView/styles/pageShell';

// Named exports of the address module: the Token view reuses the invalid
// address guidance card; SummaryStatsRow and its cache reset serve the
// focused tests.
export { InvalidAddressError };
export { SummaryStatsRow };
export { resetBlockTimestampCacheForTests } from '@/views/Address/addressView/blockTimestampCache';

// Serialized transaction row as the API returns it (formatTransactionForApi):
// numeric fields arrive as strings over JSON.
type TxRecord = {
  hash: string;
  blockNumber: string;
  fromAddress: string;
  toAddress: string;
  value: string;
  status: number | null;
  timestamp?: string;
  // Additive backend row field: the calldata's 4-byte function selector
  // ('0x' + 8 lowercase hex) or null for plain transfers / creations.
  // Absent on legacy cached payloads — undefined reads "not carried",
  // and the method filter (and the chips) skip such rows rather than
  // guessing (the logStandard precedent).
  selector?: string | null;
};

// The address-info endpoint is typed by its service (AddressInfoResponse):
// a wrapper whose `address` member carries the persistent fields
// (isContract, contractName, verificationStatus, creation/proxy info).
// Balance and transaction count never ride on this channel — they come
// from the realtime hook below.

type AddressTxPage = {
  transactions: TxRecord[];
  /** Discovered (deduped) count — never the nonce (new API contract). */
  total: number;
  coverage?: 'complete' | 'partial' | 'none';
  reason?: 'no-transactions' | 'no-outgoing-transactions' | 'zero-balance' | 'search-failed';
  searchWindowBlocks?: number;
};

// The address-page two-tier validity verdict lives in @/util/addressValidity
// (shape error vs checksum error — the frontend twin of the server's
// getValidatedAddress). The ADDRESS STRING is the ground truth: the page
// branches on it directly, never on a server error message, so an invalid
// address shows one guidance card no matter which queries reject first.

// The page's URL-driven state (?page= / ?window= / ?ttPage=) lives in the
// shared schema module (./search) so the transfers tab writes through the
// SAME schema — a narrower one would strip the other keys on every write.

// Recent-activity card tabs. The transfers tab renders its own component
// (and owns its query there), so the unmounted tab fetches nothing; the
// internal tab likewise owns its traces and reuses the tx tab's rows.
const activityTabs: ReadonlyArray<{ id: ActivityTabId; label: string }> = [
  { id: 'transactions', label: 'Transactions' },
  { id: 'transfers', label: 'Token Transfers' },
  { id: 'internal', label: 'Internal Txns' },
];

// TxStatusBadge (components/ui) is the single implementation of the status
// wording: 1 → Success, 0 → Failed, and a missing receipt verdict resolves
// to Unknown/Pending by block position, so the address table, the chain-wide
// transaction list and the tx detail page cannot disagree.

export default function Address() {
  const { params, router } = useMatched();

  const currentChainId = parseChainIdParam(params.chainId) ?? 0;
  const chainInfo = getChainInfo(currentChainId);
  const address = params.address ?? '';
  // Page-level two-tier verdict (@/util/addressValidity): an invalid address
  // renders the guidance card instead of the data cards below — the
  // queries may even succeed against a forgiving RPC, but their results
  // are meaningless for an address the explorer cannot accept.
  const addressValidity = checkAddressValidity(address);

  // All hooks run before the guard returns below (rules of hooks); invalid
  // args are gated inside the service fetches (zero network).
  const infoQuery = useAddressInfo(currentChainId, address);
  const realTimeQuery = useRealTimeAddressData(currentChainId, address);
  // Cross-chain guard (ownResult): the result store keeps the last settle
  // across a chain switch, so right after switching, `data` still holds the
  // PREVIOUS chain's numbers — they must never render under the new chain's
  // symbol or decimals while the new read runs.
  const realTimeData = ownResult(realTimeQuery.data, { chainId: currentChainId });
  // Contract-code fallback: when the persistent channel fails, the code
  // read still decides Contract vs EOA (the old hook's fallback path).
  // Costs one extra eth_getCode per address view; cached 24h.
  const codeQuery = useContractCode(currentChainId, address);

  // Reverse ENS resolution is mainnet-pinned (see services/ens.ts); the
  // resolved name, when any, becomes the header's primary label.
  const ensQuery = useEnsName(address, currentChainId);
  const ensName = ensQuery.data;

  // Page-level read of the label channel for the coverage badge: same args
  // as the Label row below, so the query store shares ONE cache entry (no
  // second fetch) — this only mirrors its state at page scope.
  const labelCoverageQuery = useAddressLabel(currentChainId, address);

  // Tx-list pagination and the deepened search window are URL-driven
  // (?page= / ?window=): shareable deep links and working back/forward.
  // useSetSearch validates/writes through the same schema (values as
  // strings on the wire). Writes merge into the current search so a page
  // change never drops the window and vice versa.
  const setSearch = useSetSearch(addressSearchSchema);
  const {
    page: txPageParam,
    window: txWindowParam,
    tab: tabParam,
    ttPage: ttPageParam,
    ttWindow: ttWindowParam,
    tfFrom: tfFromParam,
    tfTo: tfToParam,
    tfMin: tfMinParam,
    tfMax: tfMaxParam,
    tfMethod: tfMethodParam,
  } = useSearch(addressSearchSchema);
  const txPage = clampPage(txPageParam);
  const setTxPage = (next: number) => {
    void setSearch(prev => ({
      ...prev,
      page: String(clampPage(next)),
    }));
  };

  // Advanced tx filters (?tfFrom= / ?tfTo= / ?tfMin= / ?tfMax= /
  // ?tfMethod=): the URL carries the RAW strings (shareable,
  // back/forward); effectiveTxFilters degrades malformed ones to absent
  // so a hand-crafted link never fires a doomed request. Raw presence
  // (not validity) decides whether the filter bar renders open — the
  // bar shows what the link carried and its field errors explain why it
  // is not being sent.
  const txUrlFilterValues = {
    from: tfFromParam ?? '',
    to: tfToParam ?? '',
    min: tfMinParam ?? '',
    max: tfMaxParam ?? '',
    method: tfMethodParam ?? '',
  };
  const txUrlFilterParamCount = [
    tfFromParam,
    tfToParam,
    tfMinParam,
    tfMaxParam,
    tfMethodParam,
  ].filter(param => param !== undefined).length;
  const txFilters = effectiveTxFilters({
    tfFrom: tfFromParam,
    tfTo: tfToParam,
    tfMin: tfMinParam,
    tfMax: tfMaxParam,
    tfMethod: tfMethodParam,
  });
  const hasTxFilters = hasActiveTxFilters(txFilters);

  // The bar starts open iff the deep link carries tf params, and re-opens
  // whenever they appear in the URL (back/forward into a filtered view).
  // Closing is the user's call and survives until the URL changes again —
  // never auto-closed, so mid-edit state is not yanked away.
  const [txFilterBarOpen, setTxFilterBarOpen] = useState(txUrlFilterParamCount > 0);
  useEffect(() => {
    if (txUrlFilterParamCount > 0) setTxFilterBarOpen(true);
  }, [txUrlFilterParamCount]);

  // Apply writes all five params in one history entry and RESETS the page
  // (the filtered set can only shrink, so deeper pages may no longer
  // exist); empty fields delete their key (absence IS the unfiltered
  // state — the ?ttStandard= discipline). Clear drops every tf param but
  // keeps the page: the unfiltered set is a superset, so the page stays
  // valid (beyond-data convergence covers any staleness).
  const applyTxFilters = (next: {
    from: string;
    to: string;
    min: string;
    max: string;
    method: string;
  }) => {
    void setSearch(prev => {
      const merged: Record<string, string | string[]> = { ...prev, page: '1' };
      if (next.from === '') delete merged.tfFrom;
      else merged.tfFrom = next.from;
      if (next.to === '') delete merged.tfTo;
      else merged.tfTo = next.to;
      if (next.min === '') delete merged.tfMin;
      else merged.tfMin = next.min;
      if (next.max === '') delete merged.tfMax;
      else merged.tfMax = next.max;
      if (next.method === '') delete merged.tfMethod;
      else merged.tfMethod = next.method;
      return merged;
    });
  };
  const clearTxFilters = () => {
    void setSearch(prev => {
      const merged: Record<string, string | string[]> = { ...prev };
      delete merged.tfFrom;
      delete merged.tfTo;
      delete merged.tfMin;
      delete merged.tfMax;
      delete merged.tfMethod;
      return merged;
    });
  };

  // Recent-activity tab (segmented control in the card header) rides the
  // URL as ?tab= — a tab choice survives refresh/share and back/forward.
  // A deep-linked transfers page (?ttPage=2+) without ?tab= selects the
  // transfers tab (see effectiveActivityTab); explicit ?tab= always wins.
  const activityTab = effectiveActivityTab(tabParam, ttPageParam);
  const [transfersRefreshSignal, setTransfersRefreshSignal] = useState(0);
  const [transfersRefreshing, setTransfersRefreshing] = useState(false);
  // Same spinner-signal pattern for the internal tab's re-trace.
  const [internalRefreshSignal, setInternalRefreshSignal] = useState(0);
  const [internalRefreshing, setInternalRefreshing] = useState(false);
  const selectActivityTab = (tab: ActivityTabId) => {
    void setSearch(prev => ({ ...prev, tab }));
    // A pending transfers/internal refresh can no longer report back once
    // the tab unmounts — drop its spinner instead of spinning forever.
    setTransfersRefreshing(false);
    setInternalRefreshing(false);
  };

  // Widened search window (blocks) from ?window= — undefined is the
  // backend default. "Search deeper" escalates it by writing the URL (a
  // fresh history entry, like ?page=); it rides in the query args so a
  // wider window is a fresh cache key/fetch.
  const txSearchWindow = txWindowParam;
  const txLimit = 10;
  // Tx-scan gating, symmetric with the transfers tab's lazy fetch: the
  // heuristic history scan is expensive (tens of seconds on deep windows)
  // and only the transactions/internal tabs render it, so a transfers-only
  // deep link (?tab=transfers / ?ttPage=2+) must not pay for it. The
  // internal tab reuses the SAME key (limit/offset/window) so switching
  // between it and the transactions tab never refetches — the internal
  // traces ride the rows already in the cache. Args-level gate — chainId
  // <= 0 is the services' own disabled-key shape (resolves undefined
  // without touching the network); switching back to a consuming tab
  // restores the real key and the fetch runs then.
  const txScanActive = activityTab !== 'transfers';
  const txQuery = useAddressTransactions(
    txScanActive ? currentChainId : 0,
    address,
    txLimit,
    (txPage - 1) * txLimit,
    txSearchWindow,
    // Filters ride in the query args (fresh cache key per filter set) —
    // the backend narrows the SAME cached discovered set, never a scan.
    txFilters,
  );

  // Settled tx payload + the deepest page the discovered total can fill.
  // Computed before the early guards below so the convergence effect runs
  // unconditionally (rules of hooks).
  const txData = txQuery.data as AddressTxPage | undefined;
  const txTotal = txData?.total ?? 0;
  const txTotalPages = Math.max(1, Math.ceil(txTotal / txLimit));

  const { balanceHistoryPage, summaryStatsRows } = useSummaryStatsRows(
    currentChainId,
    address,
    txSearchWindow,
  );

  // CSV export URL: mirrors the tx list's CURRENT ?window= param (the
  // backend replays the same discovery), so the download always matches
  // what the list paginates through. Built only when the tx tab is active
  // (the button renders there alone).
  const txExportHref = `${getApiBase()}/api/chains/${currentChainId}/addresses/${address}/transactions/export${
    txSearchWindow !== undefined ? `?window=${txSearchWindow}` : ''
  }`;
  // Disabled with a reason while the list itself is loading/errored, or in
  // degraded mode (a same-origin relative link would 404/serve SPA HTML):
  // export what the list shows, not a mystery.
  const txExportDisabledReason = txQuery.loading
    ? 'Waiting for the transaction list to settle…'
    : txQuery.error !== undefined
      ? 'The transaction list failed — export follows the list'
      : getApiBase() === ''
        ? 'Backend not connected — export unavailable'
        : undefined;

  // Beyond-data convergence (Transactions/List semantics): once a payload
  // settles and ?page= exceeds the deepest valid page, the URL is pinned
  // (replaced) to that page — an empty page is never shareable or
  // refreshable, and Prev-walking back becomes unnecessary. Mid-flight
  // (or failed) fetches converge nothing: the transient empty-page row
  // further below stays the fallback for those races. Gated on the tx
  // scan's tabs like the fetch itself — a transfers-tab visit never
  // rewrites the URL behind a scan it is not running.
  const txPageBeyondData =
    txScanActive &&
    txData !== undefined &&
    !txQuery.loading &&
    txQuery.error === undefined &&
    txPage > txTotalPages;
  useEffect(() => {
    if (!txPageBeyondData) return;
    void setSearch(prev => ({ ...prev, page: String(txTotalPages) }), {
      replace: true,
    });
  }, [txPageBeyondData, txTotalPages, setSearch]);

  // Persistent record + code read (both declared here so the type verdict
  // below — which must precede the token-mode holders query — can read
  // them without forward references).
  const persistent: AddressInfoResponse['address'] | undefined = ownResult(infoQuery.data, {
    chainId: currentChainId,
  })?.address;
  const code = codeQuery.data;

  // Presentation-layer type verdict (./addressType): the persistent
  // record wins over the RPC code read — EXCEPT when the persistent
  // channel has ERRORED (offline backend): then it contributes no
  // verdict at all (not even stale cached data), and the live RPC code
  // read decides EOA vs Contract on its own. An EIP-7702 delegation
  // designator still outranks both channels (a delegated EOA carries
  // code yet remains an account, so "has code → contract" misfiles it).
  // Lives ABOVE the transfers/holdings queries: the token-mode holders
  // feed below branches on the settled token verdict, and hooks cannot
  // be ordered after the values they feed.
  const addressType = classifyAddressType({
    persistentType: infoQuery.error === undefined ? persistent?.isContract : undefined,
    rpcCode: code,
  });
  // Independent RPC verdict for the contract-view link below: the link is
  // a navigation affordance, so EITHER channel saying "contract" is enough
  // — a stale persistent row (or a failed persistent channel) must not
  // hide the contract page when the code read itself found contract code.
  // A delegated EOA is the one exception: its designator is bytecode-like
  // but deploys nothing at this address, so no contract page is offered.
  const rpcClassifiesContract = codeVerdict(code) !== 'eoa';
  // Explicit `=== true` keeps this a plain-boolean || (not nullish), so the
  // either-channel-suffices semantics survives the nullish-coalescing rule.
  const showsContractLink =
    addressType !== 'delegated-eoa' && (persistent?.isContract === true || rpcClassifiesContract);

  // Token Overview detection (contracts only): one Multicall3 batch of
  // name()/symbol()/decimals()/totalSupply() decides token-ness and the
  // supply. EOAs (and unsettled classifications) arm nothing — zero
  // multicall, zero network. A transport-level failure stays undefined so
  // the card renders nothing rather than a wrong "not a token" verdict.
  const tokenOverviewReads = useTokenOverview(currentChainId, address, addressType === 'contract');
  // Pure classification: null = not a token (or not settled) → no card.
  const tokenClassification = classifyTokenOverview(tokenOverviewReads);

  const {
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
  } = useAddressTokenHoldings({
    currentChainId,
    address,
    activityTab,
    ttWindowParam,
    tokenClassification,
  });

  // Backend-unreachable verdict for the attribution banner below: the
  // indexed fields (verification, contract name, creator) silently
  // disappear when the persistent channel dies, so the Overview card
  // must say why instead of just omitting rows.
  const persistentOffline = isBackendUnreachable(infoQuery.error);
  // Render-ready fields: decimals double as the holder-amount formatter
  // (only reached when isErc20, but the fallback keeps the raw units
  // honest if that invariant ever loosens).
  const tokenDecimals = tokenClassification?.decimals ?? null;

  const { knownTokensPresent, holdingsScanning, nftHoldingsPresent } = useSectionPresence({
    currentChainId,
    address,
    holdingsTransfers,
    classifyShared,
    holdingsQuery,
  });

  // Old error semantics: the persistent error only surfaces when the code
  // fallback failed too; the realtime error surfaces on its own.
  const persistentError =
    infoQuery.error !== undefined && codeQuery.error !== undefined ? infoQuery.error : undefined;
  const hasError = persistentError ?? realTimeQuery.error;
  const errorMessage = persistentError?.message ?? realTimeQuery.error?.message;

  const getDirection = (tx: TxRecord) => {
    const lowerAddr = address?.toLowerCase();
    const from = tx.fromAddress?.toLowerCase();
    const to = tx.toAddress?.toLowerCase();
    if (from === lowerAddr && to === lowerAddr) return 'self';
    if (to === lowerAddr) return 'in';
    return 'out';
  };

  const directionVariant = { in: 'success', out: 'error', self: 'info' } as const;
  const directionLabel = { in: 'IN', out: 'OUT', self: 'SELF' } as const;

  // BigInt-safe block number display (exact, locale-stable grouping);
  // unparseable rows (pending txs) render the raw string — the shared
  // formatDecimalString contract.
  const formatBlockNumber = formatDecimalString;

  const formatTxValue = (value: string) => {
    const symbol = getChainSymbol(currentChainId);
    try {
      // BigInt-safe wei → whole-token conversion honoring the chain's
      // native-currency decimals (most are 18), on the shared native
      // display formatter's 'round4' contract — the same fixed-4,
      // half-up display the mined-tx surfaces (formatValue) use. The
      // old `Number(formatUnits(...)).toFixed(4)` round-tripped through a
      // double, so distinct values past 2^53 whole units collapsed onto
      // one figure and larger ones printed as "1e+21".
      const decimals = chainInfo?.nativeCurrency.decimals ?? 18;
      return formatNativeDisplay(BigInt(value), decimals, { symbol, fraction: 'round4' });
    } catch {
      return value;
    }
  };

  // Chain switch replaces the current history entry (the old page's
  // semantics) via preload + commitReplace, so Back from the switched
  // view never resurfaces the same address on the previous chain.
  const handleChainChange = (newChainId: number) =>
    chainRedirect(router, newChainId, `/address/${address}`, { replace: true });

  // One way out of the page-level error card: refetch exactly the channels
  // that failed (persistent info/code or realtime) — never a dead error.
  const handleRetryPage = () => {
    if (infoQuery.error !== undefined) void infoQuery.refetch();
    if (codeQuery.error !== undefined) void codeQuery.refetch();
    if (realTimeQuery.error !== undefined) void realTimeQuery.refetch();
  };

  const isInitialLoading =
    infoQuery.loading && realTimeQuery.loading && !infoQuery.data && !realTimeData;

  if (!chainInfo) {
    return (
      <>
        <TopNavigation currentChainId={currentChainId} onChainChange={handleChainChange} />
        <PageContainer>
          <UnsupportedChainState chainId={currentChainId} />
        </PageContainer>
      </>
    );
  }

  if (!address) {
    return (
      <>
        <TopNavigation currentChainId={currentChainId} onChainChange={handleChainChange} />
        <PageContainer>
          <ErrorState message="Invalid address" />
        </PageContainer>
      </>
    );
  }

  // Invalid address (either tier): the guidance card replaces the whole
  // data area — Overview, tabs, ENS row — so the screen carries ONE
  // verdict instead of the old mix of a normal-looking card, tab-level
  // guidance and raw 400s. Not gated on any query state: the address
  // string itself is the ground truth.
  if (!addressValidity.valid) {
    return (
      <>
        <TopNavigation currentChainId={currentChainId} onChainChange={handleChainChange} />
        <PageContainer>
          <PageHeader
            title="Address Details"
            chainInfo={`${getChainName(currentChainId)} • Chain ID: ${currentChainId}`}
          />
          <InvalidAddressError address={address} chainId={currentChainId} />
        </PageContainer>
      </>
    );
  }

  const transactions = txData?.transactions ?? [];

  // Method-filter chips: the DISTINCT selectors the currently loaded page
  // actually carries (rows without a selector — transfers, creations,
  // legacy payloads — contribute nothing). Pure derivation in TxFilterBar
  // so the evidence rule ("a chip is offered only for a method this
  // window's discovered set proves") is unit-testable.
  const txRowSelectorOptions = distinctRowSelectors(transactions);

  // Coverage banners are driven by the contract fields only (coverage /
  // reason); the backend's `method` tag is diagnostics, never UI state.
  const txCoverage = txData?.coverage;
  const txReason = txData?.reason;
  const txSearchWindowBlocks = txData?.searchWindowBlocks;
  const searchWindowLabel =
    txSearchWindowBlocks !== undefined
      ? `within the last ${formatNumber(txSearchWindowBlocks)} blocks`
      : 'within a capped block window';
  const externalToolLinks = getExternalToolLinks(currentChainId, address);

  // "Search deeper" escalation: quadruple the effective window, capped at
  // the RPC budget ceiling. An unknown window (legacy payload without
  // searchWindowBlocks) jumps straight to the cap — the only step that
  // guarantees progress when the current range cannot be read.
  const searchWindowAtCap =
    txSearchWindowBlocks !== undefined && txSearchWindowBlocks >= MAX_WINDOW_BLOCKS;
  const nextSearchWindow =
    txSearchWindowBlocks !== undefined
      ? Math.min(txSearchWindowBlocks * 4, MAX_WINDOW_BLOCKS)
      : MAX_WINDOW_BLOCKS;

  // Totals honesty: `total` is what heuristic discovery actually found —
  // a floor, not a full-indexer count. Only authoritative 'complete'
  // coverage may read as an exact total; anything else (partial/none, or
  // a legacy cached payload without coverage tags) renders "at least N".
  // Pagination math itself stays on `total` unchanged. Under active
  // filters `total` is the FILTERED count of the discovered set — the
  // "at least" floor belongs to discovery, not to the narrowing, so the
  // phrase says "matching" instead.
  const txCountPhrase = hasTxFilters
    ? `${formatNumber(txTotal)} matching discovered transactions`
    : txCoverage === 'complete'
      ? `${formatNumber(txTotal)} transactions`
      : `At least ${formatNumber(txTotal)} transactions discovered`;

  // Page-level coverage aggregate (PM review: one honest chip near the
  // header instead of stacked caveat paragraphs). Pure derivation in
  // ./coverage, unit-tested there — the long per-source sentences live in
  // the badge's expandable detail; the inline caveats keep one-liners.
  const addressCoverage = deriveAddressCoverage({
    realtime: {
      loading: realTimeQuery.loading,
      failed: realTimeQuery.error !== undefined,
    },
    indexed: {
      loading: infoQuery.loading,
      failed: infoQuery.error !== undefined,
    },
    txHistory: {
      active: txScanActive,
      loading: txQuery.loading,
      failed: txQuery.error !== undefined,
      coverage: txCoverage,
      reason: txReason,
      searchWindowBlocks: txSearchWindowBlocks,
      // Additive deep-scan field off the tx payload (parsed defensively:
      // legacy payloads carry no job and leave the levels untouched).
      deepScanCoverage: scanJobFromTxPayload(txData)?.coverage,
    },
    transfersScan: {
      scanned: transfersScanned,
      loading: holdingsQuery.loading,
      failed: holdingsQuery.error !== undefined,
    },
    labels: {
      loading: labelCoverageQuery.loading,
      failed: labelCoverageQuery.error !== undefined,
    },
  });

  // In-page section-anchor chips (./sectionAnchors): Overview, Token
  // Holdings and Approvals render for every valid address; NFT/Known
  // Tokens ride the presence mirrors above; the activity chip carries the
  // ACTIVE tab's label (the other tabs' content is not in the DOM). The
  // derivation returns [] when nothing is left to jump between.
  const sectionAnchors = deriveAddressSectionAnchors(activityTab, {
    overview: true,
    approvals: true,
    tokenHoldings: true,
    nftHoldings: nftHoldingsPresent,
    knownTokens: knownTokensPresent,
  });

  return (
    <>
      <TopNavigation currentChainId={currentChainId} onChainChange={handleChainChange} />
      <PageContainer>
        <div className={addressTitleRow}>
          <PageHeader
            title={ensName ?? 'Address Details'}
            chainInfo={`${getChainName(currentChainId)} • Chain ID: ${currentChainId}`}
            className={addressHeaderStyle}
          />
          {/* Header action family (beside the back button): QR of the
              checksummed address for wallet hand-off. */}
          <AddressQr address={address} />
        </div>

        {ensName && (
          <div className={ensHeaderRow}>
            <Badge variant="info" size="sm">
              ENS
            </Badge>
            <CopyableHash value={address} />
          </div>
        )}

        {/* One aggregated coverage chip above the cards: the per-source
            explanations expand from its ⓘ affordance, so the cards below
            keep only their mandatory one-liner caveats. */}
        <CoverageBadge
          level={addressCoverage.level}
          label={addressCoverage.label}
          detail={addressCoverage.detail}
          className={coverageBadgeRow}
        />

        {isInitialLoading && <LoadingState message="Loading address information..." />}

        {/* Real failures only: an invalid address never reaches this
            branch (the page-level validity guard above owns that
            verdict), so the raw message needs no message-sniffing. */}
        {hasError && !isInitialLoading && (
          <ErrorState message={`Error: ${errorMessage}`} onRetry={handleRetryPage} />
        )}

        {!isInitialLoading && (
          <>
            {/* Sticky in-page anchor chips (derivation in
                ./sectionAnchors): the row renders only when there is
                something to jump between, and only here — before this
                point the sections it links to are not in the DOM yet. */}
            {sectionAnchors.length > 0 && <SectionAnchorNav anchors={sectionAnchors} />}
            {/* Offline attribution for the indexed fields: the persistent
                channel is down, so verification/contract-name/creator rows
                are absent BY CAUSE — say so, while the RPC-derived rows
                (balance, nonce, EOA/contract type) keep working. */}
            {persistentOffline && (
              <div className={offlineNotice} role="status">
                <Alert variant="warning">
                  Indexed address details are unavailable — the explorer&apos;s indexing backend is
                  not connected; balance, nonce and the type classification below still come from
                  the live chain RPC (per-source detail in the coverage badge above).
                </Alert>
              </div>
            )}
            {/* anchor target: the Overview card (unstyled wrapper — the
                card's own margins collapse straight through it). */}
            <div id={OVERVIEW_ANCHOR_ID} className={anchorTarget}>
              <Card>
                <CardHeader>
                  <CardTitle>Overview</CardTitle>
                </CardHeader>
                <CardContent>
                  {/* Summary stats over the balance-history page's discovered
                    rows (the same cached response the chart below renders —
                    limit 50, timestamps backend-aligned): renders only when
                    that set is non-empty (clean absence otherwise); dates
                    fall back to honest block numbers when no timestamp
                    resolves. */}
                  <SummaryStatsRow
                    chainId={currentChainId}
                    address={address}
                    rows={summaryStatsRows}
                    symbol={getChainSymbol(currentChainId)}
                    decimals={chainInfo.nativeCurrency?.decimals ?? 18}
                    discoveredTotal={balanceHistoryPage?.total}
                  />
                  <InfoGrid>
                    <InfoItem label="Address">{address}</InfoItem>

                    {/* The ONE annotation row (backend-persisted, per
                      chain): label and note edited together; a note-only
                      row is valid. Always offered — single-user tool. */}
                    <InfoItem label="Label">
                      <AddressLabelRow chainId={currentChainId} address={address} />
                    </InfoItem>

                    <InfoItem label="Balance">
                      {realTimeData
                        ? `${realTimeData.balance} ${getChainSymbol(currentChainId)}`
                        : realTimeQuery.loading
                          ? 'Loading...'
                          : realTimeQuery.error
                            ? 'Error loading balance'
                            : 'N/A'}
                    </InfoItem>

                    {/* Discovered-holdings section: aggregated NET values from
                      the scanned transfers — approximations, honestly
                      labeled below the list. Before the first scan the
                      section offers the scan as a one-click affordance. */}
                    <InfoItem label="Token Holdings (discovered)">
                      {/* anchor target: the row always renders (every branch
                        of the conditional below is a present state, even
                        the not-scanned hint), so the chip always
                        resolves. The div is layout-neutral — block
                        content already lives in this value cell. */}
                      <div id={TOKEN_HOLDINGS_ANCHOR_ID} className={anchorTarget}>
                        {!transfersScanned ? (
                          <>
                            <span className={holdingsHint}>
                              Token transfers have not been scanned for this address.
                            </span>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => selectActivityTab('transfers')}
                            >
                              Scan Token Transfers
                            </Button>
                          </>
                        ) : holdingsQuery.loading && !holdingsQuery.data ? (
                          'Scanning token transfers...'
                        ) : holdingsQuery.error ? (
                          'Scan failed — see the Token Transfers tab.'
                        ) : holdings.length === 0 ? (
                          'No non-zero token holdings in the discovered transfers.'
                        ) : (
                          <>
                            <HoldingsList
                              chainId={currentChainId}
                              address={address}
                              holdings={holdings}
                              metas={tokenMetas}
                            />
                            {/* Estimated USD total over the rows that priced:
                            renders nothing until at least one price
                            landed (never a $0.00 placeholder). */}
                            {holdingsUsdEstimate !== null && (
                              <p className={holdingsEstimateStyle}>
                                Estimated value{' '}
                                <UsdValue
                                  usd={holdingsUsdEstimate.totalUsd}
                                  price={{
                                    usd: holdingsUsdEstimate.totalUsd,
                                    fetchedAt: holdingsUsdEstimate.fetchedAt,
                                  }}
                                />
                              </p>
                            )}
                            <p className={holdingsCaveat}>
                              Based on discovered transfers — may be incomplete
                              {holdingsUsdEstimate !== null &&
                                holdingsUsdEstimate.pricedTokens < holdingsUsdEstimate.erc20Tokens
                                ? ' · valued at market price where available'
                                : ''}
                            </p>
                          </>
                        )}
                      </div>
                    </InfoItem>

                    {/* Known Tokens (curated list, live balances): one cheap
                      Multicall3 batch over the per-chain known-token list —
                      fires for every address (EOA and contract alike), so
                      holdings exist on this page even before any transfer
                      scan; silent absence while in flight or on RPC
                      failure. anchor target: the bordered wrapper renders
                      only when the presence mirror above says the section
                      does (same shared-cache state), so the chip never
                      points at an empty row. */}
                    {knownTokensPresent ? (
                      <div id={KNOWN_TOKENS_ANCHOR_ID} className={anchorGridRow}>
                        <KnownTokens chainId={currentChainId} address={address} />
                      </div>
                    ) : (
                      <KnownTokens chainId={currentChainId} address={address} />
                    )}

                    {/* NFT holdings from the SAME first-page transfers scan
                      (no refetch): renders nothing when the window holds no
                      NFT rows — clean absence, never an empty-state card.
                      anchor target: same presence-mirror discipline as
                      Known Tokens above (the mirror reuses this exact
                      transfers array and loading flag). */}
                    {nftHoldingsPresent ? (
                      <div id={NFT_HOLDINGS_ANCHOR_ID} className={anchorGridRow}>
                        <NftHoldings
                          transfers={holdingsTransfers}
                          address={address}
                          chainId={currentChainId}
                          loading={holdingsScanning}
                        />
                      </div>
                    ) : (
                      <NftHoldings
                        transfers={holdingsTransfers}
                        address={address}
                        chainId={currentChainId}
                        loading={holdingsScanning}
                      />
                    )}

                    {/* The RPC nonce counts OUTGOING transactions only —
                      never label it a total transaction count. The inline
                      marker points at the partial-discovery semantics the
                      Transactions tab's banners explain. */}
                    <InfoItem label="Outgoing Transactions (Nonce)">
                      {realTimeData ? (
                        <>
                          {formatNumber(realTimeData.transactionCount)}
                          <button
                            type="button"
                            className={nonceHint}
                            title="Transaction history is partially discovered — see the Transactions tab"
                            aria-label="About transaction history coverage"
                            onClick={() => selectActivityTab('transactions')}
                          >
                            ⓘ
                          </button>
                        </>
                      ) : realTimeQuery.loading ? (
                        'Loading...'
                      ) : realTimeQuery.error ? (
                        'Error loading count'
                      ) : (
                        'N/A'
                      )}
                    </InfoItem>

                    <InfoItem label="Type">
                      {addressType === 'delegated-eoa' ? (
                        <span
                          title={`EIP-7702 delegation — code is executed by ${
                            delegationTarget(code) ?? 'its delegate contract'
                          }`}
                        >
                          Delegated EOA (EIP-7702)
                        </span>
                      ) : addressType === 'contract' ? (
                        'Contract'
                      ) : addressType === 'eoa' ? (
                        'Externally Owned Account (EOA)'
                      ) : infoQuery.loading || codeQuery.loading ? (
                        'Loading...'
                      ) : (
                        'Unknown'
                      )}
                    </InfoItem>

                    {persistent?.isContract && persistent.contractName && (
                      <InfoItem label="Contract Name">{persistent.contractName}</InfoItem>
                    )}

                    {persistent?.isContract && persistent.verificationStatus && (
                      <InfoItem label="Verification Status">
                        {persistent.verificationStatus === 'verified' && 'Verified'}
                        {persistent.verificationStatus === 'partial' && 'Partially Verified'}
                        {persistent.verificationStatus === 'unverified' && 'Unverified'}
                      </InfoItem>
                    )}

                    {showsContractLink && (
                      <InfoItem label="Contract">
                        <TypedLink
                          to={`/chain/${currentChainId}/contract/${address}`}
                          className={linkStyle}
                        >
                          View Contract Details →
                        </TypedLink>
                      </InfoItem>
                    )}

                    {/* Capability nav: an address can also be viewed through
                        the contract and token lenses. Both links render only
                        when the corresponding capability is established, so
                        an EOA never offers a dead end. */}
                    {tokenClassification !== null && (
                      <InfoItem label="Token">
                        <TypedLink
                          to={`/chain/${currentChainId}/token/${address}`}
                          className={linkStyle}
                        >
                          View Token Details →
                        </TypedLink>
                      </InfoItem>
                    )}

                    {persistent?.contractCreationBlock && (
                      <InfoItem label="Created at Block">
                        {formatNumber(persistent.contractCreationBlock)}
                      </InfoItem>
                    )}

                    {persistent?.contractCreator && (
                      <InfoItem label="Contract Creator">
                        <TypedLink
                          to={`/chain/${currentChainId}/address/${persistent.contractCreator}`}
                          className={linkStyle}
                        >
                          {cellText(persistent.contractCreator)}
                        </TypedLink>
                      </InfoItem>
                    )}

                    {persistent?.isProxy && (
                      <>
                        <InfoItem label="Proxy Type">
                          {persistent.proxyType ?? 'Standard Proxy'}
                        </InfoItem>
                        {persistent.implementationAddress && (
                          <InfoItem label="Implementation">
                            <TypedLink
                              to={`/chain/${currentChainId}/contract/${persistent.implementationAddress}`}
                              className={linkStyle}
                            >
                              {cellText(persistent.implementationAddress)}
                            </TypedLink>
                          </InfoItem>
                        )}
                      </>
                    )}

                    {realTimeData && (
                      <InfoItem label="Latest Block">
                        {formatNumber(realTimeData.latestBlock)}
                      </InfoItem>
                    )}

                    {realTimeData && (
                      <InfoItem label="Last Updated">
                        Updated {formatRelativeTime(realTimeData.lastUpdatedAt)}
                      </InfoItem>
                    )}

                    <InfoItem label="External Tools">
                      <ExternalLinks links={externalToolLinks} />
                    </InfoItem>
                  </InfoGrid>
                </CardContent>
              </Card>
            </div>

            {/* Cross-chain presence (bounded probe): collapsed one-line
                summary under the Overview card — balance+code reads on a
                fixed candidate set of other networks, chips expanded only
                on user intent. Self-contained: own probe, prices, states. */}
            <CrossChainStrip chainId={currentChainId} address={address} />

            {/* Token approvals (read-only erc20 approve scan): self-contained
                — own fetch/loading/error/caveat states; renders null when it
                has nothing useful to show, so it composes cleanly into the
                token area beside the discovered-holdings rows above.
                anchor target: renders for every valid address (only gated
                keys render null), so the chip always resolves. */}
            <div id={APPROVALS_ANCHOR_ID} className={anchorTarget}>
              <ApprovalSection chainId={currentChainId} address={address} />
            </div>

            {/* Balance-over-time chart: rides the same cached discovered-tx
                scan as the Transactions tab (?window= shared) and anchors to
                the LIVE RPC balance; self-gates for EOAs without history. */}
            <BalanceHistory
              className={tokenOverviewCard}
              chainId={currentChainId}
              address={address}
              currentBalance={realTimeData ? BigInt(realTimeData.balanceWei) : null}
              searchWindow={txSearchWindow}
            />

            {/* Token Overview: contracts only, and only when at least one
                token probe answered — a plain contract renders no card at
                all (silent, never an error state). Lines appear exactly
                when their probe responded; supply formats with the TOKEN's
                decimals, raw base units when decimals is unknown. */}
            {tokenClassification !== null && (
              <Card className={tokenOverviewCard}>
                <CardHeader>
                  <div className={headerRow}>
                    <CardTitle>Token Overview</CardTitle>
                    <TokenStandardBadge
                      isErc20={tokenClassification.isErc20}
                      className={tokenBadgeStyle}
                    />
                    <TypedLink
                      to={`/chain/${currentChainId}/token/${address}`}
                      className={linkStyle}
                    >
                      View token page
                    </TypedLink>
                  </div>
                </CardHeader>
                <CardContent>
                  <TokenFactsRows
                    classification={tokenClassification}
                    supplyNote={<span className={holdingsMuted}> (raw base units — decimals unknown)</span>}
                  >
                    {/* Holder balances are ERC-20 semantics — an
                        unknown-standard token renders no holder rows at
                        all instead of guessing meaning for ids/amounts. */}
                    {tokenIsErc20 && tokenHolders !== null && (
                      <InfoItem label="Top Holders (discovered)">
                        {!transfersScanned ? (
                          <>
                            <span className={holdingsHint}>
                              Holders are discovered from token transfers — none have been scanned
                              for this address yet.
                            </span>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => selectActivityTab('transfers')}
                            >
                              Scan Token Transfers
                            </Button>
                          </>
                        ) : tokenHoldersQuery.loading && !tokenHoldersData ? (
                          'Scanning token transfers...'
                        ) : tokenHoldersQuery.error ? (
                          'Scan failed — see the Token Transfers tab.'
                        ) : tokenHolders.holders.length === 0 ? (
                          'No holders discovered in the scanned transfers.'
                        ) : (
                          <>
                            {tokenHolders.holders.map(holder => (
                              <div key={holder.address} className={holderRow}>
                                <TypedLink
                                  to={`/chain/${currentChainId}/address/${holder.address}`}
                                  className={linkStyle}
                                  title={holder.address}
                                >
                                  {cellText(holder.address)}
                                </TypedLink>
                                <span>
                                  {formatRawUnits(
                                    holder.net,
                                    tokenDecimals,
                                    tokenClassification?.symbol ?? null,
                                  )}
                                </span>
                              </div>
                            ))}
                            {/* The section label already says "(discovered)"
                                and the page-level CoverageBadge carries the
                                coverage explanation; only the unique count
                                stays here (one-line markers per class, ADR-0002). */}
                            {tokenHolders.excludedTransfers > 0 && (
                              <p className={holdingsCaveat}>
                                Non-ERC-20 rows excluded:{' '}
                                {formatNumber(tokenHolders.excludedTransfers)}
                              </p>
                            )}
                          </>
                        )}
                      </InfoItem>
                    )}
                  </TokenFactsRows>
                </CardContent>
              </Card>
            )}

            {/* Recent-activity card (anchor target: the id is shared by
                all three tabs — the chip's label is the ACTIVE tab's, and
                only that tab's content is in the DOM to jump to). The
                wrapper is unstyled; the card's margin-top collapses
                straight through it. */}
            <div id={ACTIVITY_ANCHOR_ID} className={anchorTarget}>
              <Card className={transactionsCard}>
                <CardHeader>
                  <div className={headerRow}>
                    <div className={segmentedTabs} role="group" aria-label="Recent activity">
                      {activityTabs.map(tab => (
                        <button
                          key={tab.id}
                          type="button"
                          className={tabButton}
                          aria-pressed={activityTab === tab.id}
                          onClick={() => selectActivityTab(tab.id)}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                    {/* CSV export (tx tab only): anchor download carrying the
                      CURRENT window param — what the list below shows is
                      what lands in the file. Disabled-with-reason while the
                      list is unsettled or the backend is unreachable. */}
                    {activityTab === 'transactions' && (
                      <a
                        className={cx(
                          exportCsvLink,
                          txExportDisabledReason !== undefined && exportCsvLinkDisabled,
                        )}
                        {...(txExportDisabledReason === undefined
                          ? { href: txExportHref, download: true }
                          : {})}
                        aria-disabled={txExportDisabledReason !== undefined ? true : undefined}
                        title={
                          txExportDisabledReason ?? 'Download CSV'
                        }
                        data-testid="tx-export-csv"
                      >
                        Export CSV
                      </a>
                    )}
                    {/* Refresh honesty: the button refetches what the ACTIVE
                      tab shows — the tx history + the realtime balance read
                      that owns 'Last updated', the token-transfer scan
                      (through the refresh signal the transfers component
                      consumes), or the internal tab's traces (its own
                      refresh signal — the tx rows it re-reads come from the
                      shared cache). */}
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        if (activityTab === 'transactions') {
                          void txQuery.refetch();
                          void realTimeQuery.refetch();
                        } else if (activityTab === 'transfers') {
                          setTransfersRefreshing(true);
                          setTransfersRefreshSignal(signal => signal + 1);
                        } else {
                          setInternalRefreshing(true);
                          setInternalRefreshSignal(signal => signal + 1);
                        }
                      }}
                      loading={
                        activityTab === 'transactions'
                          ? txQuery.fetching || realTimeQuery.fetching
                          : activityTab === 'transfers'
                            ? transfersRefreshing
                            : internalRefreshing
                      }
                    >
                      Refresh
                    </Button>
                  </div>
                </CardHeader>
                <CardContent>
                  {activityTab === 'transfers' ? (
                    <TokenTransfers
                      chainId={currentChainId}
                      address={address}
                      /* The events-indexing CTA is a contract-only
                       affordance: a delegated EOA (or an unsettled
                       classification) renders no contract CTA. */
                      isContract={addressType === 'contract'}
                      refreshSignal={transfersRefreshSignal}
                      onRefreshed={() => setTransfersRefreshing(false)}
                    />
                  ) : activityTab === 'internal' ? (
                    <InternalTxns
                      chainId={currentChainId}
                      address={address}
                      /* The tx tab's OWN window rides along — no refetch
                       here; the traces read the rows the shared query
                       already settled (same key, cached). */
                      transactions={transactions}
                      txLoading={txQuery.loading}
                      txError={txQuery.error?.message}
                      onTxRetry={() => void txQuery.refetch()}
                      txPage={txPage}
                      refreshSignal={internalRefreshSignal}
                      onRefreshed={() => setInternalRefreshing(false)}
                    />
                  ) : (
                    <>
                      {/* Indexing-scope notice (tx tab only): internal txs stay
                    outside the heuristic's reach at every coverage level —
                    the Internal Txns tab traces them on demand instead.
                    Token transfers moved to their own tab with its own
                    coverage banners; the coverage badge above carries the
                    full per-source wording (incl. the ERC-20/721/1155
                    enumeration). */}
                      <p className={tokenNotice}>
                        This list covers external transactions only — internal transfers are traced
                        in the Internal Txns tab, token transfers in the Token Transfers tab.
                      </p>
                      {txQuery.data?.source !== undefined && (
                        <p className={holdingsHint}>
                          Indexed by {txQuery.data.source.host} — an external source, not the local
                          RPC scan.
                        </p>
                      )}

                      {/* Advanced filters (tx tab only): From/To addresses,
                        Min/Max wei amounts and the Method selector,
                        URL-driven (?tfFrom= etc.) so filtered views are
                        shareable. The backend narrows the SAME cached
                        discovered set — the bar's standing scope line keeps
                        that honest. The Method field's chips offer only
                        selectors the loaded page itself carries. */}
                      <TxFilterBar
                        open={txFilterBarOpen}
                        onToggle={() => setTxFilterBarOpen(prev => !prev)}
                        values={txUrlFilterValues}
                        urlParamCount={txUrlFilterParamCount}
                        onApply={applyTxFilters}
                        onClear={clearTxFilters}
                        selectorOptions={txRowSelectorOptions}
                      />

                      {/* Deep Scan panel (tx tab only): the persistent
                        discovery job that can upgrade this list's coverage
                        from discovered to provably complete. Reads the
                        job riding this very payload (additive deepScan
                        field, parsed defensively) while its own live GET
                        settles; unmounting on tab switch also stops the
                        panel's poll cadence. */}
                      <DeepScan chainId={currentChainId} address={address} txPayload={txData} />

                      {txQuery.loading && (
                        <LoadingState message="Scanning recent chain history..." />
                      )}

                      {txQuery.error && (
                        <ErrorState
                          message={txQuery.error.message}
                          onRetry={() => void txQuery.refetch()}
                        />
                      )}

                      {!txQuery.loading &&
                        !txQuery.error &&
                        txCoverage === 'none' &&
                        txReason === 'search-failed' && (
                        <>
                          <Alert variant="danger">
                            Transaction search failed (timeout). History is temporarily
                            unavailable - this is NOT an empty result.
                          </Alert>
                          <div className={bannerLinks}>
                            <Button
                              variant="secondary"
                              size="sm"
                              loading={txQuery.fetching}
                              onClick={() => {
                                void txQuery.refetch();
                              }}
                            >
                              Retry search
                            </Button>
                          </div>
                        </>
                      )}

                      {!txQuery.loading &&
                        !txQuery.error &&
                        txCoverage === 'none' &&
                        txReason === 'zero-balance' && (
                        <>
                          <Alert variant="warning">
                            {realTimeData
                              ? `This address has sent ${formatNumber(realTimeData.transactionCount)} transactions (nonce).`
                              : 'This address has sent an unknown number of transactions (nonce unavailable).'}{' '}
                            Incoming activity cannot be scanned because the balance-history
                            heuristic needs non-zero balance; token activity is never scanned.
                          </Alert>
                          <div className={bannerLinks}>
                            <ExternalLinks links={externalToolLinks} />
                          </div>
                        </>
                      )}

                      {/* nonce=0: outgoing history is provably empty, but incoming
                    activity stays invisible to the heuristic — never read
                    this as a trusted "no transactions at all". */}
                      {!txQuery.loading &&
                        !txQuery.error &&
                        txCoverage === 'partial' &&
                        txReason === 'no-outgoing-transactions' && (
                        <>
                          <Alert variant="warning">
                            No OUTGOING transactions found. Incoming transactions are undetectable
                            without a full indexer — check an external explorer.
                          </Alert>
                          <div className={bannerLinks}>
                            <ExternalLinks links={externalToolLinks} />
                          </div>
                        </>
                      )}

                      {/* Generic partial banner: only for a SEARCH that ran and
                    covered a window. The no-outgoing-transactions case has
                    its own banner above — the search never ran there, so
                    "search deeper" would be a no-op (backend early-returns
                    on nonce=0 regardless of window). */}
                      {!txQuery.loading &&
                        !txQuery.error &&
                        txCoverage === 'partial' &&
                        txReason !== 'no-outgoing-transactions' && (
                        <>
                          <Alert variant="warning">
                            Partial history - transactions are discovered heuristically
                            (native-token transfers {searchWindowLabel}). Token transfers and
                            contract interactions may be missing.
                          </Alert>
                          <div className={bannerLinks}>
                            <ExternalLinks links={externalToolLinks} />
                            {/* Escalation: quadruple the searched window. Disabled
                          with a title once the RPC budget cap is reached —
                          the button stays visible (still partial) so the
                          limitation stays explained. */}
                            <Button
                              variant="secondary"
                              size="sm"
                              disabled={searchWindowAtCap}
                              title={searchWindowAtCap ? 'maximum RPC budget reached' : undefined}
                              loading={txQuery.fetching}
                              onClick={() => {
                                // The widened window rides in the URL (pushed
                                // history entry like ?page=): it survives
                                // pagination, sharing and back/forward.
                                void setSearch(prev => ({
                                  ...prev,
                                  window: String(nextSearchWindow),
                                }));
                              }}
                            >
                              Search deeper
                            </Button>
                          </div>
                        </>
                      )}

                      {/* Trusted empty ONLY for authoritative coverage ('complete'):
                    the backend asserts the full history is known. Anything
                    else that looks empty must not read as "no history". */}
                      {!txQuery.loading &&
                        !txQuery.error &&
                        transactions.length === 0 &&
                        txTotal === 0 &&
                        txCoverage === 'complete' && (
                        <Alert variant="info">No transactions found</Alert>
                      )}

                      {/* Pre-coverage cached payload (no coverage/method tags):
                    the empty list is unverified, so say so instead of
                    implying a trusted empty result. */}
                      {!txQuery.loading &&
                        !txQuery.error &&
                        transactions.length === 0 &&
                        txTotal === 0 &&
                        txCoverage === undefined && (
                        <>
                          <Alert variant="warning">
                            Transaction data source unknown — history may be incomplete. Verify on
                            an external explorer.
                          </Alert>
                          <div className={bannerLinks}>
                            <ExternalLinks links={externalToolLinks} />
                          </div>
                        </>
                      )}

                      {/* Filtered-empty is NOT an error and NOT "no history":
                    the discovered set for this window simply holds no row
                    matching the active filters. The coverage banners above
                    keep their caveat (the window is still a partial
                    discovery), so this states only what happened. */}
                      {!txQuery.loading &&
                        !txQuery.error &&
                        hasTxFilters &&
                        transactions.length === 0 &&
                        txTotal === 0 && (
                        <div data-testid="tx-filter-empty">
                          <Alert variant="info">
                            No discovered transactions in this window match the current filters.
                            Filters narrow the discovered set — they never widen coverage.
                          </Alert>
                        </div>
                      )}

                      {(transactions.length > 0 || txTotal > 0) && (
                        <>
                          <DataTable>
                            <thead>
                              <tr>
                                <th>Txn Hash</th>
                                <th>Block</th>
                                <th>Age</th>
                                <th>Direction</th>
                                <th>From</th>
                                <th>To</th>
                                <th>Value</th>
                                <th>Status</th>
                              </tr>
                            </thead>
                            <tbody>
                              {transactions.map(tx => {
                                const dir = getDirection(tx);
                                return (
                                  <tr key={tx.hash}>
                                    <td>
                                      <CopyableHash
                                        value={tx.hash}
                                        truncated={formatHash(tx.hash)}
                                        href={`/chain/${currentChainId}/tx/${tx.hash}`}
                                      />
                                    </td>
                                    <td>
                                      <TypedLink
                                        to={`/chain/${currentChainId}/block/${tx.blockNumber}`}
                                        className={linkStyle}
                                      >
                                        {formatBlockNumber(tx.blockNumber)}
                                      </TypedLink>
                                    </td>
                                    <td>
                                      {tx.timestamp ? formatRelativeTime(tx.timestamp) : 'N/A'}
                                    </td>
                                    <td>
                                      <Badge variant={directionVariant[dir]} size="sm">
                                        {directionLabel[dir]}
                                      </Badge>
                                    </td>
                                    <td>
                                      <CopyableHash
                                        value={tx.fromAddress}
                                        truncated={cellText(tx.fromAddress)}
                                        href={`/chain/${currentChainId}/address/${tx.fromAddress}`}
                                      />
                                    </td>
                                    <td>
                                      <CopyableHash
                                        value={tx.toAddress}
                                        truncated={cellText(tx.toAddress)}
                                        href={`/chain/${currentChainId}/address/${tx.toAddress}`}
                                      />
                                    </td>
                                    <td className={valueCell}>{formatTxValue(tx.value)}</td>
                                    <td>
                                      <TxStatusBadge
                                        status={tx.status}
                                        hasBlock={tx.blockNumber !== undefined}
                                      />
                                    </td>
                                  </tr>
                                );
                              })}
                              {/* Page slid past the data (total > 0 but this page
                            is empty — e.g. a widened search shrank the
                            discovered set): never read as "no history". */}
                              {transactions.length === 0 && (
                                <tr>
                                  <td className={emptyPageCell} colSpan={8}>
                                    No transactions on this page
                                  </td>
                                </tr>
                              )}
                            </tbody>
                          </DataTable>
                          <Pagination
                            page={txPage}
                            pageInfo={`Page ${txPage} of ${txTotalPages} • ${txCountPhrase}`}
                            hasPrev={txPage > 1}
                            hasNext={txPage < txTotalPages}
                            onPrev={() => setTxPage(txPage - 1)}
                            onNext={() => setTxPage(txPage + 1)}
                          />
                        </>
                      )}
                    </>
                  )}
                </CardContent>
              </Card>
            </div>
          </>
        )}
      </PageContainer>
    </>
  );
}
