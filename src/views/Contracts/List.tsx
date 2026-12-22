import { useDebouncedQueryParam } from '@/util/useDebouncedQueryParam';
import { css } from '@linaria/core';
import { TypedLink, useMatched, useSearch, useSetSearch } from '@native-router/react';
import { z } from 'zod';
import { Input } from 'haze-ui';

import TopNavigation from '@/components/TopNavigation';
import { Badge } from '@/components/ui/Badge';
import { CopyableHash } from '@/components/ui/CopyableHash';
import { DataTable, Pagination, linkStyle } from '@/components/ui/DataTable';
import { EmptyState, ErrorState } from '@/components/ui/ErrorState';
import {
  filterBox,
  listToolbar,
  sourceNote,
  toolbarActions,
} from '@/components/ui/listToolbar';
import { RefreshButton } from '@/components/ui/RefreshButton';
import { TableSkeleton } from '@/components/ui/LoadingState';
import { PageContainer, PageHeader } from '@/components/ui/PageLayout';
import { PageCoverageBadge } from '@/views/PageCoverageBadge';
import { getChainInfo } from '@/config/chains';
import { parseChainIdParam } from '@/util/chainParam';
import { chainPageInfo, chainRedirect } from '@/views/chainNav';
import { UnsupportedChainPage } from '@/views/UnsupportedChainPage';
import { CONTRACT_DIRECTORY_PAGE_SIZE, useContractDirectory } from '@/services/contractDirectory';
import { formatNumber, formatRelativeTime } from '@/util/format';
import { errorMessage } from '@/util/errorHandler';

const verificationCell = css`
  display: inline-flex;
  align-items: center;
  gap: var(--haze-space-2);
`;

const verificationSourceText = css`
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text-secondary);
`;

export const searchSchema = z.object({
  q: z.string().optional(),
  offset: z.coerce.number().int().min(0).catch(0),
});

export default function ContractsList() {
  const { params, router } = useMatched();
  const setSearch = useSetSearch(searchSchema);
  const { q: qParam, offset } = useSearch(searchSchema);

  const currentChainId = parseChainIdParam(params.chainId) ?? 0;
  const chainInfo = getChainInfo(currentChainId);

  const qFilter = useDebouncedQueryParam('q', qParam, setSearch, {
    extraKeysToStrip: ['offset'],
  });

  const query = useContractDirectory(chainInfo ? currentChainId : 0, qParam, offset);
  const { data, loading, error, refetch, fetching } = query;

  const pageMatchesArgs =
    data?.chainId === currentChainId && data.offset === offset && (data.q ?? '') === (qParam ?? '');
  const contracts = pageMatchesArgs ? data.contracts : [];
  const total = pageMatchesArgs ? data.total : 0;
  const showSkeleton = error === undefined && (loading || (data !== undefined && !pageMatchesArgs));

  const handleChainChange = (newChainId: number) =>
    chainRedirect(router, newChainId, '/contracts', { replace: true });

  const page = Math.floor(offset / CONTRACT_DIRECTORY_PAGE_SIZE) + 1;
  const hasPrev = offset > 0;
  const hasNext = offset + contracts.length < total;

  const goPrev = () => {
    void setSearch(prev => ({
      ...prev,
      offset: String(Math.max(0, offset - CONTRACT_DIRECTORY_PAGE_SIZE)),
    }));
  };

  const goNext = () => {
    if (!hasNext) return;
    void setSearch(prev => ({ ...prev, offset: String(offset + CONTRACT_DIRECTORY_PAGE_SIZE) }));
  };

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
            title="Contracts"
            chainInfo={chainPageInfo(currentChainId)}
          />
          <div className={toolbarActions}>
            <div className={filterBox}>
              <Input
                placeholder="Filter by name or address prefix..."
                value={qFilter.control}
              />
            </div>
            <RefreshButton onClick={() => void refetch()} fetching={fetching} />
          </div>
        </div>

        <div className={sourceNote}>
          Cached contract sources on this explorer — open a contract page to cache more.
        </div>

        <PageCoverageBadge
          routePath="/chain/:chainId/contracts"
          sources={[
            error !== undefined
              ? {
                  level: 'unavailable',
                  detail:
                    'Contract directory: the backend read failed for this render — the cached-contract list is not shown and nothing is claimed about it.',
                }
              : {
                  level: 'cached-immutable',
                  detail:
                    'Lists the contract sources this explorer has cached — not an enumeration of the chain’s verified set.',
                },
          ]}
        />

        {showSkeleton && <TableSkeleton rows={8} cols={4} />}

        {error && (
          <ErrorState
            message={errorMessage(error, 'Failed to fetch contracts')}
            onRetry={refetch}
          />
        )}

        {!showSkeleton && !error && contracts.length === 0 && (
          <EmptyState
            message={
              qParam !== undefined && qParam !== ''
                ? `No cached contracts match "${qParam}"`
                : offset > 0
                  ? 'No cached contracts on this page — go back'
                  : 'No cached contracts yet — open a contract page to cache its source'
            }
          />
        )}

        {contracts.length > 0 && (
          <DataTable>
            <thead>
              <tr>
                <th>Name</th>
                <th>Address</th>
                <th>Verification</th>
                <th>Cached</th>
              </tr>
            </thead>
            <tbody>
              {contracts.map(row => (
                <tr key={row.address}>
                  <td>
                    {row.name !== null ? (
                      <TypedLink
                        to={`/chain/${currentChainId}/contract/${row.address}`}
                        className={linkStyle}
                      >
                        {row.name}
                      </TypedLink>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td>
                    <CopyableHash
                      value={row.address}
                      truncated={row.address}
                      href={`/chain/${currentChainId}/contract/${row.address}`}
                    />
                  </td>
                  <td>
                    <span className={verificationCell}>
                      {row.isVerified ? (
                        <Badge variant="success" size="sm">
                          Verified
                        </Badge>
                      ) : (
                        <Badge variant="default" size="sm">
                          Unverified
                        </Badge>
                      )}
                      {row.isVerified && row.verificationSource !== null && (
                        <span className={verificationSourceText}>{row.verificationSource}</span>
                      )}
                    </span>
                  </td>
                  <td>
                    {row.updatedAt !== null ? (
                      <span title={row.updatedAt}>{formatRelativeTime(row.updatedAt)}</span>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        )}

        {(contracts.length > 0 || hasNext) && (
          <Pagination
            page={page}
            pageInfo={`Page ${page} • ${formatNumber(total)} cached contracts`}
            hasPrev={hasPrev}
            hasNext={hasNext}
            onPrev={goPrev}
            onNext={goNext}
          />
        )}
      </PageContainer>
    </>
  );
}
