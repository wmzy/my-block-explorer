import { useEffect } from 'react';
import { css, cx } from '@linaria/core';
import { Alert } from 'haze-ui';
import { TypedLink, useMatched } from '@native-router/react';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/Card';
import { Badge, StatusBadge } from '@/components/ui/Badge';
import TopNavigation from '@/components/TopNavigation';
import { getChainInfo, getChainSymbol, getChainType } from '@/config/chains';
import {
  formatNumber,
  formatAddress,
  formatFixedDecimals,
  formatHash,
  formatRelativeTime,
  formatValue,
} from '@/util/format';
import { gasUsedPercentLabel } from '@/util/gasShare';
import { resolveMainnetDefaultChainId } from '@/util/chainParam';
import { ownResult } from '@/util/useQuery';
import { PageContainer } from '@/components/ui/PageLayout';
import { Button } from '@/components/ui/Button';
import { ErrorState } from '@/components/ui/ErrorState';
import { skeletonBase } from '@/components/ui/skeleton';
import {
  useLatestBlocksFeed,
  useLatestTransactionsFeed,
  HOME_FEED_ITEMS,
} from '@/services/homeFeed';
import { useLiveBlocks, mergeLiveBlocks } from '@/services/liveChain';
import {
  buildSparklinePath,
  formatGwei,
  gasWindowLabel,
  useGasHistory,
  type GasHistoryResult,
  type GasUnavailableReason,
} from '@/services/gasHistory';
import { describeBlockProducer } from '@/util/blockRpcData';
import { gasTransferCostUsd, useNativeUsdPrice } from '@/services/prices';
import { UsdValue } from '@/components/ui/UsdValue';
import { rememberChainId } from './Landing';
import { chainRedirect } from '../chainNav';
import { UnsupportedChainPage } from '../UnsupportedChainPage';
import { ChainResetBanner } from '@/components/ChainResetBanner';
import Watchlist from './Watchlist';

const hero = css`
  text-align: center;
  padding: var(--haze-space-8) 0 var(--haze-space-4);
`;

const titleStyle = css`
  font-size: 36px;
  font-weight: var(--haze-weight-bold);
  letter-spacing: -0.02em;
  margin: 0 0 var(--haze-space-2) 0;
  background: linear-gradient(
    135deg,
    var(--haze-color-primary) 0%,
    oklch(from var(--haze-color-primary) calc(l - 0.10) calc(c * 1.05) calc(h + 34)) 100%
  );
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  background-clip: text;

  &::selection {
    background: var(--haze-color-primary-subtle);
    -webkit-text-fill-color: var(--haze-color-text);
  }

  @media (max-width: 768px) {
    font-size: 28px;
  }
`;

const subtitleStyle = css`
  font-size: var(--haze-text-base);
  color: var(--haze-color-text-muted);
  margin: 0;
`;

const heroBadge = css`
  margin-left: var(--haze-space-2);
  vertical-align: middle;
`;

const statsBar = css`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: var(--haze-space-4);
  margin: var(--haze-space-6) 0;
`;

const statItem = css`
  text-align: center;
  padding: var(--haze-space-4);
`;

const statValueStyle = css`
  font-size: 22px;
  font-weight: var(--haze-weight-bold);
  color: var(--haze-color-text);
  margin-bottom: 2px;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.01em;
`;

const statLabelStyle = css`
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
  text-transform: uppercase;
  letter-spacing: 0.05em;
`;

const columnsLayout = css`
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--haze-space-5);
  margin-top: var(--haze-space-4);

  @media (max-width: 900px) {
    grid-template-columns: 1fr;
  }
`;

const listItem = css`
  display: flex;
  align-items: flex-start;
  gap: var(--haze-space-3);
  padding: var(--haze-space-3) 0;
  border-bottom: 1px solid var(--haze-color-border);

  &:last-child {
    border-bottom: none;
  }
`;

const listIcon = css`
  flex-shrink: 0;
  width: 40px;
  height: 40px;
  border-radius: var(--haze-radius-md);
  background: var(--haze-color-primary-subtle);
  color: var(--haze-color-primary);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: var(--haze-text-xs);
  font-weight: var(--haze-weight-bold);
`;

const listBody = css`
  flex: 1;
  min-width: 0;
`;

const listRow = css`
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: var(--haze-space-2);

  @media (max-width: 768px) {
    flex-wrap: wrap;
  }
`;

const listPrimary = css`
  font-weight: var(--haze-weight-semibold);
  font-size: var(--haze-text-sm);
  color: var(--haze-color-primary);
  text-decoration: none;

  &:hover {
    text-decoration: underline;
  }
`;

const listSecondary = css`
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
`;

const listMeta = css`
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
  white-space: nowrap;
`;

const listValue = css`
  font-size: var(--haze-text-xs);
  font-weight: var(--haze-weight-medium);
  color: var(--haze-color-text);
  font-family: var(--haze-font-mono, monospace);
`;

const viewAllLink = css`
  display: block;
  text-align: center;
  padding: var(--haze-space-3);
  color: var(--haze-color-primary);
  text-decoration: none;
  font-size: var(--haze-text-sm);
  font-weight: var(--haze-weight-medium);
  border-top: 1px solid var(--haze-color-border);

  &:hover {
    background: var(--haze-color-primary-subtle);
  }
`;

const cardHeaderRow = css`
  display: flex;
  justify-content: space-between;
  align-items: center;

  @media (max-width: 768px) {
    flex-wrap: wrap;
    row-gap: var(--haze-space-1);
  }
`;

const staleBannerRow = css`
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: var(--haze-space-3);
  flex-wrap: wrap;
`;

const gasPanelRow = css`
  display: flex;
  flex-wrap: wrap;
  gap: var(--haze-space-4) var(--haze-space-6);
  align-items: stretch;
`;

const gasTrendColumn = css`
  flex: 1 1 280px;
  min-width: 0;
`;

const gasTierColumn = css`
  flex: 0 1 220px;
  min-width: 180px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: var(--haze-space-2);
`;

const gasSparkline = css`
  display: block;
  width: 100%;
  height: 48px;
`;

const gasSparkLine = css`
  stroke: var(--haze-color-primary);
  stroke-width: 1.5;
  fill: none;
  stroke-linejoin: round;
  stroke-linecap: round;
  vector-effect: non-scaling-stroke;
`;

const gasSparkArea = css`
  fill: var(--haze-color-primary-subtle);
`;

const gasFeeFacts = css`
  display: grid;
  grid-template-columns: auto auto;
  justify-content: start;
  column-gap: var(--haze-space-6);
  row-gap: 2px;
  margin-top: var(--haze-space-2);
`;

const gasFeeValue = css`
  font-size: var(--haze-text-sm);
  font-weight: var(--haze-weight-bold);
  color: var(--haze-color-text);
  font-family: var(--haze-font-mono, monospace);
`;

const gasTierRow = css`
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: var(--haze-space-3);
  font-size: var(--haze-text-sm);
`;

const gasTierLabel = css`
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-xs);
  text-transform: uppercase;
  letter-spacing: 0.05em;
`;

const gasTierValue = css`
  font-weight: var(--haze-weight-medium);
  font-family: var(--haze-font-mono, monospace);
  color: var(--haze-color-text);
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
`;

const gasTierUsdStyle = css`
  font-family: var(--haze-font-sans, inherit);
  font-weight: var(--haze-weight-normal);
  color: var(--haze-color-text-muted);
  font-variant-numeric: tabular-nums;
`;

const gasTierEstimateStyle = css`
  font-family: var(--haze-font-sans, inherit);
  font-weight: var(--haze-weight-normal);
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
  white-space: nowrap;
`;

const gasTierNote = css`
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
`;

const gasWindowLabelStyle = css`
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
  white-space: nowrap;
`;

const gasUnavailableStyle = css`
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text-muted);
  padding: var(--haze-space-2) 0;
`;

const gasSparkSkeleton = css`
  display: block;
  width: 100%;
  height: 48px;
`;

const statValueSkeleton = css`
  width: 72px;
  height: 22px;
  vertical-align: middle;
`;

const skeletonIcon = css`
  width: 40px;
  height: 40px;
  border-radius: var(--haze-radius-md);
`;

const skeletonLine = css`
  height: 16px;
  flex-shrink: 0;
`;

function formatFixed(value: bigint, decimals: number, fractionDigits: number): string {
  return formatFixedDecimals(value, decimals, fractionDigits) ?? '—';
}

export type StatFeedStatus = {
  loading: boolean;
  error: boolean;
};

export type StatState = StatFeedStatus & {
  value: string | null;
};

export type StatPresentation =
  | { kind: 'skeleton' }
  | { kind: 'value'; text: string }
  | { kind: 'unavailable'; title: string }
  | { kind: 'empty' };

export function deriveStatPresentation(state: StatState): StatPresentation {
  if (state.loading && state.value === null) return { kind: 'skeleton' };
  if (state.value !== null) return { kind: 'value', text: state.value };
  if (state.error) return { kind: 'unavailable', title: 'Unavailable' };
  return { kind: 'empty' };
}

function StatCard({
  label,
  value,
  feed,
}: {
  label: string;
  value: string | null;
  feed: StatFeedStatus;
}) {
  const presentation = deriveStatPresentation({ ...feed, value });
  return (
    <Card className={statItem}>
      <div
        className={statValueStyle}
        title={presentation.kind === 'unavailable' ? presentation.title : undefined}
      >
        {presentation.kind === 'skeleton' ? (
          <span className={cx(skeletonBase, statValueSkeleton)} data-testid="stat-skeleton" />
        ) : presentation.kind === 'value' ? (
          presentation.text
        ) : (
          '—'
        )}
      </div>
      <div className={statLabelStyle}>{label}</div>
    </Card>
  );
}

const HOME_FEED_SKELETON_ROWS = 6;

function FeedSkeletonRows({ rows }: { rows: number }) {
  return (
    <div aria-hidden="true" data-testid="feed-skeleton">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className={listItem}>
          <div className={cx(skeletonBase, skeletonIcon)} />
          <div className={listBody}>
            <div className={listRow}>
              <span className={cx(skeletonBase, skeletonLine)} style={{ width: '38%' }} />
              <span className={cx(skeletonBase, skeletonLine)} style={{ width: '16%' }} />
            </div>
            <div className={listRow} style={{ marginTop: 6 }}>
              <span className={cx(skeletonBase, skeletonLine)} style={{ width: '55%' }} />
              <span className={cx(skeletonBase, skeletonLine)} style={{ width: '14%' }} />
            </div>
            <div className={listRow} style={{ marginTop: 6 }}>
              <span className={cx(skeletonBase, skeletonLine)} style={{ width: '48%' }} />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

const gasPanelCard = css`
  margin-bottom: var(--haze-space-6);
`;

type GasFeedState = {
  data: GasHistoryResult | undefined;
  loading: boolean;
  error: Error | undefined;
};

const GAS_UNAVAILABLE_COPY: Record<GasUnavailableReason, string> = {
  'unsupported-chain': 'Gas history unavailable from this RPC.',
  'method-not-supported':
    'Gas history unavailable from this RPC — this endpoint does not implement eth_feeHistory.',
  'no-base-fee-data':
    'Gas history unavailable from this RPC — no EIP-1559 base-fee data was returned.',
  'fetch-failed': 'Gas history unavailable from this RPC — the fee-history request failed.',
};

const GAS_TIER_LABELS = { slow: 'Slow', standard: 'Standard', fast: 'Fast' } as const;

const TRANSFER_GAS_UNITS = 21_000;

function GasPanel({ feed, chainId }: { feed: GasFeedState; chainId: number }) {
  const nativePrice = useNativeUsdPrice(chainId);

  const own = ownResult(feed.data, { chainId });
  const snapshot = own?.status === 'ok' ? own.snapshot : undefined;

  if (snapshot) {
    const windowText = gasWindowLabel(snapshot.oldestBlock, snapshot.newestBlock);
    const line = buildSparklinePath(snapshot.baseFeeGwei);
    const area = line.length > 0 ? `${line} L240,48 L0,48 Z` : '';
    const tiers = snapshot.tiers;
    const estimates = snapshot.tierInclusionBlocks;
    const hasEstimate =
      estimates !== null &&
      (estimates.slow !== undefined ||
        estimates.standard !== undefined ||
        estimates.fast !== undefined);
    return (
      <div data-testid="gas-panel" className={gasPanelCard}>
        <Card>
          <CardHeader>
            <div className={cardHeaderRow}>
              <CardTitle>Gas</CardTitle>
              <span className={gasWindowLabelStyle}>{windowText}</span>
            </div>
          </CardHeader>
          <CardContent>
            <div className={gasPanelRow}>
              <div className={gasTrendColumn}>
                <svg
                  className={gasSparkline}
                  viewBox="0 0 240 48"
                  preserveAspectRatio="none"
                  role="img"
                  aria-label={`Base fee per gas, ${windowText}`}
                >
                  {area.length > 0 && <path className={gasSparkArea} d={area} />}
                  <path className={gasSparkLine} d={line} />
                </svg>
                <div className={gasFeeFacts}>
                  <span className={statLabelStyle}>Base fee</span>
                  <span className={statLabelStyle}>Window avg</span>
                  <span
                    className={gasFeeValue}
                    title={`${snapshot.currentBaseFeeGwei} gwei (newest block in window)`}
                  >
                    {formatGwei(snapshot.currentBaseFeeGwei)} gwei
                  </span>
                  <span
                    className={gasFeeValue}
                    title={`${snapshot.averageBaseFeeGwei} gwei (mean of window)`}
                  >
                    {formatGwei(snapshot.averageBaseFeeGwei)} gwei
                  </span>
                </div>
              </div>
              <div className={gasTierColumn}>
                {(['slow', 'standard', 'fast'] as const).map(tier => {
                  const estimate = estimates?.[tier];
                  return (
                    <div key={tier} className={gasTierRow}>
                      <span className={gasTierLabel}>{GAS_TIER_LABELS[tier]}</span>
                      <span className={gasTierValue}>
                        {tiers ? `${formatGwei(tiers[tier])} gwei` : '—'}
                      </span>
                      {tiers && nativePrice != null && (
                        <span
                          className={gasTierUsdStyle}
                          title={`≈ cost of a plain ${formatNumber(TRANSFER_GAS_UNITS)}-gas transfer at this tier (base fee + tip)`}
                        >
                          <UsdValue
                            usd={gasTransferCostUsd(
                              TRANSFER_GAS_UNITS,
                              snapshot.currentBaseFeeGwei + tiers[tier],
                              nativePrice,
                            )}
                            price={nativePrice}
                          />
                        </span>
                      )}
                      {tiers && estimate !== undefined && (
                        <span
                          className={gasTierEstimateStyle}
                          data-testid={`gas-inclusion-${tier}`}
                          title={`Estimated blocks until a transaction paying this tier's tip is included, from the sampled blocks' paid tips — an estimate, not a promise`}
                        >
                          ~{estimate} block{estimate === 1 ? '' : 's'} (est.)
                        </span>
                      )}
                    </div>
                  );
                })}
                <div className={gasTierNote}>
                  {tiers
                    ? 'Priority fees · 25/50/75th pct rewards'
                    : 'Priority fees not returned by this RPC'}
                </div>
                {tiers && hasEstimate && (
                  <div className={gasTierNote} data-testid="gas-inclusion-note">
                    {`Inclusion estimates from the paid tips of the last ${estimates?.sampleBlocks} sampled blocks — never a promise`}
                  </div>
                )}
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (own === undefined && feed.loading) {
    return (
      <div data-testid="gas-panel" className={gasPanelCard}>
        <Card>
          <CardHeader>
            <div className={cardHeaderRow}>
              <CardTitle>Gas</CardTitle>
              <span className={cx(skeletonBase, statValueSkeleton)} style={{ width: 120 }} />
            </div>
          </CardHeader>
          <CardContent>
            <div className={gasPanelRow}>
              <div className={gasTrendColumn}>
                <span className={cx(skeletonBase, gasSparkSkeleton)} data-testid="gas-skeleton" />
              </div>
              <div className={gasTierColumn}>
                <span className={cx(skeletonBase, skeletonLine)} style={{ width: '70%' }} />
                <span className={cx(skeletonBase, skeletonLine)} style={{ width: '55%' }} />
                <span className={cx(skeletonBase, skeletonLine)} style={{ width: '62%' }} />
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const reason: GasUnavailableReason = own?.status === 'unavailable' ? own.reason : 'fetch-failed';
  return (
    <div data-testid="gas-panel" className={gasPanelCard}>
      <Card>
        <CardHeader>
          <div className={cardHeaderRow}>
            <CardTitle>Gas</CardTitle>
          </div>
        </CardHeader>
        <CardContent>
          <div className={gasUnavailableStyle} data-testid="gas-unavailable">
            {GAS_UNAVAILABLE_COPY[reason]}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export default function Home() {
  const { params, router } = useMatched();

  const rawChainId = params.chainId;
  const currentChainId = resolveMainnetDefaultChainId(rawChainId);
  const chainInfo = getChainInfo(currentChainId);
  const symbol = getChainSymbol(currentChainId);

  const feedChainId = chainInfo ? currentChainId : 0;
  const blocksFeed = useLatestBlocksFeed(feedChainId);
  const transactionsFeed = useLatestTransactionsFeed(feedChainId);
  const gasFeed = useGasHistory(feedChainId);
  const live = useLiveBlocks(feedChainId);

  const polledBlocks = blocksFeed.data?.blocks ?? [];
  const blocks =
    live.mode === 'live'
      ? mergeLiveBlocks(polledBlocks, live.blocks, HOME_FEED_ITEMS)
      : polledBlocks;
  const liveHead =
    live.mode === 'live' && live.blocks[0] !== undefined ? BigInt(live.blocks[0].number) : null;
  const polledHead = blocksFeed.data?.latestBlockNumber ?? null;
  const latestBlockNumber =
    liveHead !== null && (polledHead === null || liveHead > polledHead) ? liveHead : polledHead;
  const gasPrice = blocksFeed.data?.gasPrice ?? null;
  const transactions = transactionsFeed.data ?? [];
  const loading = blocksFeed.loading || transactionsFeed.loading;

  const feedError = blocksFeed.error ?? transactionsFeed.error;
  const updatedAts = [blocksFeed.dataUpdatedAt, transactionsFeed.dataUpdatedAt].filter(
    (updatedAt): updatedAt is number => updatedAt !== undefined,
  );
  const lastUpdatedAt = updatedAts.length > 0 ? Math.min(...updatedAts) : undefined;
  const showStaleBanner = feedError !== undefined && lastUpdatedAt !== undefined;
  const showFatalError = feedError !== undefined && lastUpdatedAt === undefined;
  const settledFatal = showFatalError && !loading;

  const handleRetry = () => {
    void Promise.resolve(blocksFeed.refetch()).catch(() => undefined);
    void Promise.resolve(transactionsFeed.refetch()).catch(() => undefined);
  };

  useEffect(() => {
    if (chainInfo) {
      rememberChainId(chainInfo.id);
    }
  }, [chainInfo]);

  const handleChainChange = (newChainId: number) =>
    chainRedirect(router, newChainId, '', { replace: true });

  if (!chainInfo) {
    return (
      <UnsupportedChainPage chainId={currentChainId} onChainChange={handleChainChange} rawChainId={rawChainId} />
    );
  }

  const gasUsedPercent = blocks[0]
    ? gasUsedPercentLabel(blocks[0].gasUsed, blocks[0].gasLimit)
    : null;

  const statsFeed = { loading: blocksFeed.loading, error: blocksFeed.error !== undefined };
  const latestBlockText = latestBlockNumber !== null ? formatNumber(latestBlockNumber) : null;
  const gasPriceText = gasPrice !== null ? `${formatFixed(gasPrice, 9, 2)} Gwei` : null;
  const latestTxCountText = blocks[0] ? formatNumber(blocks[0].transactionCount) : null;
  const gasUsedText = gasUsedPercent;

  return (
    <>
      <TopNavigation currentChainId={currentChainId} onChainChange={handleChainChange} />
      <PageContainer>
        <ChainResetBanner chainId={currentChainId} head={latestBlockNumber} />

        <div className={hero}>
          <h1 className={titleStyle}>{chainInfo.name} Explorer</h1>
          <p className={subtitleStyle}>
            Chain ID: {chainInfo.id} · {symbol}
            {getChainType(currentChainId) === 'testnet' && (
              <Badge variant="warning" size="sm" className={heroBadge}>
                Testnet
              </Badge>
            )}
          </p>
        </div>

        <div className={statsBar}>
          <StatCard label="Latest Block" value={latestBlockText} feed={statsFeed} />
          <StatCard label="Gas Price" value={gasPriceText} feed={statsFeed} />
          <StatCard label="Txns in Latest Block" value={latestTxCountText} feed={statsFeed} />
          <StatCard label="Gas Used (latest block)" value={gasUsedText} feed={statsFeed} />
        </div>

        <GasPanel feed={gasFeed} chainId={currentChainId} />

        <Watchlist chainId={feedChainId} live={live.mode === 'live'} />

        {showStaleBanner && lastUpdatedAt !== undefined && (
          <Alert variant="warning">
            <div className={staleBannerRow}>
              <span>
                Live data unavailable — showing data from {formatRelativeTime(lastUpdatedAt)}
              </span>
              <Button variant="outline" size="sm" onClick={handleRetry}>
                Retry
              </Button>
            </div>
          </Alert>
        )}

        {settledFatal && (
          <ErrorState
            message="Live data is unavailable and no previous data to show."
            onRetry={handleRetry}
          />
        )}

        {!settledFatal && (
          <div className={columnsLayout}>
            <Card>
              <CardHeader>
                <div className={cardHeaderRow}>
                  <CardTitle>Latest Blocks</CardTitle>
                  <span
                    data-testid="live-mode-indicator"
                    title={
                      live.mode === 'live'
                        ? 'New blocks arrive over a server-sent event stream as they are mined.'
                        : 'Updating by polling every 12s — the live event stream is unavailable or not connected.'
                    }
                  >
                    <StatusBadge status={live.mode === 'live' ? 'online' : 'pending'}>
                      {live.mode === 'live' ? 'Live' : 'Polling'}
                    </StatusBadge>
                  </span>
                </div>
              </CardHeader>
              <CardContent>
                {blocksFeed.loading && <FeedSkeletonRows rows={HOME_FEED_SKELETON_ROWS} />}
                {!blocksFeed.loading &&
                  blocks.map(block => {
                    const producer = describeBlockProducer(block.miner);
                    return (
                      <div key={block.number} className={listItem}>
                        <div className={listIcon}>Bk</div>
                        <div className={listBody}>
                          <div className={listRow}>
                            <TypedLink
                              to={`/chain/${currentChainId}/block/${block.number}`}
                              className={listPrimary}
                            >
                              {formatNumber(block.number)}
                            </TypedLink>
                            <span className={listMeta}>{formatRelativeTime(block.timestamp)}</span>
                          </div>
                          <div className={listRow}>
                            <span className={listSecondary}>
                              {producer.kind === 'validator' ? (
                                <>
                                  Miner{' '}
                                  <TypedLink
                                    to={`/chain/${currentChainId}/address/${producer.address}`}
                                    className={listPrimary}
                                    style={{ fontWeight: 'normal' }}
                                  >
                                    {formatAddress(producer.address, 4)}
                                  </TypedLink>
                                </>
                              ) : (
                                'Validator not exposed by this chain’s RPC'
                              )}
                            </span>
                            <span className={listValue}>{block.transactionCount} txns</span>
                          </div>
                          {block.baseFeePerGas && (
                            <div className={listSecondary}>
                              Base fee: {formatFixed(BigInt(block.baseFeePerGas), 9, 4)} Gwei ·
                              Size: {formatNumber(block.sizeBytes ?? 0)} B
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                <TypedLink to={`/chain/${currentChainId}/blocks`} className={viewAllLink}>
                  View all blocks →
                </TypedLink>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <div className={cardHeaderRow}>
                  <CardTitle>Latest Transactions</CardTitle>
                </div>
              </CardHeader>
              <CardContent>
                {transactionsFeed.loading && <FeedSkeletonRows rows={HOME_FEED_SKELETON_ROWS} />}
                {!transactionsFeed.loading &&
                  transactions.map(tx => (
                    <div key={tx.hash} className={listItem}>
                      <div className={listIcon}>Tx</div>
                      <div className={listBody}>
                        <div className={listRow}>
                          <TypedLink
                            to={`/chain/${currentChainId}/tx/${tx.hash}`}
                            className={listPrimary}
                          >
                            {formatHash(tx.hash, 6)}
                          </TypedLink>
                          <span className={listMeta}>
                            {tx.timestamp
                              ? formatRelativeTime(tx.timestamp)
                              : tx.blockNumber === null
                                ? 'Pending'
                                : `Block ${formatNumber(tx.blockNumber)}`}
                          </span>
                        </div>
                        <div className={listRow}>
                          <span className={listSecondary}>
                            From{' '}
                            <TypedLink
                              to={`/chain/${currentChainId}/address/${tx.fromAddress}`}
                              className={listPrimary}
                              style={{ fontWeight: 'normal' }}
                            >
                              {formatAddress(tx.fromAddress, 4)}
                            </TypedLink>
                            {tx.toAddress && (
                              <>
                                {' → '}
                                <TypedLink
                                  to={`/chain/${currentChainId}/address/${tx.toAddress}`}
                                  className={listPrimary}
                                  style={{ fontWeight: 'normal' }}
                                >
                                  {formatAddress(tx.toAddress, 4)}
                                </TypedLink>
                              </>
                            )}
                          </span>
                        </div>
                        <div className={listRow}>
                          <span className={listValue}>
                            {formatValue(
                              BigInt(tx.value),
                              symbol,
                              chainInfo?.nativeCurrency.decimals ?? 18,
                            )}
                          </span>
                          {tx.gasUsed && tx.effectiveGasPrice && (
                            <span className={listSecondary}>
                              Fee:{' '}
                              {formatFixed(
                                BigInt(tx.gasUsed) * BigInt(tx.effectiveGasPrice),
                                18,
                                6,
                              )}{' '}
                              {symbol}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                {!transactionsFeed.loading && transactions.length === 0 && (
                  <div className={listSecondary} style={{ padding: '20px 0', textAlign: 'center' }}>
                    No transactions in recent blocks
                  </div>
                )}
                <TypedLink to={`/chain/${currentChainId}/transactions`} className={viewAllLink}>
                  View all transactions →
                </TypedLink>
              </CardContent>
            </Card>
          </div>
        )}
      </PageContainer>
    </>
  );
}
