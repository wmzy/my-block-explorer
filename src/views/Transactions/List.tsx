import { useEffect, useRef, useState } from 'react';
import { css } from '@linaria/core';
import {
  TypedLink,
  useMatched,
  useSearch,
  useSearchParams,
  useSetSearch,
} from '@native-router/react';
import { z } from 'zod';

import TopNavigation from '@/components/TopNavigation';
import { Button } from '@/components/ui/Button';
import { RefreshButton } from '@/components/ui/RefreshButton';
import { CopyableHash } from '@/components/ui/CopyableHash';
import { DataTable, Pagination, linkStyle, monoStyle } from '@/components/ui/DataTable';
import { EmptyState, ErrorState } from '@/components/ui/ErrorState';
import { EnsInline, shortAddress } from '@/components/ui/EnsInline';
import { TableSkeleton } from '@/components/ui/LoadingState';
import { NewBlocksNotice } from '@/components/ui/NewBlocksNotice';
import { noticeBarStyle } from '@/components/ui/noticeBar';
import { TxStatusBadge } from '@/components/ui/TxStatusBadge';
import { PageContainer, PageHeader } from '@/components/ui/PageLayout';
import { getChainInfo, getChainSymbol } from '@/config/chains';
import { parseChainIdParam } from '@/util/chainParam';
import { chainPageInfo, chainRedirect } from '@/views/chainNav';
import { UnsupportedChainPage } from '@/views/UnsupportedChainPage';
import { useLatestTransactions } from '@/services/chainRpc';
import { useLiveHeadGap } from '@/services/homeFeed';
import { useSignaturesBatched } from '@/services/signatures';
import { txCursorFromBlock } from '@/util/blockRpcData';
import { formatHash, formatNumber, formatRelativeTime, formatValue } from '@/util/format';
import { errorMessage } from '@/util/errorHandler';
import {
  TxMethodCell,
  methodColumnStyle,
  pageMethodSelectors,
} from '@/views/Transactions/methodColumn';

const LIMIT = 20;

const ENS_ROW_LIMIT = 25;

const listToolbar = css`
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: var(--haze-space-3);

  @media (max-width: 768px) {
    flex-direction: column;
    align-items: stretch;
  }
`;

const toolbarActions = css`
  display: flex;
  align-items: center;
  gap: var(--haze-space-2);
`;

export const searchSchema = z.object({
  block: z.coerce.number().int().min(0).optional().catch(undefined),
  page: z.coerce.number().int().min(1).catch(1),
});

export type TxAnchorNotice = { kind: 'invalid-block' } | { kind: 'future-anchor'; block: number };

export function resolveAnchorNotice(input: {
  invalidBlockDropped: boolean;
  blockParam: number | undefined;
  liveHead: bigint | null;
}): TxAnchorNotice | null {
  if (input.invalidBlockDropped) return { kind: 'invalid-block' };
  if (
    input.blockParam !== undefined &&
    input.liveHead !== null &&
    BigInt(input.blockParam) > input.liveHead
  ) {
    return { kind: 'future-anchor', block: input.blockParam };
  }
  return null;
}

export function isDroppedBlockParam(
  rawBlockParam: string | null,
  blockParam: number | undefined,
): boolean {
  return rawBlockParam !== null && blockParam === undefined;
}

export default function TransactionsList() {
  const { params, router } = useMatched();
  const setSearch = useSetSearch(searchSchema);
  const { block: blockParam, page: pageParam } = useSearch(searchSchema);
  const [rawSearchParams] = useSearchParams();
  const rawBlockParam = rawSearchParams.get('block');

  const currentChainId = parseChainIdParam(params.chainId) ?? 0;
  const chainInfo = getChainInfo(currentChainId);
  const symbol = getChainSymbol(currentChainId);

  const initialCursor = blockParam !== undefined ? txCursorFromBlock(blockParam) : undefined;
  const [cursorStack, setCursorStack] = useState<readonly (bigint | undefined)[]>([initialCursor]);

  const page = Math.min(pageParam, cursorStack.length);

  const seededCursorRef = useRef(initialCursor);
  useEffect(() => {
    if (seededCursorRef.current === initialCursor) return;
    seededCursorRef.current = initialCursor;
    setCursorStack([initialCursor]);
    if (pageParam !== 1) {
      void setSearch(prev => ({ ...prev, page: '1' }), { replace: true });
    }
  }, [initialCursor, pageParam, setSearch]);

  const [invalidBlockDropped, setInvalidBlockDropped] = useState(false);
  useEffect(() => {
    if (blockParam !== undefined) {
      if (invalidBlockDropped) setInvalidBlockDropped(false);
      return;
    }
    if (rawBlockParam === null || invalidBlockDropped) return;
    setInvalidBlockDropped(true);
    void setSearch(
      prev => {
        const { block: _dropped, ...rest } = prev;
        return rest;
      },
      { replace: true },
    );
  }, [blockParam, rawBlockParam, invalidBlockDropped, setSearch]);

  const headQuery = useLatestTransactions(currentChainId, LIMIT);

  const seedQuery = useLatestTransactions(currentChainId, LIMIT, initialCursor);

  const pageCursor = cursorStack[page - 1];
  const pageQuery = useLatestTransactions(currentChainId, LIMIT, pageCursor);
  const query =
    page === 1 && pageCursor === undefined
      ? headQuery
      : page === 1 && pageCursor === initialCursor
        ? seedQuery
        : pageQuery;
  const { data, loading, error, refetch } = query;
  const transactions = data?.transactions ?? [];

  const methodOutcomes = useSignaturesBatched(pageMethodSelectors(transactions));

  const reanchorInFlightRef = useRef(false);
  const walkNextCursor = data?.nextCursor;
  useEffect(() => {
    if (reanchorInFlightRef.current) return;
    if (cursorStack.length >= pageParam) return;
    if (walkNextCursor !== undefined) {
      setCursorStack(prev => (prev.length >= pageParam ? prev : [...prev, walkNextCursor]));
    } else if (data !== undefined && error === undefined) {
      void setSearch(prev => ({ ...prev, page: String(cursorStack.length) }), { replace: true });
    }
  }, [cursorStack.length, pageParam, walkNextCursor, data, error, setSearch]);

  const goOlder = () => {
    const next = data?.nextCursor;
    if (next === undefined) return;
    setCursorStack(prev => (prev.length > page ? prev : [...prev, next]));
    void setSearch(prevSearch => ({ ...prevSearch, page: String(page + 1) }));
  };

  const goNewer = () => {
    if (page <= 1) return;
    void setSearch(prevSearch => ({ ...prevSearch, page: String(page - 1) }));
  };

  const refreshQuery = initialCursor === undefined ? headQuery : seedQuery;
  const handleRefresh = () => {
    reanchorInFlightRef.current = true;
    setCursorStack([initialCursor]);
    Promise.resolve(setSearch(prev => ({ ...prev, page: '1' }), { replace: true }))
      .catch(() => undefined)
      .finally(() => {
        reanchorInFlightRef.current = false;
      });
    void refreshQuery.refetch();
  };

  const handleShowLatest = () => {
    void setSearch(prev => {
      const { block: _dropped, ...rest } = prev;
      return { ...rest, page: '1' };
    });
  };

  const anchorHead = data?.latestBlockNumber ?? null;

  const { liveHead, newBlockCount } = useLiveHeadGap(
    chainInfo ? currentChainId : 0,
    anchorHead,
  );

  const anchorNotice = resolveAnchorNotice({
    invalidBlockDropped,
    blockParam,
    liveHead,
  });

  const handleChainChange = (newChainId: number) =>
    chainRedirect(router, newChainId, '/transactions', { replace: true });

  const listTitle =
    blockParam !== undefined
      ? `Transactions · anchored at Block #${formatNumber(blockParam)}`
      : 'Transactions';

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
          <PageHeader
            title={listTitle}
            chainInfo={chainPageInfo(currentChainId)}
          />
          <div className={toolbarActions}>
            {blockParam !== undefined && (
              <Button variant="secondary" size="sm" onClick={handleShowLatest}>
                Show latest
              </Button>
            )}
            <RefreshButton onClick={handleRefresh} fetching={refreshQuery.fetching} />
          </div>
        </div>

        {anchorNotice !== null && (
          <div className={noticeBarStyle} role="status">
            {anchorNotice.kind === 'invalid-block'
              ? 'Invalid block parameter ignored — showing latest transactions'
              : `Anchor block ${formatNumber(anchorNotice.block)} has not been produced yet — showing nearest earlier transactions`}
          </div>
        )}

        {loading && <TableSkeleton rows={10} cols={8} />}

        {error && (
          <ErrorState
            message={errorMessage(error, 'Failed to fetch transactions')}
            onRetry={refetch}
          />
        )}

        {!loading && !error && transactions.length === 0 && (
          <EmptyState
            message={
              data?.hasMore === true
                ? 'No transactions in the scanned range — go older to continue'
                : 'No transactions found'
            }
          />
        )}

        {transactions.length > 0 && (
          <DataTable ariaLabel={listTitle}>
            <thead>
              <tr>
                <th>Txn Hash</th>
                <th className={methodColumnStyle}>Method</th>
                <th>Block</th>
                <th>Age</th>
                <th>From</th>
                <th>To</th>
                <th>Value</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {transactions.map((tx, index) => (
                <tr key={tx.hash}>
                  <td>
                    <CopyableHash
                      value={tx.hash}
                      truncated={formatHash(tx.hash)}
                      href={`/chain/${currentChainId}/tx/${tx.hash}`}
                    />
                  </td>
                  <td className={methodColumnStyle}>
                    <TxMethodCell tx={tx} outcomes={methodOutcomes} chainId={currentChainId} />
                  </td>
                  <td>
                    {tx.blockNumber === null ? (
                      'Pending'
                    ) : (
                      <TypedLink
                        to={`/chain/${currentChainId}/block/${tx.blockNumber}`}
                        className={linkStyle}
                      >
                        {formatNumber(BigInt(tx.blockNumber))}
                      </TypedLink>
                    )}
                  </td>
                  <td>{tx.timestamp ? formatRelativeTime(tx.timestamp) : 'N/A'}</td>
                  <td>
                    <EnsInline
                      address={tx.fromAddress}
                      chainId={currentChainId}
                      enabled={index < ENS_ROW_LIMIT}
                    />
                  </td>
                  <td>
                    {tx.toAddress ? (
                      <EnsInline
                        address={tx.toAddress}
                        chainId={currentChainId}
                        enabled={index < ENS_ROW_LIMIT}
                      />
                    ) : (
                      <CopyableHash
                        value={tx.toAddress}
                        truncated={shortAddress(tx.toAddress)}
                        href={`/chain/${currentChainId}/address/${tx.toAddress}`}
                      />
                    )}
                  </td>
                  <td className={monoStyle}>
                    {formatValue(BigInt(tx.value), symbol, chainInfo?.nativeCurrency.decimals ?? 18)}
                  </td>
                  <td>
                    <TxStatusBadge status={tx.status} hasBlock={tx.blockNumber !== null} />
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        )}

        {transactions.length > 0 && (
          <NewBlocksNotice
            count={newBlockCount === null ? null : Number(newBlockCount)}
            refreshing={refreshQuery.fetching}
            onRefresh={handleRefresh}
          />
        )}

        {(transactions.length > 0 || data?.hasMore === true) && (
          <Pagination
            page={page}
            pageInfo={`Page ${page}${
              data?.latestBlockNumber !== undefined
                ? ` • Latest block: ${formatNumber(data.latestBlockNumber)}`
                : ''
            }`}
            hasPrev={page > 1}
            hasNext={data?.hasMore === true}
            onPrev={goNewer}
            onNext={goOlder}
            prevLabel="Newer"
            nextLabel="Older"
          />
        )}
      </PageContainer>
    </>
  );
}
