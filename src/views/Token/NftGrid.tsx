import { useCallback, useMemo, useState } from 'react';
import { css, cx } from '@linaria/core';

import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/Card';
import {
  fetchNftMetadataBatch,
  nftMetadataKey,
  useNftMetadata,
  type NftMetadataItem,
  type NftMetadataOutcome,
} from '@/services/nftMetadata';
import { useCopyFeedback, useCopyLabel } from '@/util/useCopyFeedback';
import { formatNumber, shortTokenId } from '@/util/format';
import { shimmerPulse } from '@/components/ui/skeleton';
import { NFT_ITEMS_LIMIT, type NftItem } from './nftItems';
import { NftThumb } from '@/components/ui/NftThumb';
import { t, useLocale } from '@/i18n';

type NftGridProps = {
  chainId: number;
  contract: string;
  items: readonly NftItem[];
};

const sectionMargin = css`
  margin-top: var(--haze-space-5);
`;

const caveat = css`
  margin: var(--haze-space-2) 0 0;
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-xs);
`;

const tileGrid = css`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(136px, 160px));
  gap: var(--haze-space-2);
`;

const tile = css`
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-1);
  min-width: 0;
  padding: var(--haze-space-2);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-lg);
  background: var(--haze-color-bg-subtle);
  cursor: pointer;
  text-align: left;

  &:hover {
    border-color: var(--haze-color-primary);
  }

  &:focus-visible {
    outline: 2px solid var(--haze-color-primary);
    outline-offset: 1px;
  }
`;

const tileImage = css`
  width: 100%;
  aspect-ratio: 1;
  object-fit: cover;
  border-radius: var(--haze-radius-md);
  display: block;
`;

const tileImagePlaceholder = css`
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--haze-color-text-muted);
  background: var(--haze-color-bg-muted);
`;

const tileImageShimmer = cx(
  shimmerPulse,
  css`
    background: var(--haze-color-bg-muted);
  `,
);

const tileName = css`
  font-size: var(--haze-text-xs);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const tileId = css`
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const tileCopied = css`
  font-size: var(--haze-text-xs);
  color: var(--haze-color-success);
`;

const tileChip = css`
  align-self: flex-start;
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
  background: var(--haze-color-bg-muted);
  border-radius: var(--haze-radius-full);
  padding: 0 var(--haze-space-2);
`;

const tileAmount = css`
  font-size: var(--haze-text-xs);
`;

const tileBurned = css`
  font-size: var(--haze-text-xs);
  color: var(--haze-color-warning);
`;

const retryButton = css`
  align-self: flex-start;
  font-size: var(--haze-text-xs);
  padding: 0 var(--haze-space-2);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-full);
  background: var(--haze-color-bg);
  color: var(--haze-color-text-muted);
  cursor: pointer;

  &:hover {
    border-color: var(--haze-color-primary);
    color: var(--haze-color-text);
  }

  &:disabled {
    cursor: default;
    opacity: 0.6;
  }
`;

type NftTileProps = {
  item: NftItem;
  contract: string;
  outcome: NftMetadataOutcome | undefined;
  onRetry: (item: NftMetadataItem) => void;
  retrying: boolean;
};

function NftTile({ item, contract, outcome, onRetry, retrying }: NftTileProps) {
  useLocale();
  const copyFeedback = useCopyFeedback();

  const copyId = () => {
    void copyFeedback.copy(item.tokenId);
  };

  const idText = `#${shortTokenId(item.tokenId)}`;
  const copyLabel = useCopyLabel(copyFeedback.state, idText);

  return (
    <div
      className={tile}
      role="button"
      tabIndex={0}
      data-testid="nft-item-tile"
      data-token-id={item.tokenId}
      data-standard={item.standard}
      title={t('token.nft.tileTitle', { id: item.tokenId })}
      aria-label={t('token.nft.tileAria', { id: item.tokenId })}
      onClick={copyId}
      onKeyDown={event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          copyId();
        }
      }}
    >
      {outcome === undefined ? (
        <span className={cx(tileImage, tileImageShimmer)} aria-hidden="true" />
      ) : outcome.status === 'ok' ? (
        <>
          <NftThumb
            src={outcome.image}
            alt={outcome.name ?? t('token.nft.altFallback', { id: item.tokenId })}
            className={tileImage}
            placeholderClassName={tileImagePlaceholder}
            iconSize={24}
            testId="nft-tile-image"
          />
          {outcome.name !== null && (
            <span className={tileName} title={outcome.name} data-testid="nft-tile-name">
              {outcome.name}
            </span>
          )}
        </>
      ) : outcome.status === 'none' ? (
        <span
          className={tileChip}
          data-testid="nft-tile-chip-none"
          title={t('token.nft.noMetadataTitle')}
        >
          {t('token.nft.noMetadata')}
        </span>
      ) : (
        <span
          className={tileChip}
          data-testid="nft-tile-chip-unavailable"
          title={t('token.nft.unavailableTitle')}
        >
          {t('token.nft.unavailable')}
        </span>
      )}

      {outcome?.status === 'unavailable' && (
        <button
          type="button"
          className={retryButton}
          data-testid="nft-tile-retry"
          disabled={retrying}
          onClick={event => {
            event.stopPropagation();
            onRetry({ contract, tokenId: item.tokenId, standard: item.standard });
          }}
        >
          {retrying ? t('token.nft.retrying') : t('token.nft.retry')}
        </button>
      )}

      <span className={tileId} data-testid="nft-tile-id">
        {copyFeedback.state === 'idle' ? (
          idText
        ) : (
          <span className={tileCopied}>{copyLabel}</span>
        )}
      </span>

      {item.standard === 'erc1155' &&
        (item.burned || item.amount > 0n) &&
        (item.burned ? (
          <span
            className={cx(tileAmount, tileBurned)}
            data-testid="nft-tile-burned"
            title={t('token.nft.burnedTitle')}
          >
            {t('token.nft.burned')}
          </span>
        ) : (
          <span
            className={tileAmount}
            data-testid="nft-tile-amount"
            title={t('token.nft.amountTitle')}
          >
            × {formatNumber(item.amount)}
          </span>
        ))}
    </div>
  );
}

const UNAVAILABLE_OUTCOME: NftMetadataOutcome = Object.freeze({ status: 'unavailable' });

export default function NftGrid({ chainId, contract, items }: NftGridProps) {
  useLocale();
  const metadataItems = useMemo<NftMetadataItem[]>(
    () => items.map(item => ({ contract, tokenId: item.tokenId, standard: item.standard })),
    [items, contract],
  );
  const metadata = useNftMetadata(chainId, metadataItems);

  const [retries, setRetries] = useState<ReadonlyMap<string, NftMetadataOutcome>>(() => new Map());
  const [retryingKey, setRetryingKey] = useState<string | null>(null);

  const retry = useCallback(
    (retryItem: NftMetadataItem) => {
      if (retryingKey !== null) return;
      const key = nftMetadataKey(retryItem.contract, retryItem.tokenId, retryItem.standard);
      setRetryingKey(key);
      void fetchNftMetadataBatch(chainId, [retryItem]).then(batch => {
        const outcome = batch.get(key) ?? UNAVAILABLE_OUTCOME;
        setRetries(prev => {
          const next = new Map(prev);
          next.set(key, outcome);
          return next;
        });
        setRetryingKey(null);
      });
    },
    [chainId, retryingKey],
  );

  return (
    <Card className={sectionMargin}>
      <CardHeader>
        <CardTitle>{t('token.nft.title')}</CardTitle>
      </CardHeader>
      <CardContent>
        <div className={tileGrid}>
          {items.map(item => {
            const key = nftMetadataKey(contract, item.tokenId, item.standard);
            return (
              <NftTile
                key={item.tokenId}
                item={item}
                contract={contract}
                outcome={retries.get(key) ?? metadata?.get(key)}
                onRetry={retry}
                retrying={retryingKey === key}
              />
            );
          })}
        </div>
        <p className={caveat} data-testid="nft-items-caveat">
          {t('token.nft.caveat', { limit: NFT_ITEMS_LIMIT })}
        </p>
      </CardContent>
    </Card>
  );
}
