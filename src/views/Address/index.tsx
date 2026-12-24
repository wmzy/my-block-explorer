import { useEffect, useState } from 'react';
import { cx } from '@linaria/core';
import { TypedLink, useMatched, useSearch, useSetSearch } from '@native-router/react';
import { Alert } from 'haze-ui';
import { t, useLocale } from '@/i18n';
import { richMessage } from '@/i18n/rich';
import type { MessageKey } from '@/i18n/catalog/en';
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

const activityTabs: ReadonlyArray<{ id: ActivityTabId; labelKey: MessageKey }> = [
  { id: 'transactions', labelKey: 'address.tab.transactions' },
  { id: 'transfers', labelKey: 'address.tab.transfers' },
  { id: 'internal', labelKey: 'address.tab.internal' },
];

function phishingWarningText(phishing: PhishingFlag): string {
  const source =
    phishing.sourceChainId === 1
      ? 'Ethereum Mainnet'
      : (getChainInfo(phishing.sourceChainId)?.name ??
        t('address.phishing.chainFallback', { chainId: phishing.sourceChainId }));
  const tag =
    phishing.tag.trim() === '' ? t('address.phishing.unnamedTag') : phishing.tag.trim();
  const labels = phishing.labels.trim();
  const detail =
    labels === '' ? tag : t('address.phishing.detailWithLabels', { tag, labels });
  return t('address.phishing.warning', { source, detail });
}

export default function Address() {
  useLocale();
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
    ? t('address.export.waiting')
    : txQuery.error !== undefined
      ? t('address.export.listFailed')
      : getApiBase() === ''
        ? t('address.export.noBackend')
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

  const getDirection = (tx: TxRecord) => {
    const lowerAddr = address?.toLowerCase();
    const from = tx.fromAddress?.toLowerCase();
    const to = tx.toAddress?.toLowerCase();
    if (from === lowerAddr && to === lowerAddr) return 'self';
    if (to === lowerAddr) return 'in';
    return 'out';
  };

  const directionVariant = { in: 'success', out: 'error', self: 'info' } as const;
  const directionLabel = {
    in: t('address.tx.direction.in'),
    out: t('address.tx.direction.out'),
    self: t('address.tx.direction.self'),
  } as const;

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
          <ErrorState message={t('address.error.invalidAddress')} />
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
            title={t('address.title')}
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
      ? t('address.window.lastBlocks', { count: formatNumber(txSearchWindowBlocks) })
      : t('address.window.capped');
  const externalToolLinks = getExternalToolLinks(currentChainId, address);

  const searchWindowAtCap =
    txSearchWindowBlocks !== undefined && txSearchWindowBlocks >= MAX_WINDOW_BLOCKS;
  const nextSearchWindow =
    txSearchWindowBlocks !== undefined
      ? Math.min(txSearchWindowBlocks * 4, MAX_WINDOW_BLOCKS)
      : MAX_WINDOW_BLOCKS;

  const txCountPhrase = hasTxFilters
    ? t('address.tx.count.matching', { count: formatNumber(txTotal) })
    : txCoverage === 'complete'
      ? t('address.tx.count.complete', { count: formatNumber(txTotal) })
      : t('address.tx.count.discovered', { count: formatNumber(txTotal) });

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
              title={ensName ?? t('address.title')}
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

        {isInitialLoading && <LoadingState message={t('address.loading')} />}

        {hasError && !isInitialLoading && (
          <ErrorState
            message={t('address.error.prefix', { message: hasError.message })}
            onRetry={handleRetryPage}
          />
        )}

        {!isInitialLoading && (
          <>
            {sectionAnchors.length > 0 && <SectionAnchorNav anchors={sectionAnchors} />}
            {persistentOffline && (
              <div className={offlineNotice} role="status">
                <Alert variant="warning">{t('address.notice.indexedOffline')}</Alert>
              </div>
            )}
            <div id={OVERVIEW_ANCHOR_ID} className={anchorTarget}>
              <Card>
                <CardHeader>
                  <CardTitle>{t('address.section.overview')}</CardTitle>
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
                    <InfoItem label={t('address.field.address')}>{address}</InfoItem>

                    <InfoItem label={t('address.field.label')}>
                      <AddressLabelRow chainId={currentChainId} address={address} />
                    </InfoItem>

                    <InfoItem label={t('address.field.balance')}>
                      {realTimeData
                        ? `${realTimeData.balance} ${getChainSymbol(currentChainId)}`
                        : realTimeQuery.loading
                          ? t('address.value.loading')
                          : realTimeQuery.error
                            ? t('address.balance.error')
                            : t('address.value.na')}
                    </InfoItem>

                    <InfoItem label={t('address.field.tokenHoldings')}>
                      <div id={TOKEN_HOLDINGS_ANCHOR_ID} className={anchorTarget}>
                        {!transfersScanned ? (
                          <>
                            <span className={holdingsHint}>{t('address.holdings.notScanned')}</span>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => selectActivityTab('transfers')}
                            >
                              {t('address.action.scanTokenTransfers')}
                            </Button>
                          </>
                        ) : holdingsQuery.loading && !holdingsQuery.data ? (
                          t('address.holdings.scanning')
                        ) : holdingsQuery.error ? (
                          t('address.holdings.scanFailed')
                        ) : holdings.length === 0 ? (
                          t('address.holdings.empty')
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
                                {richMessage('address.holdings.estimatedValue', {
                                  value: (
                                    <UsdValue
                                      usd={holdingsUsdEstimate.totalUsd}
                                      price={{
                                        usd: holdingsUsdEstimate.totalUsd,
                                        fetchedAt: holdingsUsdEstimate.fetchedAt,
                                      }}
                                    />
                                  ),
                                })}
                              </p>
                            )}
                            <p className={holdingsCaveat}>
                              {holdingsUsdEstimate !== null &&
                                holdingsUsdEstimate.pricedTokens < holdingsUsdEstimate.erc20Tokens
                                ? t('address.holdings.caveatPriced')
                                : t('address.holdings.caveat')}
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

                    <InfoItem label={t('address.field.outgoingNonce')}>
                      {realTimeData ? (
                        <>
                          {formatNumber(realTimeData.transactionCount)}
                          <button
                            type="button"
                            className={nonceHint}
                            title={t('address.nonce.hintTitle')}
                            aria-label={t('address.nonce.hintAria')}
                            onClick={() => selectActivityTab('transactions')}
                          >
                            ⓘ
                          </button>
                        </>
                      ) : realTimeQuery.loading ? (
                        t('address.value.loading')
                      ) : realTimeQuery.error ? (
                        t('address.nonce.error')
                      ) : (
                        t('address.value.na')
                      )}
                    </InfoItem>

                    <InfoItem label={t('address.field.type')}>
                      {addressType === 'delegated-eoa' ? (
                        <span
                          title={t('address.type.delegatedTitle', {
                            target: delegationTarget(code) ?? t('address.type.delegateFallback'),
                          })}
                        >
                          {t('address.type.delegated')}
                        </span>
                      ) : addressType === 'contract' ? (
                        t('address.type.contract')
                      ) : addressType === 'eoa' ? (
                        t('address.type.eoa')
                      ) : infoQuery.loading || codeQuery.loading ? (
                        t('address.value.loading')
                      ) : (
                        t('address.type.unknown')
                      )}
                    </InfoItem>

                    {persistent?.isContract && persistent.contractName && (
                      <InfoItem label={t('address.field.contractName')}>
                        {persistent.contractName}
                      </InfoItem>
                    )}

                    {persistent?.isContract && persistent.verificationStatus && (
                      <InfoItem label={t('address.field.verificationStatus')}>
                        {persistent.verificationStatus === 'verified' &&
                          t('address.verification.verified')}
                        {persistent.verificationStatus === 'partial' &&
                          t('address.verification.partial')}
                        {persistent.verificationStatus === 'unverified' &&
                          t('address.verification.unverified')}
                      </InfoItem>
                    )}

                    {showsContractLink && (
                      <InfoItem label={t('address.field.contract')}>
                        <TypedLink
                          to={`/chain/${currentChainId}/contract/${address}`}
                          className={linkStyle}
                        >
                          {addressType === 'delegated-eoa'
                            ? t('address.link.readViaDelegate')
                            : t('address.link.viewContract')}
                        </TypedLink>
                      </InfoItem>
                    )}

                    {tokenClassification !== null && (
                      <InfoItem label={t('address.field.token')}>
                        <TypedLink
                          to={`/chain/${currentChainId}/token/${address}`}
                          className={linkStyle}
                        >
                          {t('address.link.viewToken')}
                        </TypedLink>
                      </InfoItem>
                    )}

                    {persistent?.contractCreationBlock && (
                      <InfoItem label={t('address.field.createdAtBlock')}>
                        {formatNumber(persistent.contractCreationBlock)}
                      </InfoItem>
                    )}

                    {persistent?.contractCreator && (
                      <InfoItem label={t('address.field.contractCreator')}>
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
                        <InfoItem label={t('address.field.proxyType')}>
                          {persistent.proxyType === 'eip7702'
                            ? t('address.proxy.eip7702')
                            : (persistent.proxyType ?? t('address.proxy.standard'))}
                        </InfoItem>
                        {persistent.implementationAddress && (
                          <InfoItem label={t('address.field.implementation')}>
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
                      <InfoItem label={t('address.field.latestBlock')}>
                        {formatNumber(realTimeData.latestBlock)}
                      </InfoItem>
                    )}

                    {realTimeData && (
                      <InfoItem label={t('address.field.lastUpdated')}>
                        {t('address.lastUpdated.value', {
                          time: formatRelativeTime(realTimeData.lastUpdatedAt),
                        })}
                      </InfoItem>
                    )}

                    <InfoItem label={t('address.field.externalTools')}>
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
                    <CardTitle>{t('address.tokenOverview.title')}</CardTitle>
                    <TokenStandardBadge
                      isErc20={tokenClassification.isErc20}
                      className={tokenBadgeStyle}
                    />
                    <TypedLink
                      to={`/chain/${currentChainId}/token/${address}`}
                      className={linkStyle}
                    >
                      {t('address.link.viewTokenPage')}
                    </TypedLink>
                  </div>
                </CardHeader>
                <CardContent>
                  <TokenFactsRows
                    classification={tokenClassification}
                    supplyNote={
                      <span className={holdingsMuted}> {t('ui.token.rawUnitsNote')}</span>
                    }
                  >
                    {tokenIsErc20 && tokenHolders !== null && (
                      <InfoItem label={t('address.field.topHolders')}>
                        {!transfersScanned ? (
                          <>
                            <span className={holdingsHint}>{t('address.holders.notScanned')}</span>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => selectActivityTab('transfers')}
                            >
                              {t('address.action.scanTokenTransfers')}
                            </Button>
                          </>
                        ) : tokenHoldersQuery.loading && !tokenHoldersData ? (
                          t('address.holdings.scanning')
                        ) : tokenHoldersQuery.error ? (
                          t('address.holdings.scanFailed')
                        ) : tokenHolders.holders.length === 0 ? (
                          t('address.holders.empty')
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
                                {t('address.holders.excluded', {
                                  count: formatNumber(tokenHolders.excludedTransfers),
                                })}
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
                    <div
                      className={segmentedTabs}
                      role="group"
                      aria-label={t('address.activity.groupLabel')}
                    >
                      {activityTabs.map(tab => (
                        <button
                          key={tab.id}
                          type="button"
                          className={tabButton}
                          aria-pressed={activityTab === tab.id}
                          onClick={() => selectActivityTab(tab.id)}
                        >
                          {t(tab.labelKey)}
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
                        title={txExportDisabledReason ?? t('address.export.title')}
                        data-testid="tx-export-csv"
                      >
                        {t('address.action.exportCsv')}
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
                      {t('address.action.refresh')}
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
                      <p className={tokenNotice}>{t('address.tx.externalOnlyNote')}</p>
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
                          {t('address.tx.indexedBy', { host: txQuery.data.source.host })}
                        </p>
                      )}
                      {txQuery.data?.indexerFallback !== undefined && (
                        <div data-testid="indexer-fallback-banner">
                          <Alert variant="warning">
                            {t('address.tx.indexerFallback', {
                              host: txQuery.data.indexerFallback.host,
                            })}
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
                        <LoadingState message={t('address.tx.scanning')} />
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
                          <Alert variant="danger">{t('address.tx.searchFailed')}</Alert>
                          <div className={bannerLinks}>
                            <Button
                              variant="secondary"
                              size="sm"
                              loading={txQuery.fetching}
                              onClick={() => {
                                void txQuery.refetch();
                              }}
                            >
                              {t('address.action.retrySearch')}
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
                              ? t('address.tx.zeroBalance.tail', {
                                  head: t('address.tx.zeroBalance.known', {
                                    count: formatNumber(realTimeData.transactionCount),
                                  }),
                                })
                              : t('address.tx.zeroBalance.tail', {
                                  head: t('address.tx.zeroBalance.unknown'),
                                })}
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
                          <Alert variant="warning">{t('address.tx.noOutgoing')}</Alert>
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
                            {t('address.tx.partialHistory', { window: searchWindowLabel })}
                          </Alert>
                          <div className={bannerLinks}>
                            <ExternalLinks links={externalToolLinks} />
                            <Button
                              variant="secondary"
                              size="sm"
                              disabled={searchWindowAtCap}
                              title={
                                searchWindowAtCap ? t('address.tx.searchDeeperCapTitle') : undefined
                              }
                              loading={txQuery.fetching}
                              onClick={() => {
                                void setSearch(prev => ({
                                  ...prev,
                                  window: String(nextSearchWindow),
                                }));
                              }}
                            >
                              {t('address.action.searchDeeper')}
                            </Button>
                          </div>
                        </>
                      )}

                      {!txQuery.loading &&
                        !txQuery.error &&
                        transactions.length === 0 &&
                        txTotal === 0 &&
                        txCoverage === 'complete' && (
                        <Alert variant="info">{t('address.tx.emptyComplete')}</Alert>
                      )}

                      {!txQuery.loading &&
                        !txQuery.error &&
                        txQuery.data?.source !== undefined &&
                        transactions.length === 0 &&
                        txTotal === 0 &&
                        !hasTxFilters && (
                        <Alert variant="info">
                          {t('address.tx.emptyIndexed', { host: txQuery.data.source.host })}
                        </Alert>
                      )}

                      {!txQuery.loading &&
                        !txQuery.error &&
                        txQuery.data?.source === undefined &&
                        transactions.length === 0 &&
                        txTotal === 0 &&
                        txCoverage === undefined && (
                        <>
                          <Alert variant="warning">{t('address.tx.sourceUnknown')}</Alert>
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
                          <Alert variant="info">{t('address.tx.filterEmpty')}</Alert>
                        </div>
                      )}

                      {(transactions.length > 0 || txTotal > 0) && (
                        <>
                          <DataTable>
                            <thead>
                              <tr>
                                <th>{t('address.tx.col.txnHash')}</th>
                                <th>{t('address.tx.col.block')}</th>
                                <th>{t('address.tx.col.age')}</th>
                                <th>{t('address.tx.col.direction')}</th>
                                <th>{t('address.tx.col.from')}</th>
                                <th>{t('address.tx.col.to')}</th>
                                <th>{t('address.tx.col.value')}</th>
                                <th>{t('address.tx.col.status')}</th>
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
                                      {tx.timestamp
                                        ? formatRelativeTime(tx.timestamp)
                                        : t('address.value.na')}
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
                                    {t('address.tx.pageEmpty')}
                                  </td>
                                </tr>
                              )}
                            </tbody>
                          </DataTable>
                          <Pagination
                            page={txPage}
                            pageInfo={t('address.tx.pageInfo', {
                              page: txPage,
                              total: txTotalPages,
                              phrase: txCountPhrase,
                            })}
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
