import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { css } from '@linaria/core';
import { z } from 'zod';
import { Alert, Input } from 'haze-ui';
import { useControl } from 'react-use-control';
import { navigate } from '@native-router/core';
import { useRouter, useSearch, useSetSearch, TypedLink } from '@native-router/react';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { ErrorState } from '@/components/ui/ErrorState';
import TopNavigation from '@/components/TopNavigation';
import { getChainName } from '@/config/chains';
import {
  fetchChainSearch,
  fetchSearch,
  type SearchResult,
  type SupportedChainRef,
} from '@/services/search';
import { detectSearchType, sanitizeInput } from '@/util/validation';
import { isBackendUnreachable } from '@/util/http';
import { errorMessage } from '@/util/errorHandler';
import type { EnsDestinations } from '@/services/ensForward';
import {
  openEnsSearchDestination,
  recordSearchLanding,
  resolveEnsForSearch,
} from '@/services/searchDispatch';
import { formatAddress } from '@/util/format';
import { t, useLocale } from '@/i18n';
import { readRememberedChainId } from '@/views/Home/Landing';
import { degradedSearchMessage } from './degradedReasons';
import type { Block, SearchAddressResult, Transaction } from '@/types/blockchain';

const searchSchema = z.object({
  q: z.string().optional().catch(undefined),
  chain: z.coerce.number().int().positive().optional().catch(undefined),
});

const EXAMPLE_CHAIN_ID = 1;

const searchContainer = css`
  max-width: 600px;
  margin: 0 auto;
  padding: var(--haze-space-5);
`;

const searchForm = css`
  display: flex;
  gap: var(--haze-space-3);
  margin-bottom: var(--haze-space-6);

  @media (max-width: 768px) {
    flex-wrap: wrap;

    button {
      flex: 1 1 100%;
    }
  }
`;

const examples = css`
  margin-top: var(--haze-space-4);
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text-secondary);
`;

const exampleBadges = css`
  margin-top: var(--haze-space-2);
  display: flex;
  flex-wrap: wrap;
  gap: var(--haze-space-2);
`;

const exampleBadgeAction = css`
  display: inline-flex;
  padding: 0;
  border: none;
  background: none;
  cursor: pointer;

  &:focus-visible {
    outline: 2px solid var(--haze-color-primary);
    outline-offset: 2px;
    border-radius: var(--haze-radius-sm);
  }
`;

const resultCard = css`
  margin-top: var(--haze-space-6);
`;

const resultActions = css`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--haze-space-2);
  margin-top: var(--haze-space-3);
`;

const searchedOn = css`
  margin-top: var(--haze-space-4);
  padding: var(--haze-space-2) var(--haze-space-3);
  font-size: var(--haze-text-sm);
  font-weight: var(--haze-weight-medium);
  color: var(--haze-color-text);
  background: var(--haze-color-bg-subtle);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-md);
`;

const chainSelector = css`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: var(--haze-space-3);
  margin-top: var(--haze-space-4);
`;

const chainOption = css`
  padding: var(--haze-space-3);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-md);
  cursor: pointer;
  transition: all 0.15s ease;
  text-align: center;

  &:hover {
    border-color: var(--haze-color-primary);
    background-color: var(--haze-color-bg-subtle);
  }

  &:focus-visible {
    border-color: var(--haze-color-primary);
    outline: 2px solid var(--haze-color-primary);
    outline-offset: 2px;
  }
`;

const chainName = css`
  font-weight: var(--haze-weight-medium);
  margin-bottom: var(--haze-space-1);
`;

const chainId = css`
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-secondary);
`;

const suggestionList = css`
  margin-top: var(--haze-space-3);
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-secondary);
  line-height: 1.6;
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-1);
`;

const suggestionLink = css`
  color: var(--haze-color-primary);
  text-decoration: none;
  font-family: var(--haze-font-mono);
  overflow-wrap: anywhere;
  width: fit-content;

  &:hover {
    text-decoration: underline;
  }
`;

const chainFilterInput = css`
  margin-bottom: var(--haze-space-3);
`;

const chainEmpty = css`
  padding: var(--haze-space-4);
  text-align: center;
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text-secondary);
`;

const localContractsNote = css`
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text-secondary);
  margin-bottom: var(--haze-space-3);
`;

const localContractsList = css`
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-2);
`;

const localContractRow = css`
  display: flex;
  align-items: center;
  gap: var(--haze-space-3);
  flex-wrap: wrap;
  padding: var(--haze-space-2) var(--haze-space-3);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-lg);
  text-decoration: none;
  color: var(--haze-color-text);

  &:hover {
    border-color: var(--haze-color-primary);
    background: var(--haze-color-primary-subtle);
  }
`;

const localContractName = css`
  font-weight: var(--haze-weight-medium);
`;

const localContractAddress = css`
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text-secondary);
`;

const localContractChain = css`
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text-secondary);
  margin-left: auto;
`;

// Labels are catalog keys; `t()` runs during render so a locale switch follows.
const exampleQueries = [
  {
    labelKey: 'search.page.example.address',
    value: '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045',
    type: 'address',
  },
  {
    labelKey: 'search.page.example.txHash',
    value: '0x5c504ed432cb51138bcf09aa5e8a410dd4a1e204ef84bfed1be16dfba1b22060',
    type: 'hash',
  },
  { labelKey: 'search.page.example.blockNumber', value: '18000000', type: 'block' },
] as const;

const activateOnKey =
  (handler: () => void) =>
    (e: KeyboardEvent<HTMLElement>): void => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        handler();
      }
    };

const renderSuggestions = (suggestions: string[], chainId: number | null): ReactNode[] => {
  let inTxSection = false;
  let latestBlockNumber: string | null = null;

  return suggestions.map(line => {
    if (chainId === null) return <div key={line}>{line}</div>;

    const blockNumberMatch = line.match(/^Latest block number:\s*(\d+)$/);
    if (blockNumberMatch) {
      latestBlockNumber = blockNumberMatch[1];
      return (
        <TypedLink
          key={line}
          to={`/chain/${chainId}/block/${blockNumberMatch[1]}`}
          className={suggestionLink}
        >
          {line}
        </TypedLink>
      );
    }

    if (/^Latest block hash:\s*0x[a-fA-F0-9]{64}$/.test(line) && latestBlockNumber !== null) {
      return (
        <TypedLink
          key={line}
          to={`/chain/${chainId}/block/${latestBlockNumber}`}
          className={suggestionLink}
        >
          {line}
        </TypedLink>
      );
    }

    if (line === 'Recent transactions:') {
      inTxSection = true;
      return <div key={line}>{line}</div>;
    }

    if (inTxSection && /^0x[a-fA-F0-9]{64}$/.test(line)) {
      return (
        <TypedLink key={line} to={`/chain/${chainId}/tx/${line}`} className={suggestionLink}>
          {line}
        </TypedLink>
      );
    }

    inTxSection = false;
    return <div key={line}>{line}</div>;
  });
};

function EnsDestinationButtons({
  destinations,
  onOpen,
}: {
  destinations: EnsDestinations;
  onOpen: (chainId: number) => void;
}) {
  const { primaryChainId, alternateChainId } = destinations;
  return (
    <div className={resultActions}>
      <Button variant="primary" onClick={() => onOpen(primaryChainId)}>
        {t('search.page.ens.openOn', { chain: getChainName(primaryChainId) })}
      </Button>
      {alternateChainId !== null && (
        <Button variant="outline" onClick={() => onOpen(alternateChainId)}>
          {t('search.page.ens.openOnAlternate', { chain: getChainName(alternateChainId) })}
        </Button>
      )}
    </div>
  );
}

export default function Search() {
  useLocale();
  const [query, setQuery, queryControl] = useControl('');
  const [isSearching, setIsSearching] = useState(false);
  const [result, setResult] = useState<SearchResult | null>(null);
  // The message is a thunk so a live locale switch re-translates what is on screen.
  const [error, setError] = useState<{ message: () => string; onRetry?: () => void } | null>(null);
  const [chainFilter, , chainFilterControl] = useControl('');
  const [ensResolution, setEnsResolution] = useState<{
    name: string;
    address: string;
    destinations: EnsDestinations;
  } | null>(null);
  const [ensError, setEnsError] = useState<{
    name: string;
    kind: 'rpc-error' | 'no-rpc' | 'not-found';
    chainContext?: number | null;
  } | null>(null);
  const [resolvedChainId, setResolvedChainId] = useState<number | null>(null);
  const router = useRouter();
  const setSearch = useSetSearch(searchSchema);
  const { q: qParam, chain } = useSearch(searchSchema);
  const lastConsumedRef = useRef<{ q: string; chain: number | null } | null>(null);

  const resolveEnsName = async (name: string, chainContext?: number | null): Promise<void> => {
    const outcome = await resolveEnsForSearch(name, chainContext);

    if (outcome.status === 'not-found') {
      setEnsError({ name, kind: 'not-found', chainContext });
      return;
    }
    if (outcome.status === 'failed') {
      setEnsError({ name, kind: 'rpc-error', chainContext });
      return;
    }
    if (outcome.status === 'no-rpc') {
      setEnsError({ name, kind: 'no-rpc', chainContext });
      return;
    }

    setEnsResolution({
      name,
      address: outcome.address,
      destinations: outcome.destinations,
    });
  };

  const openEnsResolution = (destinationChainId: number) => {
    if (!ensResolution) return;
    const { name, address } = ensResolution;
    openEnsSearchDestination({ name, address }, destinationChainId, to => {
      navigate(router, to).catch(() => undefined);
    });
    setEnsResolution(null);
  };

  const navigateToSearchResult = (
    type: string,
    data: unknown,
    chainId: number,
    addressSegment: string,
  ) => {
    if (type === 'address') {
      navigate(router, `/chain/${chainId}/address/${addressSegment}`).catch(() => undefined);
    } else if (type === 'transaction') {
      navigate(router, `/chain/${chainId}/tx/${(data as Transaction).hash}`).catch(() => undefined);
    } else if (type === 'block') {
      navigate(router, `/chain/${chainId}/block/${(data as Block).number}`).catch(() => undefined);
    }
  };

  const handleSearch = async (searchQuery = query, pinnedChainId?: number | null) => {
    if (!searchQuery.trim()) return;

    const sanitized = sanitizeInput(searchQuery.trim());
    const searchType = detectSearchType(sanitized);

    const explicitChain = pinnedChainId === undefined ? chain : pinnedChainId;
    const chainRelative = searchType === 'hash' || searchType === 'block';
    const chainContext = chainRelative ? explicitChain : (explicitChain ?? readRememberedChainId());

    setIsSearching(true);
    setError(null);
    setResult(null);
    setEnsResolution(null);
    setEnsError(null);
    setResolvedChainId(null);
    lastConsumedRef.current = {
      q: sanitized,
      chain: pinnedChainId === undefined ? (chain ?? null) : pinnedChainId,
    };

    try {
      if (searchType === 'ens') {
        await resolveEnsName(sanitized, chainContext);
        return;
      }

      const searchResult =
        typeof pinnedChainId === 'number'
          ? await fetchChainSearch(pinnedChainId, sanitized)
          : await fetchSearch(sanitized, chainContext ?? undefined);
      if (!searchResult) return;

      setResult(searchResult);

      const searchedChain = searchResult.needsChain
        ? null
        : (pinnedChainId ?? searchResult.searchedChainId ?? chainContext ?? null);

      const navigatingToResult =
        searchResult.found &&
        searchResult.data !== undefined &&
        (searchResult.type === 'address' ||
          searchResult.type === 'transaction' ||
          searchResult.type === 'block');

      if (searchedChain !== null) {
        setResolvedChainId(searchedChain);
        recordSearchLanding(sanitized, searchedChain);
        if (!navigatingToResult) {
          lastConsumedRef.current = { q: sanitized, chain: searchedChain };
          void setSearch({ q: sanitized, chain: String(searchedChain) }, { replace: true });
        }
      }

      if (navigatingToResult && searchResult.data) {
        const data = searchResult.data as SearchAddressResult | Transaction | Block;
        const targetChain = searchedChain ?? data.chainId;
        navigateToSearchResult(
          searchResult.type,
          data,
          targetChain,
          (data as SearchAddressResult).address,
        );
      }
    } catch (err) {
      setError(
        isBackendUnreachable(err)
          ? {
              message: () => t('search.backendUnreachable'),
              onRetry: () => void handleSearch(searchQuery, pinnedChainId),
            }
          : { message: () => errorMessage(err, t('search.failedFallback')) },
      );
    } finally {
      setIsSearching(false);
    }
  };

  const handleSearchRef = useRef(handleSearch);
  useEffect(() => {
    handleSearchRef.current = handleSearch;
  });
  useEffect(() => {
    if (!qParam) return;
    const consumed = lastConsumedRef.current;
    const urlPair = { q: qParam, chain: chain ?? null };
    if (consumed !== null && consumed.q === urlPair.q && consumed.chain === urlPair.chain) return;
    lastConsumedRef.current = urlPair;
    setQuery(qParam);
    void handleSearchRef.current(qParam);
  }, [qParam, chain, setQuery]);

  const handleChainSelect = async (selectedChainId: number) => {
    if (!query.trim()) return;

    const sanitized = sanitizeInput(query.trim());
    lastConsumedRef.current = { q: sanitized, chain: selectedChainId };
    setIsSearching(true);
    setError(null);

    try {
      const searchResult = await fetchChainSearch(selectedChainId, sanitized);
      if (!searchResult) return;

      setResolvedChainId(selectedChainId);
      recordSearchLanding(sanitized, selectedChainId);

      if (!searchResult.found || !searchResult.data) {
        void setSearch({ q: sanitized, chain: String(selectedChainId) }, { replace: true });
        setError(
          searchResult.degraded
            ? {
                message: () => degradedSearchMessage(searchResult.degradedReasons),
                onRetry: () => void handleChainSelect(selectedChainId),
              }
            : {
                message: () =>
                  t('search.page.noResultsOn', { chain: getChainName(selectedChainId) }),
              },
        );
        return;
      }

      const chainId = searchResult.chainId ?? selectedChainId;

      navigateToSearchResult(searchResult.type, searchResult.data, chainId, sanitized);
    } catch (err) {
      setError(
        isBackendUnreachable(err)
          ? {
              message: () => t('search.backendUnreachable'),
              onRetry: () => void handleChainSelect(selectedChainId),
            }
          : { message: () => errorMessage(err, t('search.failedFallback')) },
      );
    } finally {
      setIsSearching(false);
    }
  };

  const handleExampleClick = (example: string) => {
    setQuery(example);
    void handleSearch(example, EXAMPLE_CHAIN_ID);
  };

  const handleTryAnotherNetwork = async () => {
    if (!query.trim()) return;
    const sanitized = sanitizeInput(query.trim());
    setResolvedChainId(null);
    void setSearch({ q: sanitized }, { replace: true });
    await handleSearch(sanitized, null);
  };

  const navChainId = resolvedChainId ?? chain ?? readRememberedChainId() ?? 1;

  const handleNavChainChange = (newChainId: number) => {
    setResolvedChainId(newChainId);
    if (query.trim()) {
      void handleSearch(query, newChainId);
    } else {
      lastConsumedRef.current = { q: qParam ?? '', chain: newChainId };
      void setSearch(
        { ...(qParam ? { q: qParam } : {}), chain: String(newChainId) },
        { replace: true },
      );
    }
  };

  const allChains: SupportedChainRef[] = result?.supportedChains ?? [];
  const filteredChainRefs = useMemo(() => {
    const filter = chainFilter.trim().toLowerCase();
    if (!filter) return null;
    return (result?.supportedChains ?? []).filter(
      c =>
        c.name.toLowerCase().includes(filter) ||
        String(c.chainId).includes(filter) ||
        c.symbol.toLowerCase().includes(filter),
    );
  }, [chainFilter, result]);
  const visibleChains = filteredChainRefs ?? allChains;

  const localContracts = result?.localContracts;

  const tokenHits = result?.tokenHits;

  const tryAnotherNetwork =
    result && (result.type === 'transaction' || result.type === 'block') ? (
      <Button
        variant="outline"
        className={resultActions}
        onClick={() => void handleTryAnotherNetwork()}
      >
        {t('search.page.tryAnotherNetwork')}
      </Button>
    ) : null;

  return (
    <>
      <TopNavigation currentChainId={navChainId} onChainChange={handleNavChainChange} />
      <div className={searchContainer}>
        <Card>
          <CardHeader>
            <CardTitle>{t('search.page.title')}</CardTitle>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={e => {
                e.preventDefault();
                void handleSearch();
              }}
              className={searchForm}
            >
              <Input
                placeholder={t('search.page.placeholder')}
                value={queryControl}
              />
              <Button
                loading={isSearching}
                disabled={!query.trim() || isSearching}
                onClick={() => void handleSearch()}
              >
                {t('search.submit')}
              </Button>
            </form>

            <div className={examples}>
              <div>{t('search.page.examples')}</div>
              <div className={exampleBadges}>
                {exampleQueries.map((example, index) => (
                  <span
                    key={index}
                    role="button"
                    tabIndex={0}
                    className={exampleBadgeAction}
                    onClick={() => handleExampleClick(example.value)}
                    onKeyDown={activateOnKey(() => handleExampleClick(example.value))}
                  >
                    <Badge variant="default">{t(example.labelKey)}</Badge>
                  </span>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>

        {resolvedChainId !== null && (
          <div className={searchedOn}>
            {t('search.page.searchedOn', { chain: getChainName(resolvedChainId) })}
          </div>
        )}

        {localContracts !== undefined && localContracts.length > 0 && (
          <div className={resultCard}>
            <Card>
              <CardHeader>
                <CardTitle>{t('search.page.localContracts.title')}</CardTitle>
              </CardHeader>
              <CardContent>
                <p className={localContractsNote}>{t('search.page.localContracts.note')}</p>
                <div className={localContractsList}>
                  {localContracts.map(hit => (
                    <TypedLink
                      key={`${hit.chainId}-${hit.address}`}
                      to={`/chain/${hit.chainId}/contract/${hit.address}`}
                      className={localContractRow}
                    >
                      <span className={localContractName}>
                        {hit.name ?? t('search.page.localContracts.unnamed')}
                      </span>
                      <span className={localContractAddress}>{hit.address}</span>
                      {hit.isVerified ? (
                        <Badge variant="success" size="sm">
                          {t('search.page.localContracts.verified')}
                        </Badge>
                      ) : (
                        <Badge variant="default" size="sm">
                          {t('search.page.localContracts.unverified')}
                        </Badge>
                      )}
                      <span className={localContractChain}>{getChainName(hit.chainId)}</span>
                    </TypedLink>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {tokenHits !== undefined && tokenHits.length > 0 && (
          <div className={resultCard}>
            <Card>
              <CardHeader>
                <CardTitle>{t('search.page.tokenHits.title')}</CardTitle>
              </CardHeader>
              <CardContent>
                <p className={localContractsNote}>{t('search.page.tokenHits.note')}</p>
                <div className={localContractsList}>
                  {tokenHits.map(hit => (
                    <TypedLink
                      key={`${hit.chainId}-${hit.address}`}
                      to={
                        hit.source === 'known-token'
                          ? `/chain/${hit.chainId}/token/${hit.address}`
                          : `/chain/${hit.chainId}/address/${hit.address}`
                      }
                      className={localContractRow}
                    >
                      <span className={localContractName}>{hit.matchText}</span>
                      <span className={localContractAddress}>{hit.address}</span>
                      <Badge variant="default" size="sm">
                        {hit.source === 'known-token'
                          ? t('search.page.tokenHits.knownToken')
                          : t('search.page.tokenHits.label')}
                      </Badge>
                      <span className={localContractChain}>{getChainName(hit.chainId)}</span>
                    </TypedLink>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {error && (
          <ErrorState message={error.message()} onRetry={error.onRetry} className={resultCard} />
        )}

        {ensResolution && (
          <div className={resultCard}>
            <Alert variant="success">
              {t('search.ens.resolved', {
                name: ensResolution.name,
                address: formatAddress(ensResolution.address),
              })}
            </Alert>
            <EnsDestinationButtons
              destinations={ensResolution.destinations}
              onOpen={openEnsResolution}
            />
          </div>
        )}

        {ensError && (
          <div className={resultCard}>
            {ensError.kind === 'rpc-error' ? (
              <ErrorState
                message={t('search.ens.failed', { name: ensError.name })}
                onRetry={() => void handleSearch(ensError.name, ensError.chainContext)}
              />
            ) : ensError.kind === 'no-rpc' ? (
              <ErrorState message={t('search.ens.noRpc', { name: ensError.name })} />
            ) : (
              <ErrorState message={t('search.ens.notFound', { name: ensError.name })} />
            )}
          </div>
        )}

        {result && !result.found && !result.needsChain && result.degraded && (
          <div className={resultCard}>
            <ErrorState
              message={degradedSearchMessage(result.degradedReasons)}
              onRetry={() => handleSearch(result.query ?? query)}
            />
            {tryAnotherNetwork}
          </div>
        )}

        {result && !result.found && !result.needsChain && !result.degraded && (
          <div className={resultCard}>
            <ErrorState
              message={
                result.message ?? t('search.page.noResultsFor', { query: result.query ?? query })
              }
            />
            {result.suggestions && result.suggestions.length > 0 && (
              <div className={suggestionList}>
                {renderSuggestions(
                  result.suggestions,
                  result.suggestionsChainId ?? resolvedChainId ?? null,
                )}
              </div>
            )}
            {tryAnotherNetwork}
          </div>
        )}

        {result?.needsChain && result.supportedChains && (
          <Card className={resultCard}>
            <CardHeader>
              <CardTitle>
                {result.scope === 'popular'
                  ? t('search.page.picker.title.popular')
                  : t('search.page.picker.title.select')}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p
                className={css`
                  color: var(--haze-color-text-secondary);
                  margin-bottom: var(--haze-space-4);
                `}
              >
                {t('search.page.picker.prompt')}
              </p>

              <div className={chainFilterInput}>
                <Input
                  placeholder={t('search.page.picker.filterPlaceholder')}
                  value={chainFilterControl}
                />
              </div>

              {visibleChains.length === 0 ? (
                <div className={chainEmpty}>
                  {t('search.page.picker.noMatch', { filter: chainFilter.trim() })}
                </div>
              ) : (
                <div className={chainSelector}>
                  {visibleChains.map(chain => (
                    <div
                      key={chain.chainId}
                      role="button"
                      tabIndex={0}
                      className={chainOption}
                      onClick={() => handleChainSelect(chain.chainId)}
                      onKeyDown={activateOnKey(() => handleChainSelect(chain.chainId))}
                    >
                      <div className={chainName}>{chain.name}</div>
                      <div className={chainId}>
                        {t('search.page.picker.chainMeta', {
                          id: chain.chainId,
                          symbol: chain.symbol,
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </>
  );
}
