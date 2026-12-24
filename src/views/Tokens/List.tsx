import { useMemo } from 'react';
import { useDebouncedQueryParam } from '@/util/useDebouncedQueryParam';
import { css } from '@linaria/core';
import { TypedLink, useMatched, useSearch, useSetSearch } from '@native-router/react';
import { z } from 'zod';
import { Input } from 'haze-ui';

import TopNavigation from '@/components/TopNavigation';
import { Badge } from '@/components/ui/Badge';
import { CopyableHash } from '@/components/ui/CopyableHash';
import { DataTable, linkStyle } from '@/components/ui/DataTable';
import { TokenLogo } from '@/components/ui/TokenLogo';
import { EmptyState, ErrorState } from '@/components/ui/ErrorState';
import { TableSkeleton } from '@/components/ui/LoadingState';
import { PageContainer, PageHeader } from '@/components/ui/PageLayout';
import { PageCoverageBadge } from '@/views/PageCoverageBadge';
import { getChainInfo } from '@/config/chains';
import { parseChainIdParam } from '@/util/chainParam';
import { chainPageInfo, chainRedirect } from '@/views/chainNav';
import { UnsupportedChainPage } from '@/views/UnsupportedChainPage';
import {
  directoryRowsForChain,
  directoryStandardLabel,
  filterByQuery,
  tokenDirectoryAddressesKey,
  useTokenDirectoryReads,
  type TokenDirectoryRow,
} from '@/services/tokenDirectory';
import { useTokenUsdPrices, type UsdPriceSnapshot } from '@/services/prices';
import { UsdValue } from '@/components/ui/UsdValue';
import {
  filterBox,
  listToolbar,
  sourceNote,
  toolbarActions,
} from '@/components/ui/listToolbar';
import { RefreshButton } from '@/components/ui/RefreshButton';

const tokenCell = css`
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-1);
  align-items: flex-start;
`;

const tokenName = css`
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text-secondary);
`;

const tokenPrimary = css`
  display: flex;
  align-items: center;
  gap: var(--haze-space-2);
  min-width: 0;
`;

const filterCountNote = css`
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text-muted);
  margin-top: var(--haze-space-2);
`;

export const DIRECTORY_CAVEAT =
  'Known tokens on this chain — a curated list plus tokens opened in this browser. Not a complete registry.';

export const searchSchema = z.object({ q: z.string().optional() });

type DisplayRow = {
  address: string;
  symbol: string | null;
  name: string | null;
  provenance: TokenDirectoryRow['provenance'];
  standard: 'ERC-20' | null;
  price: UsdPriceSnapshot | null;
};

export default function TokensList() {
  const { params, router } = useMatched();
  const setSearch = useSetSearch(searchSchema);
  const { q: qParam } = useSearch(searchSchema);

  const currentChainId = parseChainIdParam(params.chainId) ?? 0;
  const chainInfo = getChainInfo(currentChainId);

  const qFilter = useDebouncedQueryParam('q', qParam, setSearch);

  const rows = useMemo(
    () => (chainInfo !== null ? directoryRowsForChain(currentChainId) : []),
    [chainInfo, currentChainId],
  );
  const addresses = useMemo(() => rows.map(row => row.address), [rows]);
  const addressesKey = useMemo(() => tokenDirectoryAddressesKey(addresses), [addresses]);

  const readsQuery = useTokenDirectoryReads(chainInfo !== null ? currentChainId : 0, addresses);

  const readsData = readsQuery.data;
  const pageMatchesArgs =
    readsData?.chainId === currentChainId && readsData?.addressesKey === addressesKey;
  const reads = pageMatchesArgs ? readsData.reads : undefined;

  const prices = useTokenUsdPrices(chainInfo !== null ? currentChainId : 0, addresses);

  const displayRows = useMemo<DisplayRow[]>(
    () =>
      rows.map(row => {
        const rowReads = reads?.get(row.address.toLowerCase());
        const price = prices?.get(row.address.toLowerCase()) ?? null;
        return {
          address: row.address,
          symbol: rowReads?.symbol ?? row.symbol,
          name: rowReads?.name ?? row.name,
          provenance: row.provenance,
          standard: directoryStandardLabel(rowReads),
          price,
        };
      }),
    [rows, reads, prices],
  );

  const visibleRows = useMemo(() => filterByQuery(displayRows, qParam), [displayRows, qParam]);

  const showSkeleton =
    readsQuery.error === undefined &&
    (readsQuery.loading || (readsData !== undefined && !pageMatchesArgs));

  const rowsVisible = !showSkeleton && readsQuery.error === undefined && visibleRows.length > 0;

  const handleChainChange = (newChainId: number) =>
    chainRedirect(router, newChainId, '/tokens', { replace: true });

  if (chainInfo === null) {
    return (
      <UnsupportedChainPage chainId={currentChainId} onChainChange={handleChainChange} />
    );
  }

  const refresh = () => void readsQuery.refetch();

  return (
    <>
      <TopNavigation currentChainId={currentChainId} onChainChange={handleChainChange} />
      <PageContainer>
        <div className={listToolbar}>
          <PageHeader
            title="Tokens"
            chainInfo={chainPageInfo(currentChainId)}
          />
          <div className={toolbarActions}>
            <div className={filterBox}>
              <Input
                placeholder="Filter by symbol, name or address..."
                value={qFilter.control}
              />
            </div>
            <RefreshButton onClick={refresh} fetching={readsQuery.fetching} />
          </div>
        </div>

        <div className={sourceNote}>{DIRECTORY_CAVEAT}</div>

        <PageCoverageBadge
          routePath="/chain/:chainId/tokens"
          sources={[
            {
              level: 'discovered',
              detail:
                'A curated list plus tokens opened in this browser; not a complete on-chain registry.',
            },
            readsQuery.error !== undefined
              ? {
                  level: 'partial',
                  detail:
                    'Runtime enrichment failed — symbol/decimals/supply values for this render are unavailable or fall back to curation hints.',
                }
              : {
                  level: 'cached-immutable',
                  detail: 'Runtime symbol/name/decimals/supply read via one Multicall3 batch.',
                },
            {
              level: 'sampled',
              detail: 'USD values are DefiLlama spot samples, not historical truth.',
            },
          ]}
        />

        {showSkeleton && <TableSkeleton rows={8} cols={4} />}

        {readsQuery.error !== undefined && (
          <ErrorState
            message={
              readsQuery.error instanceof Error
                ? readsQuery.error.message
                : 'Failed to fetch token details'
            }
            onRetry={refresh}
          />
        )}

        {!showSkeleton && readsQuery.error === undefined && visibleRows.length === 0 && (
          <EmptyState
            message={
              qParam !== undefined && qParam !== ''
                ? `No tokens match "${qParam}"`
                : 'No known tokens on this chain yet — open a token page to add it here'
            }
          />
        )}

        {rowsVisible && (
          <DataTable>
            <thead>
              <tr>
                <th>Token</th>
                <th>Standard</th>
                <th>Price</th>
                <th>Source</th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.map(row => {
                const tokenHref = `/chain/${currentChainId}/token/${row.address}`;
                const primaryLabel = row.symbol ?? row.name ?? row.address;
                return (
                  <tr key={row.address}>
                    <td>
                      <div className={tokenCell}>
                        <span className={tokenPrimary}>
                          <TokenLogo
                            chainId={currentChainId}
                            address={row.address}
                            size={20}
                          />
                          <TypedLink to={tokenHref} className={linkStyle}>
                            {primaryLabel}
                          </TypedLink>
                        </span>
                        {row.symbol !== null && row.name !== null && (
                          <span className={tokenName}>{row.name}</span>
                        )}
                        <CopyableHash
                          value={row.address}
                          truncated={row.address}
                          href={tokenHref}
                        />
                      </div>
                    </td>
                    <td>
                      {row.standard ?? '—'}
                    </td>
                    <td>
                      {row.price !== null ? (
                        <UsdValue usd={row.price.usd} price={row.price} />
                      ) : null}
                    </td>
                    <td>
                      <Badge variant={row.provenance === 'curated' ? 'info' : 'default'} size="sm">
                        {row.provenance === 'curated' ? 'Curated' : 'Viewed'}
                      </Badge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </DataTable>
        )}

        {(qParam ?? '') !== '' && rowsVisible && (
          <div className={filterCountNote}>
            {visibleRows.length} of {displayRows.length} tokens match "{qParam}"
          </div>
        )}
      </PageContainer>
    </>
  );
}
