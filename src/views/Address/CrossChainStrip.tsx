import { useEffect, useMemo, useState } from 'react';
import { css, cx } from '@linaria/core';
import { TypedLink } from '@native-router/react';
import { getChainName, getChainSymbol, getNativeDecimals } from '@/config/chains';
import { t, tPlural, useLocale } from '@/i18n';
import {
  fetchUsdPrices,
  nativePriceId,
  tokenAmountToUsd,
  type UsdPriceSnapshot,
} from '@/services/prices';
import {
  PROBE_POPULAR_CHAIN_COUNT,
  orderProbeResults,
  probeAddressAcrossChains,
  type ProbeOutcome,
} from '@/services/crossChainProbe';
import { formatNativeTotal } from '@/views/Address/summaryStats';
import { UsdValue } from '@/components/ui/UsdValue';
import { shimmerPulse } from '@/components/ui/skeleton';

const rootStyle = css`
  display: block;
  margin: var(--haze-space-4) 0 0;
`;

const summaryButtonStyle = css`
  display: inline-flex;
  align-items: baseline;
  gap: var(--haze-space-2);
  max-width: 100%;
  padding: 0;
  border: none;
  background: none;
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-sm);
  text-align: left;
  cursor: pointer;

  &:hover {
    color: var(--haze-color-text);
  }
`;

const loadingLineStyle = css`
  margin: 0;
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-sm);
`;

const summaryGlyphStyle = css`
  color: var(--haze-color-text-muted);
`;

const framingLineStyle = css`
  margin: var(--haze-space-2) 0 var(--haze-space-2);
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-xs);
`;

const chipRowStyle = css`
  display: flex;
  flex-wrap: wrap;
  gap: var(--haze-space-2);
  margin: 0;
  padding: 0;
  list-style: none;
`;

const chipStyle = css`
  display: inline-flex;
  align-items: baseline;
  gap: var(--haze-space-2);
  max-width: 100%;
  padding: var(--haze-space-1) var(--haze-space-2);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-sm);
  font-size: var(--haze-text-sm);
  overflow-wrap: anywhere;
`;

const chipLinkStyle = css`
  color: inherit;
  text-decoration: none;

  &:hover {
    border-color: var(--haze-color-text-muted);
  }
`;

const chipFailedStyle = css`
  color: var(--haze-color-text-muted);
  background: var(--haze-color-bg-muted);
  cursor: help;
`;

const chipDotStyle = css`
  font-size: var(--haze-text-xs);
`;

const dotContractStyle = css`
  color: var(--haze-color-text);
`;

const dotEoaStyle = css`
  color: var(--haze-color-text-muted);
`;

const chipBalanceStyle = css`
  color: var(--haze-color-text);
`;

const skeletonChipStyle = cx(
  shimmerPulse,
  css`
    width: 9rem;
    height: 1.75rem;
    border-radius: var(--haze-radius-sm);
    background: var(--haze-color-bg-muted);
  `,
);

const EMPTY_PRICES: ReadonlyMap<number, UsdPriceSnapshot> = new Map();

const ok = (outcome: ProbeOutcome): outcome is Extract<ProbeOutcome, { status: 'ok' }> =>
  outcome.status === 'ok';

const isDetected = (outcome: ProbeOutcome): boolean =>
  ok(outcome) && (outcome.isContract || outcome.balance > 0n);

export function CrossChainStrip({ chainId, address }: { chainId: number; address: string }) {
  useLocale();
  const [outcomes, setOutcomes] = useState<ProbeOutcome[] | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [spotByChain, setSpotByChain] =
    useState<ReadonlyMap<number, UsdPriceSnapshot>>(EMPTY_PRICES);

  useEffect(() => {
    let cancelled = false;
    setOutcomes(null);
    setSpotByChain(EMPTY_PRICES);
    probeAddressAcrossChains(chainId, address as `0x${string}`).then(settled => {
      if (!cancelled) setOutcomes(settled);
    });
    return () => {
      cancelled = true;
    };
  }, [chainId, address]);

  useEffect(() => {
    if (outcomes === null) return;
    const idToChain = new Map<string, number>();
    for (const outcome of outcomes) {
      if (!ok(outcome)) continue;
      const coinId = nativePriceId(outcome.chainId);
      if (coinId !== null) idToChain.set(coinId, outcome.chainId);
    }
    if (idToChain.size === 0) return;
    let cancelled = false;
    fetchUsdPrices([...idToChain.keys()]).then(snapshots => {
      if (cancelled) return;
      const byChain = new Map<number, UsdPriceSnapshot>();
      for (const [coinId, probedChainId] of idToChain) {
        const snapshot = snapshots.get(coinId);
        if (snapshot != null) byChain.set(probedChainId, snapshot);
      }
      setSpotByChain(byChain);
    });
    return () => {
      cancelled = true;
    };
  }, [outcomes]);

  const ordered = useMemo(() => {
    if (outcomes === null) return [];
    return orderProbeResults(outcomes, probedChainId => {
      const outcome = outcomes.find(o => o.chainId === probedChainId);
      if (outcome === undefined || !ok(outcome)) return null;
      const snapshot = spotByChain.get(probedChainId);
      if (snapshot === undefined) return null;
      return tokenAmountToUsd(
        outcome.balance,
        getNativeDecimals(probedChainId),
        snapshot,
      );
    });
  }, [outcomes, spotByChain]);

  if (outcomes !== null && outcomes.length === 0) return null;

  if (outcomes === null) {
    return (
      <section className={rootStyle} aria-label={t('address.crossChain.label')}>
        {expanded ? (
          <ul className={chipRowStyle} aria-label={t('address.crossChain.probingListLabel')}>
            {Array.from({ length: PROBE_POPULAR_CHAIN_COUNT }, (_, index) => (
              <li
                key={index}
                data-testid="cross-chain-skeleton"
                className={skeletonChipStyle}
                style={{ animationDelay: `${index * 120}ms` }}
              />
            ))}
          </ul>
        ) : (
          <p className={loadingLineStyle} role="status" data-testid="cross-chain-loading">
            {t('address.crossChain.probing')}
          </p>
        )}
      </section>
    );
  }

  const detected = outcomes.filter(isDetected).length;
  const failed = outcomes.filter(outcome => !ok(outcome)).length;
  const summaryParts: string[] = [];
  if (detected > 0) {
    summaryParts.push(tPlural('address.crossChain.onNetworks', detected));
  }
  if (failed > 0) summaryParts.push(t('address.crossChain.probingFailed', { count: failed }));
  if (summaryParts.length === 0) {
    summaryParts.push(t('address.crossChain.noneDetected', { count: outcomes.length }));
  }

  return (
    <section className={rootStyle} aria-label={t('address.crossChain.label')}>
      <button
        type="button"
        className={summaryButtonStyle}
        aria-expanded={expanded}
        data-testid="cross-chain-summary"
        onClick={() => setExpanded(value => !value)}
      >
        <span className={summaryGlyphStyle} aria-hidden>
          ◍
        </span>
        {summaryParts.join(' · ')}
        <span aria-hidden>{expanded ? '▾' : '▸'}</span>
      </button>

      {expanded && (
        <div>
          <p className={framingLineStyle}>{t('address.crossChain.framing')}</p>
          <ul className={chipRowStyle}>
            {ordered.map(outcome => (
              <ProbeChip
                key={outcome.chainId}
                outcome={outcome}
                address={address}
                snapshot={spotByChain.get(outcome.chainId)}
              />
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function ProbeChip({
  outcome,
  address,
  snapshot,
}: {
  outcome: ProbeOutcome;
  address: string;
  snapshot: UsdPriceSnapshot | undefined;
}) {
  const { chainId } = outcome;
  const chainName = getChainName(chainId);

  if (!ok(outcome)) {
    return (
      <li>
        <span className={cx(chipStyle, chipFailedStyle)} title={outcome.reason}>
          <span className={chipDotStyle} aria-hidden>
            ✕
          </span>
          {t('address.crossChain.chipUnavailable', { chain: chainName })}
        </span>
      </li>
    );
  }

  const decimals = getNativeDecimals(chainId);
  const symbol = getChainSymbol(chainId);
  const usd = snapshot !== undefined ? tokenAmountToUsd(outcome.balance, decimals, snapshot) : null;

  return (
    <li>
      <TypedLink
        to={`/chain/${chainId}/address/${address}`}
        className={cx(chipStyle, chipLinkStyle)}
      >
        <span
          className={cx(chipDotStyle, outcome.isContract ? dotContractStyle : dotEoaStyle)}
          aria-hidden
        >
          {outcome.isContract ? '●' : '○'}
        </span>
        <span>{chainName}</span>
        <span className={chipBalanceStyle}>
          {formatNativeTotal(outcome.balance, decimals, symbol)}
        </span>
        {usd !== null && <UsdValue usd={usd} price={snapshot} />}
      </TypedLink>
    </li>
  );
}
