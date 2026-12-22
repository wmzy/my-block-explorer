import { useState } from 'react';
import { css } from '@linaria/core';
import { Alert } from 'haze-ui';
import { toast } from 'haze-ui';
import { Button } from '@/components/ui/Button';
import { ADMIN_TOKEN_REQUIRED_MESSAGE, describeApiError } from '@/util/adminGate';
import { formatNumber } from '@/util/format';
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
      : ` The head moved backwards (block ${formatNumber(storedBlockNumber)} → ${formatNumber(currentHead)}), which usually means the node was reset (anvil/hardhat).`;
  return {
    lead: 'This chain looks like it was reset — cached contract data may be stale.',
    detail:
      `${headMove} Cached contract sources, storage layouts and browse-cache rows for this chain were captured before the reset and may describe a chain that no longer exists.` +
      ' Clearing drops those entries for this chain; they are refetched on demand. Already-indexed event data is kept.',
  };
}

export function ChainResetBanner({ chainId, head }: ChainResetBannerProps) {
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
      const clearedIndex = counts.indexed;
      const plural = (n: number) => (n === 1 ? '' : 's');
      const indexed =
        clearedIndex === undefined
          ? ''
          : ` Indexed side cleared: ${clearedIndex.events} event row${plural(clearedIndex.events)} across ${clearedIndex.ranges} range${plural(clearedIndex.ranges)}, ${clearedIndex.scans} deep-scan job${plural(clearedIndex.scans)}.`;
      toast.success(
        `Cleared ${counts.contractSources} cached contract source${
          counts.contractSources === 1 ? '' : 's'
        }, ${counts.storageLayouts} storage layout${
          counts.storageLayouts === 1 ? '' : 's'
        } and ${counts.blocks + counts.transactions} browse-cache row${
          counts.blocks + counts.transactions === 1 ? '' : 's'
        } — they will be refetched on demand.${indexed}`,
      );
    } catch (e) {
      setError(
        describeApiError(
          e,
          'Could not clear the cached data — the explorer API is unreachable or returned an error.',
          ADMIN_TOKEN_REQUIRED_MESSAGE,
        ),
      );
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
              Cleared {cleared.contractSources} contract source
              {cleared.contractSources === 1 ? '' : 's'}, {cleared.storageLayouts} storage layout
              {cleared.storageLayouts === 1 ? '' : 's'} and{' '}
              {cleared.blocks + cleared.transactions} browse-cache row
              {cleared.blocks + cleared.transactions === 1 ? '' : 's'} for this chain — they will be
              refetched on demand.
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
            Clear cached data
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={handleDismiss}
            data-testid="chain-reset-dismiss"
          >
            Dismiss
          </Button>
        </div>
      </div>
    </Alert>
  );
}
