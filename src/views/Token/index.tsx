import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { css, cx } from '@linaria/core';
import { TypedLink, useMatched, useSearch } from '@native-router/react';
import { getAddress } from 'viem';

import TopNavigation from '@/components/TopNavigation';
import { chainPageInfo, chainRedirect } from '@/views/chainNav';
import { UnsupportedChainPage } from '@/views/UnsupportedChainPage';
import { PageContainer, PageHeader } from '@/components/ui/PageLayout';
import { PageCoverageBadge } from '@/views/PageCoverageBadge';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/Card';
import { InfoGrid, InfoItem } from '@/components/ui/InfoGrid';
import { linkStyle, monoStyle } from '@/components/ui/DataTable';
import { NO_ON_CHAIN_CODE_CAVEAT } from '@/components/ui/wrongRouteCopy';
import { LoadingState } from '@/components/ui/LoadingState';
import { ErrorState } from '@/components/ui/ErrorState';
import { CopyableHash } from '@/components/ui/CopyableHash';
import { EnsInline } from '@/components/ui/EnsInline';
import { TokenLogo } from '@/components/ui/TokenLogo';
import { UsdValue, formatUsd } from '@/components/ui/UsdValue';
import { chartSkeletonShape, shimmerPulse } from '@/components/ui/skeleton';
import { useContractCode } from '@/services/addressRealTime';
import { useTokenOverviewProbe } from '@/services/tokenMetadata';
import {
  tokenAmountToUsd,
  usePriceHistory,
  useTokenUsdPrice,
  type PriceHistoryOk,
  type PriceHistoryWindow,
  type UsdPriceSnapshot,
} from '@/services/prices';
import { useTokenTransfers } from '@/services/tokenTransfers';
import {
  buildLineSegments,
  expandExtent,
  formatDayTick,
  frameWithPad,
  linePoints,
  lineYScaler,
  seriesExtent,
} from '@/views/Charts/chartSvg';
import { toDailyGappedSeries } from './priceHistorySeries';
import { checkAddressValidity } from '@/util/addressValidity';
import { InvalidAddressError } from '@/views/Address';
import { isEip7702Designator } from '@/views/Address/addressType';
import { addressSearchSchema } from '@/views/Address/search';
import { classifyTokenOverview } from '@/services/tokenClassification';
import { TokenFactsRows, TokenStandardBadge } from '@/components/ui/TokenOverviewFacts';
import TokenTransfers, { TRANSFER_LIMIT } from '@/views/Address/TokenTransfers';
import { getChainInfo } from '@/config/chains';
import { parseChainIdParam } from '@/util/chainParam';
import { cellText, formatNumber, formatRawUnits } from '@/util/format';
import { codeVerdict } from '@/util/address';
import { isRecord } from '@/util/isRecord';
import { useContractSource } from '@/services/contracts';
import { recordViewedToken } from '@/services/tokenDirectory';
import { scanAbiRisks, type AbiRiskFlag } from '@/util/abiRiskScan';
import { aggregateMintBurn, formatSharePct, rankHolderShares } from './tokenMath';
import { deriveNftItems } from './nftItems';
import NftGrid from './NftGrid';
import { toggledInSet } from '@/util/setMembership';

const TOP_HOLDER_COUNT = 10;

const cardMargin = css`
  margin-top: var(--haze-space-5);
`;

const headerRow = css`
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: var(--haze-space-2);

  @media (max-width: 768px) {
    flex-wrap: wrap;
  }
`;

const titleStyle = css`
  & h1 {
    overflow-wrap: anywhere;
  }
`;

const titleRow = css`
  display: flex;
  align-items: center;
  gap: var(--haze-space-3);
  min-width: 0;

  & > :last-child {
    flex: 1 1 auto;
    min-width: 0;
  }
`;

const addressRow = css`
  display: flex;
  align-items: center;
  gap: var(--haze-space-2);
  flex-wrap: wrap;
  word-break: break-all;
  margin: calc(-1 * var(--haze-space-4)) 0 var(--haze-space-2);
`;

const headerLinks = css`
  display: flex;
  gap: var(--haze-space-4);
  flex-wrap: wrap;
  margin-bottom: var(--haze-space-5);
`;

const caveat = css`
  margin: var(--haze-space-2) 0 0;
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-xs);
`;

const mutedValue = css`
  color: var(--haze-color-text-muted);
`;

const holderRankRow = css`
  display: flex;
  align-items: center;
  gap: var(--haze-space-3);
  min-width: 0;

  @media (max-width: 768px) {
    flex-wrap: wrap;
  }
`;

const rankNumber = cx(
  monoStyle,
  css`
    color: var(--haze-color-text-muted);
    min-width: 1.5em;
    text-align: right;
  `,
);

const shareTrack = css`
  flex: 1 1 120px;
  min-width: 60px;
  height: 6px;
  border-radius: 3px;
  background: var(--haze-color-primary-subtle);
  overflow: hidden;
`;

const shareFill = css`
  height: 100%;
  border-radius: 3px;
  background: var(--haze-color-primary);
`;

const shareLabel = cx(
  monoStyle,
  css`
    color: var(--haze-color-text-muted);
    min-width: 52px;
    text-align: right;
  `,
);

const holderAmount = css`
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-sm);
  margin-left: auto;
  text-align: right;
  white-space: nowrap;
`;

const nextStepLinks = css`
  display: inline-flex;
  flex-direction: column;
  gap: var(--haze-space-1);
  align-items: flex-end;

  @media (max-width: 768px) {
    align-items: flex-start;
  }
`;

const ABI_RISK_GLYPHS: Record<AbiRiskFlag['severity'], ReactNode> = {
  warning: (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
      <rect x="4.1" y="0.8" width="1.8" height="5.2" rx="0.9" fill="currentColor" />
      <circle cx="5" cy="8.5" r="1.1" fill="currentColor" />
    </svg>
  ),
  info: (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
      <circle cx="5" cy="2.1" r="1.1" fill="currentColor" />
      <rect x="4.1" y="4.1" width="1.8" height="5" rx="0.9" fill="currentColor" />
    </svg>
  ),
};

const riskChipRow = css`
  display: flex;
  flex-wrap: wrap;
  gap: var(--haze-space-2);
`;

const riskChip = css`
  display: inline-flex;
  align-items: center;
  gap: var(--haze-space-1);
  border: none;
  border-radius: var(--haze-radius-md);
  padding: 2px 10px;
  font-family: var(--haze-font-sans);
  font-size: var(--haze-text-xs);
  font-weight: var(--haze-weight-medium);
  cursor: pointer;
`;

const riskChipWarning = css`
  background: var(--haze-color-warning-subtle);
  color: var(--haze-color-warning);
`;

const riskChipInfo = css`
  background: var(--haze-color-info-subtle);
  color: var(--haze-color-info);
`;

const riskChipGlyph = css`
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
`;

const riskDetailList = css`
  margin: var(--haze-space-2) 0 0;
  padding: var(--haze-space-2) var(--haze-space-3);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-md);
  background: var(--haze-color-bg-subtle);
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-xs);
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-1);
  max-width: 72ch;
`;

const riskDetailHeading = css`
  color: var(--haze-color-text);
  font-weight: var(--haze-weight-medium);
`;

const riskEvidenceList = css`
  margin: 0;
  padding: 0;
  list-style: none;
  font-family: var(--haze-font-mono);
`;

const priceChartBox = css`
  display: block;
  width: 100%;
  height: auto;
`;

const priceLine = css`
  stroke: var(--haze-color-primary);
  stroke-width: 1.5;
  fill: none;
`;

const priceDotLatest = css`
  fill: var(--haze-color-primary);
`;

const priceDotSpot = css`
  fill: none;
  stroke: var(--haze-color-text-muted);
  stroke-width: 1.5;
`;

const priceDateRow = cx(
  monoStyle,
  css`
    display: flex;
    justify-content: space-between;
    margin-top: var(--haze-space-2);
    color: var(--haze-color-text-muted);
  `,
);

const priceFactsRow = css`
  display: flex;
  gap: var(--haze-space-5);
  flex-wrap: wrap;
  margin-top: var(--haze-space-2);
`;

const priceFact = css`
  display: inline-flex;
  flex-direction: column;
  gap: 2px;
`;

const priceFactLabel = css`
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
`;

const priceFactValue = css`
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-sm);
`;

const priceHeaderSide = css`
  display: inline-flex;
  align-items: center;
  gap: var(--haze-space-3);
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
`;

const windowToggleGroup = css`
  display: inline-flex;
  gap: var(--haze-space-1);
`;

const windowToggle = cx(
  monoStyle,
  css`
    border: 1px solid var(--haze-color-border);
    background: none;
    color: var(--haze-color-text-muted);
    padding: 1px 8px;
    cursor: pointer;
  `,
);

const windowToggleActive = css`
  color: var(--haze-color-primary);
  border-color: var(--haze-color-primary);
`;

const priceChartSkeleton = cx(
  shimmerPulse,
  chartSkeletonShape,
  css`
    height: 96px;
  `,
);

export function NotATokenContractState({
  chainId,
  address,
  reason,
}: {
  chainId: number;
  address: string;
  reason: 'no-code' | 'delegated-eoa' | 'no-token-interface';
}) {
  const explanation =
    reason === 'no-code'
      ? NO_ON_CHAIN_CODE_CAVEAT
      : reason === 'delegated-eoa'
        ? 'This address is an EIP-7702 delegated account — it borrows code from another contract but is not a token contract itself.'
        : 'A contract is deployed here, but none of the standard token probes (name, symbol, decimals, totalSupply) responded — it is not an ERC-20-style token.';
  const showsContractLink = reason === 'no-token-interface';
  return (
    <Card>
      <CardHeader>
        <CardTitle>This address is not a token contract</CardTitle>
      </CardHeader>
      <CardContent>
        <InfoGrid>
          <InfoItem label="Address">{address}</InfoItem>
          <InfoItem label="Next step">
            <span className={nextStepLinks}>
              <TypedLink to={`/chain/${chainId}/address/${address}`} className={linkStyle}>
                View as address →
              </TypedLink>
              {showsContractLink && (
                <TypedLink to={`/chain/${chainId}/contract/${address}`} className={linkStyle}>
                  View contract page →
                </TypedLink>
              )}
            </span>
          </InfoItem>
        </InfoGrid>
        <p className={caveat}>{explanation}</p>
      </CardContent>
    </Card>
  );
}

function TokenPageShell({
  chainId,
  onChainChange,
  children,
}: {
  chainId: number;
  onChainChange: (chainId: number) => void;
  children: ReactNode;
}) {
  return (
    <>
      <TopNavigation currentChainId={chainId} onChainChange={onChainChange} />
      <PageContainer>
        <PageHeader title="Token" chainInfo={chainPageInfo(chainId)} />
        {children}
      </PageContainer>
    </>
  );
}

const PRICE_CHART_WIDTH = 320;
const PRICE_CHART_HEIGHT = 96;
const PRICE_CHART_PAD = 8;

function PriceHistoryChart({
  outcome,
  spotPrice,
}: {
  outcome: PriceHistoryOk;
  spotPrice: UsdPriceSnapshot | null;
}) {
  const { points, extent, start, windowDays } = outcome;
  const series = useMemo(
    () => toDailyGappedSeries(points, start, windowDays),
    [points, start, windowDays],
  );
  const segments = useMemo(
    () => buildLineSegments(series, frameWithPad(PRICE_CHART_WIDTH, PRICE_CHART_HEIGHT, PRICE_CHART_PAD)),
    [series],
  );
  const markers = useMemo(
    () => linePoints(series, frameWithPad(PRICE_CHART_WIDTH, PRICE_CHART_HEIGHT, PRICE_CHART_PAD)),
    [series],
  );
  const lastMarker = markers.length > 0 ? markers[markers.length - 1] : undefined;
  const firstPoint = points[0];
  const lastPoint = points[points.length - 1];
  if (firstPoint === undefined || lastPoint === undefined) return null;

  const spotY =
    spotPrice !== null && lastMarker !== undefined
      ? lineYScaler(
          expandExtent(seriesExtent([series]) ?? { min: 0, max: 1 }),
          PRICE_CHART_PAD,
          PRICE_CHART_HEIGHT - 2 * PRICE_CHART_PAD,
        )(spotPrice.usd)
      : null;

  return (
    <div>
      <svg
        className={priceChartBox}
        viewBox={`0 0 ${PRICE_CHART_WIDTH} ${PRICE_CHART_HEIGHT}`}
        role="img"
        aria-label={`USD price over the last ${windowDays} days via DefiLlama — low ${formatUsd(extent.min)}, high ${formatUsd(extent.max)}, latest ${formatUsd(lastPoint.price)}`}
      >
        {segments.map((segment, index) => (
          <path key={index} className={priceLine} d={segment} />
        ))}
        {lastMarker !== undefined && (
          <circle
            className={priceDotLatest}
            cx={lastMarker.x}
            cy={lastMarker.y}
            r={2.5}
            data-testid="price-history-latest"
          >
            <title>
              {`Latest ${formatUsd(lastPoint.price)} · ${formatDayTick(lastPoint.timestamp * 1000)}`}
            </title>
          </circle>
        )}
        {spotPrice !== null && spotY !== null && lastMarker !== undefined && (
          <circle
            className={priceDotSpot}
            cx={lastMarker.x}
            cy={spotY}
            r={3.5}
            data-testid="price-history-spot"
          >
            <title>{`Live spot ${formatUsd(spotPrice.usd)}`}</title>
          </circle>
        )}
      </svg>
      <div className={priceDateRow}>
        <span>{formatDayTick(firstPoint.timestamp * 1000)}</span>
        <span>{formatDayTick(lastPoint.timestamp * 1000)}</span>
      </div>
      <div className={priceFactsRow}>
        <span className={priceFact}>
          <span className={priceFactLabel}>Low</span>
          <span className={priceFactValue}>{formatUsd(extent.min)}</span>
        </span>
        <span className={priceFact}>
          <span className={priceFactLabel}>High</span>
          <span className={priceFactValue}>{formatUsd(extent.max)}</span>
        </span>
        <span className={priceFact}>
          <span className={priceFactLabel}>Latest</span>
          <span className={priceFactValue}>{formatUsd(lastPoint.price)}</span>
        </span>
        {spotPrice !== null && (
          <span className={priceFact}>
            <span className={priceFactLabel}>Live</span>
            <span className={priceFactValue}>{formatUsd(spotPrice.usd)}</span>
          </span>
        )}
      </div>
    </div>
  );
}

function PriceHistoryCard({
  chainId,
  address,
  spotPrice,
}: {
  chainId: number;
  address: string;
  spotPrice: UsdPriceSnapshot | null | undefined;
}) {
  const [windowDays, setWindowDays] = useState<PriceHistoryWindow>(30);
  const history = usePriceHistory(chainId, address, windowDays);

  const sourceTitle =
    history?.status === 'ok' && history.confidence !== null
      ? `via DefiLlama · confidence ${(history.confidence * 100).toFixed(0)}%`
      : 'via DefiLlama';

  return (
    <Card className={cardMargin}>
      <CardHeader>
        <div className={headerRow}>
          <CardTitle>Price History</CardTitle>
          <span className={priceHeaderSide}>
            <span title={sourceTitle}>via DefiLlama</span>
            <span className={windowToggleGroup} role="group" aria-label="Price history window">
              {([30, 7] as const).map(option => (
                <button
                  key={option}
                  type="button"
                  className={cx(windowToggle, option === windowDays && windowToggleActive)}
                  aria-pressed={option === windowDays}
                  onClick={() => setWindowDays(option)}
                >
                  {option}d
                </button>
              ))}
            </span>
          </span>
        </div>
      </CardHeader>
      <CardContent>
        {history === undefined ? (
          <span
            className={priceChartSkeleton}
            data-testid="price-history-skeleton"
            aria-label="Loading price history"
          />
        ) : history.status === 'unavailable' ? (
          <p className={caveat} data-testid="price-history-unavailable">
            Price history unavailable — {history.reason}.
          </p>
        ) : (
          <PriceHistoryChart outcome={history} spotPrice={spotPrice ?? null} />
        )}
      </CardContent>
    </Card>
  );
}

function AbiRiskScanCard({ flags }: { flags: readonly AbiRiskFlag[] }) {
  const [openIds, setOpenIds] = useState<ReadonlySet<string>>(() => new Set());
  const toggle = (id: string) => {
    setOpenIds(prev => toggledInSet(prev, id));
  };

  return (
    <Card className={cardMargin}>
      <CardHeader>
        <CardTitle>Contract functions (risk scan)</CardTitle>
      </CardHeader>
      <CardContent>
        {flags.length === 0 ? (
          <p className={caveat}>
            No mint, pause, blacklist, upgrade, ownership or fee-control functions found in the
            verified ABI.
          </p>
        ) : (
          <div className={riskChipRow}>
            {flags.map(flag => (
              <button
                key={flag.id}
                type="button"
                className={cx(
                  riskChip,
                  flag.severity === 'warning' ? riskChipWarning : riskChipInfo,
                )}
                aria-expanded={openIds.has(flag.id)}
                data-testid={`abi-risk-flag-${flag.id}`}
                data-severity={flag.severity}
                onClick={() => toggle(flag.id)}
              >
                <span className={riskChipGlyph} aria-hidden="true">
                  {ABI_RISK_GLYPHS[flag.severity]}
                </span>
                {flag.label}
              </button>
            ))}
          </div>
        )}
        {flags
          .filter(flag => openIds.has(flag.id))
          .map(flag => (
            <div
              key={flag.id}
              className={riskDetailList}
              data-testid={`abi-risk-detail-${flag.id}`}
            >
              <span className={riskDetailHeading}>{flag.label}</span>
              <span> {flag.detail}</span>
              <ul className={riskEvidenceList}>
                {flag.evidence.map(signature => (
                  <li key={signature}>{signature}</li>
                ))}
              </ul>
            </div>
          ))}
        <p className={caveat}>
          Static scan of the verified ABI — function presence, not an audit; presence ≠ reachable.
        </p>
      </CardContent>
    </Card>
  );
}

export default function TokenPage() {
  const { params, router } = useMatched();

  const currentChainId = parseChainIdParam(params.chainId) ?? 0;
  const chainInfo = getChainInfo(currentChainId);
  const address = params.address ?? '';
  const validity = checkAddressValidity(address);

  const codeQuery = useContractCode(
    validity.valid && chainInfo !== null ? currentChainId : 0,
    address,
  );
  const code = codeQuery.data;
  const hasCode = codeVerdict(code) !== 'eoa';
  const delegatedEoa = isEip7702Designator(code);

  const probe = useTokenOverviewProbe(
    currentChainId,
    address,
    validity.valid && chainInfo !== null && hasCode && !delegatedEoa,
  );
  const tokenPrice = useTokenUsdPrice(currentChainId, address);
  const classification = classifyTokenOverview(probe.reads);
  const isToken = classification !== null;
  const isErc20 = classification?.isErc20 === true;

  const readsSymbol = classification?.symbol ?? null;
  const readsName = classification?.name ?? null;
  useEffect(() => {
    if (!isToken || !validity.valid || chainInfo === null) return;
    recordViewedToken(currentChainId, address, {
      symbol: readsSymbol ?? undefined,
      name: readsName ?? undefined,
    });
  }, [currentChainId, address, validity.valid, chainInfo, isToken, readsSymbol, readsName]);

  const { ttWindow: ttWindowParam } = useSearch(addressSearchSchema);

  const holdersQuery = useTokenTransfers(
    isToken ? currentChainId : 0,
    address,
    '0',
    TRANSFER_LIMIT,
    ttWindowParam,
    'token',
  );
  const holdersData =
    holdersQuery.data !== undefined &&
    (holdersQuery.data.mode === undefined || holdersQuery.data.mode === 'token')
      ? holdersQuery.data
      : undefined;
  const scanRows = useMemo(() => holdersData?.transfers ?? [], [holdersData]);

  const holders = useMemo(
    () => (isToken ? rankHolderShares(scanRows, address, isErc20, TOP_HOLDER_COUNT) : null),
    [isToken, scanRows, address, isErc20],
  );
  const mintBurn = useMemo(
    () => (isToken ? aggregateMintBurn(scanRows, address, isErc20) : null),
    [isToken, scanRows, address, isErc20],
  );

  const nftItems = useMemo(
    () => (isErc20 ? [] : deriveNftItems(scanRows, address)),
    [isErc20, scanRows, address],
  );

  const sourceQuery = useContractSource(isToken ? currentChainId : 0, address);

  const verifiedAbi = useMemo(() => {
    if (!isToken) return null;
    const envelope: unknown = sourceQuery.data;
    if (!isRecord(envelope)) return null;
    const source = envelope.contractSource;
    if (!isRecord(source)) return null;
    const impl = isRecord(source.implementationContract) ? source.implementationContract : null;
    if (impl !== null && impl.verificationStatus === 'verified' && typeof impl.abi === 'string') {
      return impl.abi;
    }
    return source.verificationStatus === 'verified' && typeof source.abi === 'string'
      ? source.abi
      : null;
  }, [isToken, sourceQuery.data]);

  const riskFlags = useMemo(
    () => (verifiedAbi !== null ? scanAbiRisks(verifiedAbi) : null),
    [verifiedAbi],
  );

  const handleChainChange = (newChainId: number) =>
    chainRedirect(router, newChainId, `/token/${address}`, { replace: true });

  if (chainInfo === null) {
    return (
      <UnsupportedChainPage chainId={currentChainId} onChainChange={handleChainChange} />
    );
  }

  if (!validity.valid) {
    return (
      <TokenPageShell
        chainId={currentChainId}
        onChainChange={handleChainChange}
      >
        <InvalidAddressError address={address} chainId={currentChainId} />
      </TokenPageShell>
    );
  }

  if (code === undefined) {
    return (
      <TokenPageShell
        chainId={currentChainId}
        onChainChange={handleChainChange}
      >
        {codeQuery.error !== undefined ? (
          <ErrorState
            message={`Could not read on-chain code for this address: ${codeQuery.error.message}`}
            onRetry={() => void codeQuery.refetch()}
          />
        ) : (
          <LoadingState message="Checking token contract..." />
        )}
      </TokenPageShell>
    );
  }

  if (!hasCode || delegatedEoa) {
    return (
      <TokenPageShell
        chainId={currentChainId}
        onChainChange={handleChainChange}
      >
        <NotATokenContractState
          chainId={currentChainId}
          address={address}
          reason={!hasCode ? 'no-code' : 'delegated-eoa'}
        />
      </TokenPageShell>
    );
  }

  if (!probe.settled) {
    return (
      <TokenPageShell
        chainId={currentChainId}
        onChainChange={handleChainChange}
      >
        <LoadingState message="Reading token interface..." />
      </TokenPageShell>
    );
  }

  if (probe.reads === undefined) {
    return (
      <TokenPageShell
        chainId={currentChainId}
        onChainChange={handleChainChange}
      >
        <ErrorState
          message="Could not read the token interface from the RPC — this is not a verdict on the address. Try again, or use the address and contract views."
          onRetry={probe.retry}
        />
        <div className={headerLinks}>
          <TypedLink to={`/chain/${currentChainId}/address/${address}`} className={linkStyle}>
            View as address →
          </TypedLink>
          <TypedLink to={`/chain/${currentChainId}/contract/${address}`} className={linkStyle}>
            View contract page →
          </TypedLink>
        </div>
      </TokenPageShell>
    );
  }

  if (classification === null) {
    return (
      <TokenPageShell
        chainId={currentChainId}
        onChainChange={handleChainChange}
      >
        <NotATokenContractState
          chainId={currentChainId}
          address={address}
          reason="no-token-interface"
        />
      </TokenPageShell>
    );
  }

  const { name, symbol, decimals, totalSupply } = classification;
  const title =
    name !== null && symbol !== null ? `${name} (${symbol})` : (name ?? symbol ?? 'Token');
  const displayAddress = getAddress(address);
  const symbolSuffix = symbol !== null ? ` ${symbol}` : '';
  const formatNet = (net: bigint): string => formatRawUnits(net, decimals);

  return (
    <>
      <TopNavigation currentChainId={currentChainId} onChainChange={handleChainChange} />
      <PageContainer>
        <div className={titleRow}>
          <TokenLogo chainId={currentChainId} address={address} size={32} />
          <PageHeader
            title={title}
            chainInfo={chainPageInfo(currentChainId)}
            className={titleStyle}
          />
        </div>

        <div className={addressRow}>
          <CopyableHash
            value={displayAddress}
            truncated={cellText(displayAddress)}
          />
        </div>

        <div className={headerLinks}>
          <TypedLink to={`/chain/${currentChainId}/contract/${address}`} className={linkStyle}>
            View contract page →
          </TypedLink>
          <TypedLink to={`/chain/${currentChainId}/address/${address}`} className={linkStyle}>
            View as address →
          </TypedLink>
        </div>

        <PageCoverageBadge routePath="/chain/:chainId/token/:address" />

        <Card>
          <CardHeader>
            <div className={headerRow}>
              <CardTitle>Token Overview</CardTitle>
              <TokenStandardBadge isErc20={isErc20} />
            </div>
          </CardHeader>
          <CardContent>
            <TokenFactsRows
              classification={classification}
              supplyNote={<span className={mutedValue}> (raw base units — decimals unknown)</span>}
            >
              {tokenPrice != null && (
                <InfoItem label="Price">
                  <UsdValue usd={tokenPrice.usd} price={tokenPrice} />
                  <span className={mutedValue}> via DefiLlama</span>
                </InfoItem>
              )}
              {tokenPrice != null && totalSupply !== null && decimals !== null && (
                <InfoItem label="Market Cap">
                  <UsdValue
                    usd={tokenAmountToUsd(totalSupply, decimals, tokenPrice)}
                    price={tokenPrice}
                  />
                  <span className={mutedValue}> via DefiLlama</span>
                </InfoItem>
              )}
            </TokenFactsRows>
          </CardContent>
        </Card>

        {riskFlags !== null && <AbiRiskScanCard flags={riskFlags} />}

        <PriceHistoryCard chainId={currentChainId} address={address} spotPrice={tokenPrice} />

        {!isErc20 && nftItems.length > 0 && (
          <NftGrid chainId={currentChainId} contract={address} items={nftItems} />
        )}

        {isErc20 && holders !== null && (
          <Card className={cardMargin}>
            <CardHeader>
              <CardTitle>Top Holders (discovered)</CardTitle>
            </CardHeader>
            <CardContent>
              {holdersQuery.loading && holdersData === undefined ? (
                'Scanning token transfers...'
              ) : holdersQuery.error !== undefined ? (
                <span title={holdersQuery.error.message}>
                  Scan failed — see the Token Transfers section below.
                </span>
              ) : holders.shares.length === 0 ? (
                'No holders discovered in the scanned transfers.'
              ) : (
                <>
                  {holders.shares.map((holder, index) => (
                    <div key={holder.address} className={holderRankRow}>
                      <span className={rankNumber}>{index + 1}</span>
                      <EnsInline address={holder.address} chainId={currentChainId} />
                      <div className={shareTrack}>
                        {holder.shareBps !== null && (
                          <div
                            className={shareFill}
                            style={{ width: `${holder.shareBps / 100}%` }}
                          />
                        )}
                      </div>
                      <span className={shareLabel}>
                        {holder.shareBps !== null ? formatSharePct(holder.shareBps) : '—'}
                      </span>
                      <span className={holderAmount}>
                        {formatNet(holder.net)}
                        {symbolSuffix}
                      </span>
                    </div>
                  ))}
                  <p className={caveat}>
                    Discovered from scanned window — may be incomplete
                    {holders.excludedTransfers > 0
                      ? ` (non-ERC-20 rows excluded: ${formatNumber(holders.excludedTransfers)})`
                      : ''}
                  </p>
                </>
              )}
            </CardContent>
          </Card>
        )}

        {mintBurn !== null && (
          <Card className={cardMargin}>
            <CardHeader>
              <CardTitle>Mint / Burn (discovered)</CardTitle>
            </CardHeader>
            <CardContent>
              <InfoGrid>
                <InfoItem label="Mint events">{formatNumber(mintBurn.mintCount)}</InfoItem>
                <InfoItem label="Minted">
                  {mintBurn.minted !== null ? (
                    `${formatNet(mintBurn.minted)}${symbolSuffix}`
                  ) : (
                    <span
                      className={mutedValue}
                      title="Amounts are ERC-20 semantics — not summed for a token of unproven standard"
                    >
                      —
                    </span>
                  )}
                </InfoItem>
                <InfoItem label="Burn events">{formatNumber(mintBurn.burnCount)}</InfoItem>
                <InfoItem label="Burned">
                  {mintBurn.burned !== null ? (
                    `${formatNet(mintBurn.burned)}${symbolSuffix}`
                  ) : (
                    <span
                      className={mutedValue}
                      title="Amounts are ERC-20 semantics — not summed for a token of unproven standard"
                    >
                      —
                    </span>
                  )}
                </InfoItem>
              </InfoGrid>
              <p className={caveat}>
                Discovered from scanned window — may be incomplete
                {mintBurn.minted === null
                  ? ' (token standard unproven — events counted, amounts not summed)'
                  : ''}
              </p>
            </CardContent>
          </Card>
        )}

        <Card className={cardMargin}>
          <CardHeader>
            <CardTitle>Token Transfers</CardTitle>
          </CardHeader>
          <CardContent>
            <TokenTransfers chainId={currentChainId} address={address} isContract />
          </CardContent>
        </Card>
      </PageContainer>
    </>
  );
}
