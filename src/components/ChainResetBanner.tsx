import { useState } from 'react';
import { css } from '@linaria/core';
import { Alert } from 'haze-ui';
import { toast } from 'haze-ui';
import { Button } from '@/components/ui/Button';
import { describeApiError } from '@/util/adminGate';
import { formatNumber } from '@/util/format';
import { t, tPlural, useLocale } from '@/i18n';
import {
  acknowledgeChainReset,
  clearChainCachedData,
  dismissChainReset,
  isResetDismissed,
  useChainResetDetection,
  type ClearedChainCacheData,
  type StoredChainHead,
} from '@/services/chainReset';

const bannerRow = css`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--haze-space-3);
  margin-bottom: var(--haze-space-6);
`;

const bannerText = css`
  flex: 1 1 320px;
  min-width: 0;
`;

const bannerActions = css`
  display: flex;
  gap: var(--haze-space-2);
  flex-shrink: 0;
`;

const noteStyle = css`
  margin-top: var(--haze-space-2);
  font-size: var(--haze-font-size-sm, 0.875rem);
`;

type ChainResetBannerProps = {
  chainId: number;
  head: bigint | null;
};

function shouldShowResetBanner(
  suspected: boolean,
  storedHead: StoredChainHead | null,
  chainId: number,
): boolean {
  return suspected && storedHead !== null && !isResetDismissed(chainId, storedHead.blockNumber);
}

function chainResetCopy(
  storedBlockNumber: number,
  currentHead: number | null,
): {
  lead: string;
  detail: string;
} {
  const headMove =
    currentHead === null
      ? ''
      : `${t('chainReset.headMoved', {
        stored: formatNumber(storedBlockNumber),
        current: formatNumber(currentHead),
      })} `;
  return {
    lead: t('chainReset.lead'),
    detail: `${headMove}${t('chainReset.detail')}`,
  };
}

export function ChainResetBanner({ chainId, head }: ChainResetBannerProps) {
  useLocale();
  const { suspected, storedHead } = useChainResetDetection(chainId, head);
  const [hidden, setHidden] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [cleared, setCleared] = useState<ClearedChainCacheData | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (hidden || !shouldShowResetBanner(suspected, storedHead, chainId)) {
    return null;
  }
  if (storedHead === null) return null;

  const handleClear = async () => {
    setClearing(true);
    setError(null);
    try {
      const counts = await clearChainCachedData(chainId);
      setCleared(counts);
      acknowledgeChainReset(chainId, head === null ? storedHead.blockNumber : Number(head));
      const rowCount = counts.blocks + counts.transactions;
      const clearedMessage = t('chainReset.toastCleared', {
        sources: counts.contractSources,
        sourceUnit: tPlural('chainReset.unit.cachedSource', counts.contractSources),
        layouts: counts.storageLayouts,
        layoutUnit: tPlural('chainReset.unit.layout', counts.storageLayouts),
        rows: rowCount,
        rowUnit: tPlural('chainReset.unit.row', rowCount),
      });
      const clearedIndex = counts.indexed;
      const message =
        clearedIndex === undefined
          ? clearedMessage
          : t('chainReset.toastJoin', {
              first: clearedMessage,
              second: t('chainReset.toastIndexed', {
                events: clearedIndex.events,
                eventUnit: tPlural('chainReset.unit.eventRow', clearedIndex.events),
                ranges: clearedIndex.ranges,
                rangeUnit: tPlural('chainReset.unit.range', clearedIndex.ranges),
                scans: clearedIndex.scans,
                scanUnit: tPlural('chainReset.unit.scan', clearedIndex.scans),
              }),
            });
      toast.success(message);
    } catch (e) {
      setError(describeApiError(e, t('chainReset.clearError'), t('errors.adminTokenRequired')));
    } finally {
      setClearing(false);
    }
  };

  const handleDismiss = () => {
    dismissChainReset(chainId, storedHead.blockNumber);
    setHidden(true);
  };

  const copy = chainResetCopy(storedHead.blockNumber, head === null ? null : Number(head));

  return (
    <Alert variant="warning" data-testid="chain-reset-banner">
      <div className={bannerRow}>
        <div className={bannerText} data-testid="chain-reset-body">
          <span data-testid="chain-reset-lead">{copy.lead}</span>
          <div className={noteStyle}>{copy.detail}</div>
          {cleared !== null && (
            <div className={noteStyle} data-testid="chain-reset-cleared-note">
              {t('chainReset.clearedNote', {
                sources: cleared.contractSources,
                sourceUnit: tPlural('chainReset.unit.source', cleared.contractSources),
                layouts: cleared.storageLayouts,
                layoutUnit: tPlural('chainReset.unit.layout', cleared.storageLayouts),
                rows: cleared.blocks + cleared.transactions,
                rowUnit: tPlural('chainReset.unit.row', cleared.blocks + cleared.transactions),
              })}
            </div>
          )}
          {error !== null && (
            <div className={noteStyle} data-testid="chain-reset-error">
              {error}
            </div>
          )}
        </div>
        <div className={bannerActions}>
          <Button
            variant="danger"
            size="sm"
            loading={clearing}
            disabled={cleared !== null}
            onClick={() => {
              void handleClear();
            }}
            data-testid="chain-reset-clear"
          >
            {t('chainReset.clear')}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={handleDismiss}
            data-testid="chain-reset-dismiss"
          >
            {t('chainReset.dismiss')}
          </Button>
        </div>
      </div>
    </Alert>
  );
}
