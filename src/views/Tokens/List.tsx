// Token directory page (/chain/:chainId/tokens): the curated known-token
// list of the chain UNION tokens opened in this browser (localStorage) —
// never presented as a complete registry; the caveat line renders in every
// state, including the empty one. Entirely browser-side: ONE Multicall3
// batch enriches every row with runtime symbol/name/decimals/totalSupply
// (curation entries are display hints only — the same honesty rule as
// config/knownTokens), prices ride the existing DefiLlama spot batch, so
// there is no backend dependency and backend-offline is irrelevant here.
// ?q= filters client-side over the resolved symbol/name/address and rides
// the URL (Contracts/List debounce + settle-guard pattern), so filtered
// views are shareable links.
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
import { EmptyState, ErrorState } from '@/components/ui/ErrorState';
import { TableSkeleton } from '@/components/ui/LoadingState';
import { PageContainer, PageHeader } from '@/components/ui/PageLayout';
import { PageCoverageBadge } from '@/views/PageCoverageBadge';
import { getChainInfo, getChainName } from '@/config/chains';
import { parseChainIdParam } from '@/util/chainParam';
import { chainRedirect } from '@/views/chainNav';
import { UnsupportedChainState } from '@/views/Home/UnsupportedChainState';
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

// Token cell: linked symbol, full name under it, address hash below
// (Contracts/List's address-cell convention).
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

// Filter effect count, shown only while a filter is active.
const filterCountNote = css`
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text-muted);
  margin-top: var(--haze-space-2);
`;

/** The caveat rendered in every state — pinned verbatim for the page tests. */
export const DIRECTORY_CAVEAT =
  'Known tokens on this chain — a curated list plus tokens opened in this browser. Not a complete registry.';

// Search params: ?q= is the client-side filter (any string is a legal
// query, so plain optional() — no catch needed). Exported for the page
// tests (Contracts/List convention).
export const searchSchema = z.object({ q: z.string().optional() });

/** One enriched, display-ready row (runtime reads first, hints as fallback). */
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

  // The ?q= filter box (shared directory debounce; no offset to strip —
  // the directory is one bounded page).
  const qFilter = useDebouncedQueryParam('q', qParam, setSearch);

  // Directory rows: curated ∪ viewed, read from localStorage at mount and
  // on chain switches (navigating to a token page and back remounts this
  // view, so a fresh visit re-reads; the token page records through
  // services/tokenDirectory's recordViewedToken).
  const rows = useMemo(
    () => (chainInfo !== null ? directoryRowsForChain(currentChainId) : []),
    [chainInfo, currentChainId],
  );
  const addresses = useMemo(() => rows.map(row => row.address), [rows]);
  const addressesKey = useMemo(() => tokenDirectoryAddressesKey(addresses), [addresses]);

  // Enrichment runs for the rendered chain even when unsupported (the
  // disabled key chainId 0 settles an empty page without a request); the
  // unsupported branch below renders before any table does.
  const readsQuery = useTokenDirectoryReads(chainInfo !== null ? currentChainId : 0, addresses);

  // Settle guard (Contracts/List pattern): only a payload whose own echo
  // matches the rendered (chain, address set) is trusted — anything else
  // renders as pending, never as someone else's directory. A fetch error
  // outranks the pending look (the error state explains the wait).
  const readsData = readsQuery.data;
  const pageMatchesArgs =
    readsData?.chainId === currentChainId && readsData?.addressesKey === addressesKey;
  const reads = pageMatchesArgs ? readsData.reads : undefined;

  // Prices for the whole directory in one DefiLlama spot batch; unknown
  // chain/token settles an empty map without any network (the price cell
  // then renders blank — USD is strictly an enhancement).
  const prices = useTokenUsdPrices(chainInfo !== null ? currentChainId : 0, addresses);

  // Display rows: runtime reads replace the display hints (chain truth),
  // the ERC-20 claim appears only when decimals AND totalSupply responded
  // (the address-page overview rule), and the price snapshot rides along.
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

  // The table paints only on a settle whose echo matches the rendered
  // directory — during a re-key (storage grew, chain switched) the pending
  // look renders the skeleton, never hint-only rows posing as enriched.
  const rowsVisible = !showSkeleton && readsQuery.error === undefined && visibleRows.length > 0;

  // Chain switches replace the current entry (Transactions/List pattern);
  // a ?q= filter legitimately survives — another chain may hold the same
  // symbol.
  const handleChainChange = (newChainId: number) =>
    chainRedirect(router, newChainId, '/tokens', { replace: true });

  if (chainInfo === null) {
    return (
      <>
        <TopNavigation currentChainId={currentChainId} onChainChange={handleChainChange} />
        <PageContainer>
          {/* Unsupported-chain deep link: recovery CTAs instead of a bare
              error (Home/Blocks/Transactions pattern). */}
          <UnsupportedChainState chainId={currentChainId} />
        </PageContainer>
      </>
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
            chainInfo={`${getChainName(currentChainId)} • Chain ID: ${currentChainId}`}
          />
          <div className={toolbarActions}>
            <div className={filterBox}>
              <Input
                placeholder="Filter by symbol, name or address..."
                value={qFilter.value}
                onChange={e => qFilter.setValue(e.target.value)}
              />
            </div>
            <RefreshButton onClick={refresh} fetching={readsQuery.fetching} />
          </div>
        </div>

        {/* Honesty line under the toolbar — rendered in EVERY state
            (loading, error, empty, table); the copy is DIRECTORY_CAVEAT. */}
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

        {/* Empty directory / empty filter result: a normal business
            outcome, not a failure — the caveat above stays visible either
            way. The copy says exactly how the list grows. */}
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
                // Never a fabricated label: runtime symbol/name first,
                // then the display hints, then the bare address.
                const primaryLabel = row.symbol ?? row.name ?? row.address;
                return (
                  <tr key={row.address}>
                    <td>
                      <div className={tokenCell}>
                        <TypedLink to={tokenHref} className={linkStyle}>
                          {primaryLabel}
                        </TypedLink>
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
                      {/* Provable only: 'ERC-20' when decimals AND
                          totalSupply responded — otherwise an em-dash,
                          never a guessed standard. */}
                      {row.standard ?? '—'}
                    </td>
                    <td>
                      {/* Blank when unavailable (UsdValue's contract) —
                          USD is an enhancement, never a fixture. */}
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
