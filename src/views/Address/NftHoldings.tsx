import { useCallback, useMemo } from 'react';
import { css, cx } from '@linaria/core';
import { TypedLink } from '@native-router/react';
import type { TokenTransfer } from '@/services/tokenTransfers';
import {
  nftMetadataKey,
  useNftMetadata,
  type NftMetadataItem,
  type NftMetadataOutcome,
} from '@/services/nftMetadata';
import { useTokenMetas } from '@/views/Address/TokenTransfers';
import type { SharedTokenClass } from '@/views/Address/holdings';
import { aggregateNftHoldings, type NftContractHolding } from '@/views/Address/nftHoldings';
import { InfoItem } from '@/components/ui/InfoGrid';
import { Badge } from '@/components/ui/Badge';
import { linkStyle } from '@/components/ui/DataTable';
import { shimmerPulse } from '@/components/ui/skeleton';
import { cellText, formatBigInt, formatNumber, shortTokenId } from '@/util/format';
import { NftThumb } from '@/components/ui/NftThumb';

const nftRow = css`
  margin-bottom: var(--haze-space-2);

  &:last-child {
    margin-bottom: 0;
  }
`;

const nftRowHead = css`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: var(--haze-space-1) var(--haze-space-2);
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-xs);

  @media (max-width: 768px) {
    justify-content: flex-start;
  }
`;

const nftRowMeta = css`
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--haze-space-1) var(--haze-space-2);
  margin-top: var(--haze-space-1);
  color: var(--haze-color-text-muted);
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-xs);

  @media (max-width: 768px) {
    justify-content: flex-start;
  }
`;

const nftCaveat = css`
  margin: var(--haze-space-2) 0 0;
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-xs);
`;

const nftNote = css`
  margin: var(--haze-space-1) 0 0;
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-xs);
`;

const nftInconsistent = css`
  color: var(--haze-color-warning);
`;

const NFT_METADATA_PREVIEW_LIMIT = 24;

const nftItemStrip = css`
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--haze-space-1) var(--haze-space-2);
  margin-top: var(--haze-space-2);

  @media (max-width: 768px) {
    justify-content: flex-start;
  }
`;

const nftItemChip = css`
  display: inline-flex;
  align-items: center;
  gap: var(--haze-space-1);
  max-width: 14rem;
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-xs);
`;

const nftItemName = css`
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const nftThumb = css`
  width: 44px;
  height: 44px;
  border-radius: var(--haze-radius-sm, 4px);
  object-fit: cover;
  flex-shrink: 0;
`;

const nftThumbPlaceholder = css`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--haze-color-text-muted);
  background: var(--haze-color-bg-subtle);
  border: 1px solid var(--haze-color-border);
`;

const nftThumbShimmer = cx(
  shimmerPulse,
  css`
    background: var(--haze-color-border);
  `,
);

const nftItemUnavailable = css`
  display: inline-flex;
  align-items: center;
  align-self: center;
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-xs);
`;

function heldCountText(holding: NftContractHolding): string {
  if (holding.standard === 'erc721') {
    return `${holding.heldCount} token ${holding.heldCount === 1 ? 'id' : 'ids'}`;
  }
  return `${holding.heldCount} ${holding.heldCount === 1 ? 'id' : 'ids'} · ${formatBigInt(holding.totalUnits)} units total`;
}

function NftItemPreviews({
  items,
  metadata,
}: {
  items: readonly NftMetadataItem[];
  metadata: Map<string, NftMetadataOutcome> | undefined;
}) {
  if (items.length === 0) return null;

  if (metadata === undefined) {
    return (
      <div className={nftItemStrip}>
        {items.map(item => (
          <span key={item.tokenId} className={cx(nftThumb, nftThumbShimmer)} aria-hidden="true" />
        ))}
      </div>
    );
  }

  return (
    <div className={nftItemStrip}>
      {items.map(item => {
        const outcome = metadata.get(
          nftMetadataKey(item.contract, item.tokenId, item.standard),
        );
        if (outcome?.status === 'ok') {
          return (
            <span key={item.tokenId} className={nftItemChip} data-testid="nft-item-chip">
              <NftThumb
                src={outcome.image}
                alt={outcome.name ?? `token ${item.tokenId}`}
                className={nftThumb}
                placeholderClassName={nftThumbPlaceholder}
              />
              {outcome.name !== null && (
                <span className={nftItemName} title={outcome.name}>
                  {outcome.name}
                </span>
              )}
            </span>
          );
        }
        if (outcome?.status === 'unavailable') {
          return (
            <span key={item.tokenId} className={nftItemUnavailable} title={`token ${item.tokenId}`}>
              metadata unavailable
            </span>
          );
        }
        return null;
      })}
    </div>
  );
}

function NftContractRow({
  chainId,
  holding,
  previewItems,
  metadata,
}: {
  chainId: number;
  holding: NftContractHolding;
  previewItems: readonly NftMetadataItem[];
  metadata: Map<string, NftMetadataOutcome> | undefined;
}) {
  return (
    <div className={nftRow}>
      <div className={nftRowHead}>
        <TypedLink
          to={`/chain/${chainId}/contract/${holding.contract}`}
          className={linkStyle}
          title={holding.contract}
        >
          {cellText(holding.contract)}
        </TypedLink>
        <Badge variant="default" size="sm">
          {holding.standard === 'erc721' ? 'ERC-721' : 'ERC-1155'}
        </Badge>
        <span>{heldCountText(holding)}</span>
      </div>
      <div className={nftRowMeta}>
        {holding.sampleIds.length > 0 && (
          <span title={holding.sampleIds.join(', ')}>
            {holding.sampleIds.map(shortTokenId).join(', ')}
            {holding.heldCount > holding.sampleIds.length
              ? ` +${holding.heldCount - holding.sampleIds.length} more`
              : ''}
          </span>
        )}
        <span>last activity block {formatNumber(holding.lastActivityBlock)}</span>
        {holding.standard === 'erc1155' && holding.dataInconsistent && (
          <span className={nftInconsistent}>
            more units sent than received within the window — affected ids shown as not held
          </span>
        )}
      </div>
      <NftItemPreviews items={previewItems} metadata={metadata} />
    </div>
  );
}

type NftHoldingsProps = {
  transfers: readonly TokenTransfer[];
  address: string;
  chainId: number;
  loading: boolean;
};

export default function NftHoldings({ transfers, address, chainId, loading }: NftHoldingsProps) {
  const metaTokens = useMemo(
    () => [
      ...new Set(
        transfers
          .filter(transfer => transfer.standard === 'erc20-or-erc721')
          .map(transfer => transfer.token.toLowerCase()),
      ),
    ],
    [transfers],
  );
  const tokenMetas = useTokenMetas(chainId, metaTokens);
  const classifyShared = useCallback(
    (token: string): SharedTokenClass => {
      const meta = tokenMetas[token.toLowerCase()];
      if (meta?.decimals !== undefined) return 'erc20';
      if (meta?.symbol !== undefined) return 'erc721';
      return 'unknown';
    },
    [tokenMetas],
  );
  const aggregated = useMemo(
    () => aggregateNftHoldings(transfers, address, classifyShared),
    [transfers, address, classifyShared],
  );

  const preview = useMemo(() => {
    const items: NftMetadataItem[] = [];
    const byContract = new Map<string, NftMetadataItem[]>();
    let totalOwnedItems = 0;
    for (const holding of aggregated.holdings) {
      totalOwnedItems += holding.heldCount;
      if (items.length >= NFT_METADATA_PREVIEW_LIMIT) continue;
      const ids =
        holding.standard === 'erc721'
          ? holding.heldIds
          : holding.balances.map(balance => balance.tokenId);
      const own: NftMetadataItem[] = [];
      for (const tokenId of ids) {
        if (items.length >= NFT_METADATA_PREVIEW_LIMIT) break;
        const item: NftMetadataItem = {
          contract: holding.contract,
          tokenId,
          standard: holding.standard,
        };
        items.push(item);
        own.push(item);
      }
      byContract.set(holding.contract.toLowerCase(), own);
    }
    return { items, byContract, totalOwnedItems };
  }, [aggregated]);

  const nftMetadata = useNftMetadata(chainId, preview.items);

  if (loading && transfers.length === 0) return null;
  if (aggregated.holdings.length === 0) return null;

  return (
    <InfoItem label="NFT Holdings (discovered)">
      <div>
        {aggregated.holdings.map(holding => (
          <NftContractRow
            key={`${holding.standard}:${holding.contract.toLowerCase()}`}
            chainId={chainId}
            holding={holding}
            previewItems={preview.byContract.get(holding.contract.toLowerCase()) ?? []}
            metadata={nftMetadata}
          />
        ))}
        {preview.totalOwnedItems > preview.items.length && (
          <p className={nftNote}>
            showing first {NFT_METADATA_PREVIEW_LIMIT} of {formatNumber(preview.totalOwnedItems)}{' '}
            held items
          </p>
        )}
        {aggregated.unclassifiedTransfers > 0 && (
          <p className={nftNote}>
            {aggregated.unclassifiedTransfers} transfer
            {aggregated.unclassifiedTransfers === 1 ? '' : 's'} with unresolved token standard
            (ERC-20 vs ERC-721) excluded.
          </p>
        )}
        <p className={nftCaveat}>
          Discovered from the scanned transfer window — may be incomplete.
        </p>
      </div>
    </InfoItem>
  );
}
