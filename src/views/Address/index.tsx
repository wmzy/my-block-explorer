import { useEffect, useState } from 'react';
import { cx } from '@linaria/core';
import { TypedLink, useMatched, useSearch, useSetSearch } from '@native-router/react';
import { Alert } from 'haze-ui';
import { getChainInfo, getChainSymbol } from '@/config/chains';
import { parseChainIdParam } from '@/util/chainParam';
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
import { IndexSourceControl } from '@/views/Address/IndexSourceControl';
import { DeepScan } from '@/views/Address/DeepScan';
import { scanJobFromTxPayload } from '@/services/addressScan';
import { isBackendUnreachable } from '@/util/http';
import { getApiBase } from '@/util/apiBase';
import { ownResult } from '@/util/useQuery';
import { useAddressLabel } from '@/services/labels';
import {
  clearAddressTransactionsCache,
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
import { chainPageInfo, chainRedirect } from '@/views/chainNav';
import { UnsupportedChainPage } from '@/views/UnsupportedChainPage';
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
import { EnsAvatar } from '@/components/ui/EnsAvatar';
import type { PhishingFlag } from '@/types/metadata';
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
  addressTitleGroup,
  addressTitleRow,
  coverageBadgeRow,
  ensHeaderRow,
  headerRow,
  phishingWarning,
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

export { InvalidAddressError };
export { SummaryStatsRow };
export { resetBlockTimestampCacheForTests } from '@/views/Address/addressView/blockTimestampCache';

type TxRecord = {
  hash: string;
  blockNumber: string;
  fromAddress: string;
  toAddress: string;
  value: string;
  status: number | null;
  timestamp?: string;
  selector?: string | null;
};

type AddressTxPage = {
  transactions: TxRecord[];
  total: number;
  coverage?: 'complete' | 'partial' | 'none';
  reason?: 'no-transactions' | 'no-outgoing-transactions' | 'zero-balance' | 'search-failed';
  searchWindowBlocks?: number;
  source?: { kind: 'indexer'; host: string };
  indexerFallback?: { host: string };
};

const activityTabs: ReadonlyArray<{ id: ActivityTabId; label: string }> = [
  { id: 'transactions', label: 'Transactions' },
  { id: 'transfers', label: 'Token Transfers' },
  { id: 'internal', label: 'Internal Txns' },
];

function phishingWarningText(phishing: PhishingFlag): string {
  const source =
    phishing.sourceChainId === 1
      ? 'Ethereum Mainnet'
      : (getChainInfo(phishing.sourceChainId)?.name ?? `chain ${phishing.sourceChainId}`);
  const tag = phishing.tag.trim() === '' ? 'unnamed tag' : phishing.tag.trim();
  const labels = phishing.labels.trim();
  const detail = labels === '' ? tag : `${tag} (${labels})`;
  return `Known phishing address — flagged by the Forta phishing dataset (${source}): ${detail}. Do not send funds to this address.`;
}

export default function Address() {
  const { params, router } = useMatched();

  const currentChainId = parseChainIdParam(params.chainId) ?? 0;
  const chainInfo = getChainInfo(currentChainId);
  const address = params.address ?? '';
  const addressValidity = checkAddressValidity(address);

  const infoQuery = useAddressInfo(currentChainId, address);
  const realTimeQuery = useRealTimeAddressData(currentChainId, address);
  const realTimeData = ownResult(realTimeQuery.data, { chainId: currentChainId });
  const codeQuery = useContractCode(currentChainId, address);

  const ensQuery = useEnsName(address, currentChainId);
  const ensName = ensQuery.data;

  const labelCoverageQuery = useAddressLabel(currentChainId, address);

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

  const [txFilterBarOpen, setTxFilterBarOpen] = useState(txUrlFilterParamCount > 0);
  useEffect(() => {
    if (txUrlFilterParamCount > 0) setTxFilterBarOpen(true);
  }, [txUrlFilterParamCount]);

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

  const activityTab = effectiveActivityTab(tabParam, ttPageParam);
  const [transfersRefreshSignal, setTransfersRefreshSignal] = useState(0);
  const [transfersRefreshing, setTransfersRefreshing] = useState(false);
  const [internalRefreshSignal, setInternalRefreshSignal] = useState(0);
  const [internalRefreshing, setInternalRefreshing] = useState(false);
  const selectActivityTab = (tab: ActivityTabId) => {
    void setSearch(prev => ({ ...prev, tab }));
    setTransfersRefreshing(false);
    setInternalRefreshing(false);
  };

  const txSearchWindow = txWindowParam;
  const txLimit = 10;
  const txScanActive = activityTab !== 'transfers';
  const txQuery = useAddressTransactions(
    txScanActive ? currentChainId : 0,
    address,
    txLimit,
    (txPage - 1) * txLimit,
    txSearchWindow,
    txFilters,
  );

  const txData = txQuery.data as AddressTxPage | undefined;
  const txTotal = txData?.total ?? 0;
  const txTotalPages = Math.max(1, Math.ceil(txTotal / txLimit));

  const { balanceHistoryPage, summaryStatsRows } = useSummaryStatsRows(
    currentChainId,
    address,
    txSearchWindow,
  );

  const txExportHref = `${getApiBase()}/api/chains/${currentChainId}/addresses/${address}/transactions/export${
    txSearchWindow !== undefined ? `?window=${txSearchWindow}` : ''
  }`;
  const txExportDisabledReason = txQuery.loading
    ? 'Waiting for the transaction list to settle…'
    : txQuery.error !== undefined
      ? 'The transaction list failed — export follows the list'
      : getApiBase() === ''
        ? 'Backend not connected — export unavailable'
        : undefined;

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

  const persistent: AddressInfoResponse['address'] | undefined = ownResult(infoQuery.data, {
    chainId: currentChainId,
  })?.address;
  const code = codeQuery.data;

  const addressType = classifyAddressType({
    persistentType: infoQuery.error === undefined ? persistent?.isContract : undefined,
    rpcCode: code,
  });
  const rpcClassifiesContract = codeVerdict(code) !== 'eoa';
  const showsContractLink = persistent?.isContract === true || rpcClassifiesContract;

  const tokenOverviewReads = useTokenOverview(currentChainId, address, addressType === 'contract');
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

  const persistentOffline = isBackendUnreachable(infoQuery.error);
  const tokenDecimals = tokenClassification?.decimals ?? null;

  const { knownTokensPresent, holdingsScanning, nftHoldingsPresent } = useSectionPresence({
    currentChainId,
    address,
    holdingsTransfers,
    classifyShared,
    holdingsQuery,
  });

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

  const formatBlockNumber = formatDecimalString;

  const formatTxValue = (value: string) => {
    const symbol = getChainSymbol(currentChainId);
    try {
      const decimals = chainInfo?.nativeCurrency.decimals ?? 18;
      return formatNativeDisplay(BigInt(value), decimals, { symbol, fraction: 'round4' });
    } catch {
      return value;
    }
  };

  const handleChainChange = (newChainId: number) =>
    chainRedirect(router, newChainId, `/address/${address}`, { replace: true });

  const handleRetryPage = () => {
    if (infoQuery.error !== undefined) void infoQuery.refetch();
    if (codeQuery.error !== undefined) void codeQuery.refetch();
    if (realTimeQuery.error !== undefined) void realTimeQuery.refetch();
  };

  const isInitialLoading =
    infoQuery.loading && realTimeQuery.loading && !infoQuery.data && !realTimeData;

  if (!chainInfo) {
    return (
      <UnsupportedChainPage chainId={currentChainId} onChainChange={handleChainChange} />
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

  if (!addressValidity.valid) {
    return (
      <>
        <TopNavigation currentChainId={currentChainId} onChainChange={handleChainChange} />
        <PageContainer>
          <PageHeader
            title="Address Details"
            chainInfo={chainPageInfo(currentChainId)}
          />
          <InvalidAddressError address={address} chainId={currentChainId} />
        </PageContainer>
      </>
    );
  }

  const transactions = txData?.transactions ?? [];

  const txRowSelectorOptions = distinctRowSelectors(transactions);

  const txCoverage = txData?.coverage;
  const txReason = txData?.reason;
  const txSearchWindowBlocks = txData?.searchWindowBlocks;
  const searchWindowLabel =
    txSearchWindowBlocks !== undefined
      ? `within the last ${formatNumber(txSearchWindowBlocks)} blocks`
      : 'within a capped block window';
  const externalToolLinks = getExternalToolLinks(currentChainId, address);

  const searchWindowAtCap =
    txSearchWindowBlocks !== undefined && txSearchWindowBlocks >= MAX_WINDOW_BLOCKS;
  const nextSearchWindow =
    txSearchWindowBlocks !== undefined
      ? Math.min(txSearchWindowBlocks * 4, MAX_WINDOW_BLOCKS)
      : MAX_WINDOW_BLOCKS;

  const txCountPhrase = hasTxFilters
    ? `${formatNumber(txTotal)} matching discovered transactions`
    : txCoverage === 'complete'
      ? `${formatNumber(txTotal)} transactions`
      : `At least ${formatNumber(txTotal)} transactions discovered`;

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
      deepScanCoverage: scanJobFromTxPayload(txData)?.coverage,
      sourceHost: txData?.source?.host,
      indexerFallbackHost: txData?.indexerFallback?.host,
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
          <div className={addressTitleGroup}>
            {ensName && <EnsAvatar name={ensName} />}
            <PageHeader
              title={ensName ?? 'Address Details'}
              chainInfo={chainPageInfo(currentChainId)}
              className={addressHeaderStyle}
            />
          </div>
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

        <CoverageBadge
          level={addressCoverage.level}
          label={addressCoverage.label}
          detail={addressCoverage.detail}
          className={coverageBadgeRow}
        />

        {persistent?.phishing !== undefined && (
          <div className={phishingWarning} data-testid="phishing-warning">
            <Alert variant="danger">{phishingWarningText(persistent.phishing)}</Alert>
          </div>
        )}

        {isInitialLoading && <LoadingState message="Loading address information..." />}

        {hasError && !isInitialLoading && (
          <ErrorState message={`Error: ${errorMessage}`} onRetry={handleRetryPage} />
        )}

        {!isInitialLoading && (
          <>
            {sectionAnchors.length > 0 && <SectionAnchorNav anchors={sectionAnchors} />}
            {persistentOffline && (
              <div className={offlineNotice} role="status">
                <Alert variant="warning">
                  Indexed address details are unavailable — the explorer&apos;s indexing backend is
                  not connected; balance, nonce and the type classification below still come from
                  the live chain RPC (per-source detail in the coverage badge above).
                </Alert>
              </div>
            )}
            <div id={OVERVIEW_ANCHOR_ID} className={anchorTarget}>
              <Card>
                <CardHeader>
                  <CardTitle>Overview</CardTitle>
                </CardHeader>
                <CardContent>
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

                    <InfoItem label="Token Holdings (discovered)">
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

                    {knownTokensPresent ? (
                      <div id={KNOWN_TOKENS_ANCHOR_ID} className={anchorGridRow}>
                        <KnownTokens chainId={currentChainId} address={address} />
                      </div>
                    ) : (
                      <KnownTokens chainId={currentChainId} address={address} />
                    )}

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
                          {addressType === 'delegated-eoa'
                            ? 'Read via delegate →'
                            : 'View Contract Details →'}
                        </TypedLink>
                      </InfoItem>
                    )}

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
                          {persistent.proxyType === 'eip7702'
                            ? 'EIP-7702 Delegated Account'
                            : persistent.proxyType ?? 'Standard Proxy'}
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

            <CrossChainStrip chainId={currentChainId} address={address} />

            <div id={APPROVALS_ANCHOR_ID} className={anchorTarget}>
              <ApprovalSection chainId={currentChainId} address={address} />
            </div>

            <BalanceHistory
              className={tokenOverviewCard}
              chainId={currentChainId}
              address={address}
              currentBalance={realTimeData ? BigInt(realTimeData.balanceWei) : null}
              searchWindow={txSearchWindow}
            />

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
                      isContract={addressType === 'contract'}
                      refreshSignal={transfersRefreshSignal}
                      onRefreshed={() => setTransfersRefreshing(false)}
                    />
                  ) : activityTab === 'internal' ? (
                    <InternalTxns
                      chainId={currentChainId}
                      address={address}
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
                      <p className={tokenNotice}>
                        This list covers external transactions only — internal transfers are traced
                        in the Internal Txns tab, token transfers in the Token Transfers tab.
                      </p>
                      <IndexSourceControl
                        chainId={currentChainId}
                        address={address}
                        onChanged={() => {
                          clearAddressTransactionsCache();
                          void txQuery.refetch();
                        }}
                      />
                      {txQuery.data?.source !== undefined && (
                        <p className={holdingsHint}>
                          Indexed by {txQuery.data.source.host} — an external source, not the local
                          RPC scan. Coverage is partial: the provider&apos;s completeness cannot be
                          verified here.
                        </p>
                      )}
                      {txQuery.data?.indexerFallback !== undefined && (
                        <div data-testid="indexer-fallback-banner">
                          <Alert variant="warning">
                            External index source {txQuery.data.indexerFallback.host} failed —
                            showing heuristic RPC results instead.
                          </Alert>
                        </div>
                      )}

                      <TxFilterBar
                        open={txFilterBarOpen}
                        onToggle={() => setTxFilterBarOpen(prev => !prev)}
                        values={txUrlFilterValues}
                        urlParamCount={txUrlFilterParamCount}
                        onApply={applyTxFilters}
                        onClear={clearTxFilters}
                        selectorOptions={txRowSelectorOptions}
                      />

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

                      {!txQuery.loading &&
                        !txQuery.error &&
                        txQuery.data?.source === undefined &&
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
                            <Button
                              variant="secondary"
                              size="sm"
                              disabled={searchWindowAtCap}
                              title={searchWindowAtCap ? 'maximum RPC budget reached' : undefined}
                              loading={txQuery.fetching}
                              onClick={() => {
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

                      {!txQuery.loading &&
                        !txQuery.error &&
                        transactions.length === 0 &&
                        txTotal === 0 &&
                        txCoverage === 'complete' && (
                        <Alert variant="info">No transactions found</Alert>
                      )}

                      {!txQuery.loading &&
                        !txQuery.error &&
                        txQuery.data?.source !== undefined &&
                        transactions.length === 0 &&
                        txTotal === 0 &&
                        !hasTxFilters && (
                        <Alert variant="info">
                          No transactions reported by {txQuery.data.source.host}.
                        </Alert>
                      )}

                      {!txQuery.loading &&
                        !txQuery.error &&
                        txQuery.data?.source === undefined &&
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
