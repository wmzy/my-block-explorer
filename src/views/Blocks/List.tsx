import { useEffect, useState } from 'react';
import { css } from '@linaria/core';
import { TypedLink, useMatched, useSearch, useSetSearch } from '@native-router/react';
import { z } from 'zod';

import TopNavigation from '@/components/TopNavigation';
import { Badge } from '@/components/ui/Badge';
import { RefreshButton } from '@/components/ui/RefreshButton';
import { CopyableHash } from '@/components/ui/CopyableHash';
import { DataTable, Pagination, linkStyle, monoStyle } from '@/components/ui/DataTable';
import { EmptyState, ErrorState } from '@/components/ui/ErrorState';
import { TableSkeleton } from '@/components/ui/LoadingState';
import { NewBlocksNotice } from '@/components/ui/NewBlocksNotice';
import { PageContainer, PageHeader } from '@/components/ui/PageLayout';
import { getChainInfo, getChainType } from '@/config/chains';
import { parseChainIdParam } from '@/util/chainParam';
import { chainPageInfo, chainRedirect } from '@/views/chainNav';
import { UnsupportedChainPage } from '@/views/UnsupportedChainPage';
import { useLatestBlocks } from '@/services/chainRpc';
import { useLiveHeadGap } from '@/services/homeFeed';
import { finalityLabelFor, useFinalityHeads } from '@/services/blocks';
import { describeBlockProducer } from '@/util/blockRpcData';
import { cellText, formatNumber, formatRelativeTime } from '@/util/format';
import { gasUsageShare } from '@/util/gasShare';
import { errorMessage } from '@/util/errorHandler';

const LIMIT = 20;

const listToolbar = css`
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: var(--haze-space-3);
  flex-wrap: wrap;
`;

const headerRow = css`
  display: flex;
  align-items: center;
  gap: var(--haze-space-2);
`;

const searchSchema = z.object({
  page: z.coerce.number().int().min(1).catch(1),
});

const blockNumberCell = css`
  display: flex;
  align-items: center;
  gap: var(--haze-space-2);
`;

const minerNotExposedNote = css`
  color: var(--haze-color-text-muted);
`;

export const formatGasUsage = (used: string, limit: string): string => gasUsageShare(used, limit);

const formatMiner = cellText;

export default function BlocksList() {
  const { params, router } = useMatched();
  const setSearch = useSetSearch(searchSchema);
  const { page } = useSearch(searchSchema);

  const currentChainId = parseChainIdParam(params.chainId) ?? 0;
  const chainInfo = getChainInfo(currentChainId);

  const [anchor, setAnchor] = useState<{ chainId: number; head: bigint; at: number } | null>(null);
  const [reanchorPending, setReanchorPending] = useState(false);

  const headQuery = useLatestBlocks(currentChainId, LIMIT);
  const latestBlockNumber = headQuery.data?.latestBlockNumber ?? null;
  const headUpdatedAt = headQuery.dataUpdatedAt;

  const anchored = anchor !== null && anchor.chainId === currentChainId ? anchor : null;

  useEffect(() => {
    if (latestBlockNumber === null || headUpdatedAt === undefined) return;
    const adopt = () => {
      setAnchor({ chainId: currentChainId, head: latestBlockNumber, at: headUpdatedAt });
      setReanchorPending(false);
    };
    if (anchored === null) {
      adopt();
      return;
    }
    if (reanchorPending && anchored.at < headUpdatedAt) adopt();
  }, [anchored, reanchorPending, latestBlockNumber, headUpdatedAt, currentChainId]);

  const rawCursor = anchored !== null ? anchored.head - BigInt((page - 1) * LIMIT) + 1n : undefined;
  const beforeBlock = rawCursor === undefined ? undefined : rawCursor > 1n ? rawCursor : 1n;

  const pageQuery = useLatestBlocks(currentChainId, LIMIT, beforeBlock);

  const query = page === 1 && anchored === null ? headQuery : pageQuery;
  const { data, loading, error, refetch } = query;
  const blocks = data?.blocks ?? [];

  const { newBlockCount } = useLiveHeadGap(
    chainInfo ? currentChainId : 0,
    anchored !== null ? anchored.head : null,
  );

  const finalityHeads = useFinalityHeads(chainInfo ? currentChainId : 0).data;

  const frameHead = anchored?.head ?? latestBlockNumber;

  const oldestBlockNumber = blocks.length > 0 ? BigInt(blocks[blocks.length - 1].number) : null;
  const reachedGenesis = oldestBlockNumber !== null && oldestBlockNumber <= 0n;

  const handleRefresh = () => {
    void setSearch(prev => ({ ...prev, page: '1' }), { replace: true });
    setReanchorPending(true);
    void headQuery.refetch();
  };

  const handleChainChange = (newChainId: number) =>
    chainRedirect(router, newChainId, '/blocks', { replace: true });

  if (!chainInfo) {
    return (
      <UnsupportedChainPage chainId={currentChainId} onChainChange={handleChainChange} />
    );
  }

  return (
    <>
      <TopNavigation currentChainId={currentChainId} onChainChange={handleChainChange} />
      <PageContainer>
        <div className={listToolbar}>
          <div className={headerRow}>
            <PageHeader
              title="Blocks"
              chainInfo={chainPageInfo(currentChainId)}
            />
            {getChainType(currentChainId) === 'testnet' && (
              <Badge variant="warning" size="sm">
                Testnet
              </Badge>
            )}
          </div>
          <RefreshButton onClick={handleRefresh} fetching={headQuery.fetching} />
        </div>

        {loading && <TableSkeleton rows={10} cols={5} />}

        {error && (
          <ErrorState
            message={errorMessage(error, 'Failed to fetch blocks')}
            onRetry={refetch}
          />
        )}

        {!loading && !error && blocks.length === 0 && <EmptyState message="No blocks found" />}

        {blocks.length > 0 && (
          <DataTable caption="Blocks">
            <thead>
              <tr>
                <th>Block</th>
                <th>Age</th>
                <th>Txn</th>
                <th>Gas Used</th>
                <th>Miner</th>
              </tr>
            </thead>
            <tbody>
              {blocks.map(block => {
                const finality = finalityLabelFor(finalityHeads, Number(block.number));
                const producer = describeBlockProducer(block.miner);
                return (
                  <tr key={block.number}>
                    <td>
                      <div className={blockNumberCell}>
                        <TypedLink
                          to={`/chain/${currentChainId}/block/${block.number}`}
                          className={linkStyle}
                        >
                          {formatNumber(BigInt(block.number))}
                        </TypedLink>
                        {finality && (
                          <Badge variant={finality === 'finalized' ? 'default' : 'info'} size="sm">
                            {finality === 'finalized' ? 'Finalized' : 'Safe'}
                          </Badge>
                        )}
                      </div>
                    </td>
                    <td>{block.timestamp ? formatRelativeTime(block.timestamp) : 'N/A'}</td>
                    <td>{block.transactionCount}</td>
                    <td className={monoStyle}>{formatGasUsage(block.gasUsed, block.gasLimit)}</td>
                    <td>
                      {producer.kind === 'validator' ? (
                        <CopyableHash
                          value={producer.address}
                          truncated={formatMiner(producer.address)}
                          href={`/chain/${currentChainId}/address/${producer.address}`}
                        />
                      ) : (
                        <span className={minerNotExposedNote}>
                          Validator not exposed by this chain’s RPC
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </DataTable>
        )}

        {blocks.length > 0 && (
          <NewBlocksNotice
            count={newBlockCount === null ? null : Number(newBlockCount)}
            refreshing={headQuery.fetching}
            onRefresh={handleRefresh}
          />
        )}

        {blocks.length > 0 && (
          <Pagination
            page={page}
            pageInfo={`Page ${page}${
              frameHead !== null ? ` • Latest block: ${formatNumber(Number(frameHead))}` : ''
            }${reachedGenesis ? ' • Reached genesis' : ''}`}
            hasPrev={page > 1}
            hasNext={blocks.length >= LIMIT && !reachedGenesis}
            onPrev={() =>
              void setSearch(prev => ({ ...prev, page: String(Math.max(1, page - 1)) }))}
            onNext={() => void setSearch(prev => ({ ...prev, page: String(page + 1) }))}
            prevLabel="Newer"
            nextLabel="Older"
          />
        )}
      </PageContainer>
    </>
  );
}
