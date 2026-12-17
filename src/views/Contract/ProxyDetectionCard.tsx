import { useState, useEffect } from 'react';
import { css } from '@linaria/core';
import { TypedLink } from '@native-router/react';
import { InfoGrid, InfoItem } from '@/components/ui/InfoGrid';
import { type DetectedProxy } from '@/util/proxyDetection';
import { cardStyles, cardHeaderStyles, infoGridStyles } from './styles';
import {
  DETECTED_PROXY_KIND_LABELS,
  DETECTED_PROXY_VIA_LABELS,
  resolveProxyImplementation,
} from './resolveProxyImplementation';

// Kind badge inside the on-chain proxy detection card: the info palette
// keeps it distinct from the verified-proxy badge rows in the info grid.
const proxyKindBadgeStyles = css`
  display: inline-block;
  padding: 2px 10px;
  border-radius: 4px;
  background: var(--haze-color-info-subtle);
  color: var(--haze-color-info);
  font-weight: 600;
  font-size: 13px;
`;

const proxyImplLinkStyles = css`
  color: var(--haze-color-primary);
  text-decoration: none;

  &:hover {
    text-decoration: underline;
  }
`;

// Honest provenance footnote: the detection above is bytecode/storage-slot
// inference, not verification — muted so it reads as a caveat, not a label.
const proxyFootnoteStyles = css`
  margin: 12px 0 0;
  font-size: 13px;
  color: var(--haze-color-text-muted);
`;

// Lazy on-chain proxy detection card: mounted only for contracts whose
// payload carries no server-resolved implementation, probes once on mount
// (plus on chain/address change) and renders nothing unless a proxy was
// actually detected — verified pages stay byte-identical and a miss never
// dead-ends.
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
        // The resolver never throws, but a rejected promise must still
        // settle the card instead of leaving it pending forever.
        if (!cancelled) setSettled(true);
      });
    return () => {
      cancelled = true;
    };
  }, [chainId, address, enabled]);

  if (!enabled || !settled || !detection) return null;

  const viaLabel = DETECTED_PROXY_VIA_LABELS[detection.via];

  return (
    <div className={cardStyles}>
      <div className={cardHeaderStyles}>
        <h2>Proxy Detection</h2>
      </div>
      <InfoGrid className={infoGridStyles}>
        <InfoItem label="Proxy Kind">
          <span className={proxyKindBadgeStyles}>
            {DETECTED_PROXY_KIND_LABELS[detection.kind]} Proxy
          </span>
        </InfoItem>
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
        <InfoItem label="Detected Via">
          {viaLabel}
          {detection.slot ? ` (${detection.slot})` : ''}
        </InfoItem>
      </InfoGrid>
      <p className={proxyFootnoteStyles}>
        Detected on-chain via {viaLabel} — not verified source data.
      </p>
    </div>
  );
}
