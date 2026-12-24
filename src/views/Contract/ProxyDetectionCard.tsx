import { useState, useEffect } from 'react';
import { css, cx } from '@linaria/core';
import { TypedLink } from '@native-router/react';
import { InfoGrid, InfoItem } from '@/components/ui/InfoGrid';
import { type DetectedProxy, type DetectedProxySignal } from '@/util/proxyDetection';
import { badgeWarn, cardStyles, cardHeaderStyles, infoGridStyles, noticeBoxWarn } from './styles';
import {
  DETECTED_PROXY_KIND_LABELS,
  DETECTED_PROXY_VIA_LABELS,
  resolveProxyImplementation,
} from './resolveProxyImplementation';

const proxyKindBadgeStyles = css`
  display: inline-block;
  padding: 2px 10px;
  border-radius: 4px;
  background: var(--haze-color-info-subtle);
  color: var(--haze-color-info);
  font-weight: 600;
  font-size: 13px;
`;

const proxyInferredBadgeStyles = css`
  display: inline-block;
  margin-left: 8px;
  padding: 2px 8px;
  border-radius: 4px;
  font-weight: 600;
  font-size: 12px;
`;

const proxyImplLinkStyles = css`
  color: var(--haze-color-primary);
  text-decoration: none;

  &:hover {
    text-decoration: underline;
  }
`;

const proxySignalViaStyles = css`
  font-size: 13px;
  color: var(--haze-color-text-muted);
  word-break: break-all;
`;

const proxyConflictWarningStyles = css`
  margin-top: 12px;
`;

const proxyConflictListStyles = css`
  margin: 10px 0 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

const proxyConflictItemStyles = css`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 10px;
`;

const proxyFootnoteStyles = css`
  margin: 12px 0 0;
  font-size: 13px;
  color: var(--haze-color-text-muted);
`;

const signalViaText = (signal: DetectedProxySignal): string => {
  const parts = [DETECTED_PROXY_VIA_LABELS[signal.via]];
  if (signal.slot) parts.push(`(${signal.slot})`);
  if (signal.inferred) parts.push('(inferred)');
  return parts.join(' ');
};

/** Every disagreeing on-chain signal side by side — none of them presented as authoritative. */
export function ProxyConflictWarning({
  chainId,
  signals,
  message,
  testId,
  className,
}: {
  chainId: number;
  signals: readonly DetectedProxySignal[];
  message: string;
  testId: string;
  className?: string;
}) {
  return (
    <div role="alert" data-testid={testId} className={cx(noticeBoxWarn, className)}>
      {message}
      <ul className={proxyConflictListStyles}>
        {signals.map(signal => (
          <li
            key={`${signal.kind}:${signal.via}:${signal.implementation}`}
            data-testid="proxy-conflict-candidate"
            className={proxyConflictItemStyles}
          >
            <span className={proxyKindBadgeStyles}>{DETECTED_PROXY_KIND_LABELS[signal.kind]}</span>
            <TypedLink
              className={proxyImplLinkStyles}
              to={`/chain/${chainId}/contract/${signal.implementation}`}
            >
              {signal.implementation}
            </TypedLink>
            <span className={proxySignalViaStyles}>{signalViaText(signal)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ProxyDetectionCard({
  chainId,
  address,
  enabled,
}: {
  chainId: number;
  address: string;
  enabled: boolean;
}) {
  const [detection, setDetection] = useState<DetectedProxy | null>(null);
  const [settled, setSettled] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    setDetection(null);
    setSettled(false);
    resolveProxyImplementation(chainId, address)
      .then(result => {
        if (!cancelled) {
          setDetection(result);
          setSettled(true);
        }
      })
      .catch(() => {
        if (!cancelled) setSettled(true);
      });
    return () => {
      cancelled = true;
    };
  }, [chainId, address, enabled]);

  if (!enabled || !settled || !detection) return null;

  const viaLabel = DETECTED_PROXY_VIA_LABELS[detection.via];
  const conflicts = detection.conflicts ?? [];
  const facets = conflicts.length === 0 ? (detection.facets ?? []) : [];

  return (
    <div className={cardStyles}>
      <div className={cardHeaderStyles}>
        <h2>Proxy Detection</h2>
      </div>
      {conflicts.length > 0 ? (
        <ProxyConflictWarning
          chainId={chainId}
          signals={conflicts}
          message="Conflicting implementations — on-chain signals disagree about this proxy's implementation. Do not trust a single source; the proxy may be malformed or spoofed."
          testId="proxy-conflict-warning"
          className={proxyConflictWarningStyles}
        />
      ) : (
        <InfoGrid className={infoGridStyles}>
          <InfoItem label="Proxy Kind">
            <span className={proxyKindBadgeStyles}>
              {DETECTED_PROXY_KIND_LABELS[detection.kind]}
            </span>
            {detection.inferred && (
              <span
                className={cx(badgeWarn, proxyInferredBadgeStyles)}
                data-testid="proxy-inferred-badge"
              >
                inferred
              </span>
            )}
          </InfoItem>
          {facets.length > 0 ? (
            <InfoItem label="Facets">
              {facets.map(facet => (
                <div key={facet}>
                  <TypedLink
                    className={proxyImplLinkStyles}
                    to={`/chain/${chainId}/contract/${facet}`}
                  >
                    {facet}
                  </TypedLink>
                </div>
              ))}
            </InfoItem>
          ) : (
            <InfoItem label="Implementation">
              {detection.implementation ? (
                <TypedLink
                  className={proxyImplLinkStyles}
                  to={`/chain/${chainId}/contract/${detection.implementation}`}
                >
                  {detection.implementation}
                </TypedLink>
              ) : (
                'Not resolved'
              )}
            </InfoItem>
          )}
          <InfoItem label="Detected Via">
            {viaLabel}
            {detection.slot ? ` (${detection.slot})` : ''}
          </InfoItem>
        </InfoGrid>
      )}
      <p className={proxyFootnoteStyles}>
        {conflicts.length > 0
          ? 'Conflicting on-chain signals — not verified source data.'
          : `Detected on-chain via ${viaLabel}${detection.inferred ? ' (inferred)' : ''} — not verified source data.`}
      </p>
    </div>
  );
}
