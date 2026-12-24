import React, { useState, useMemo } from 'react';
import { useRouter } from '@native-router/react';
import { cx } from '@linaria/core';
import { Input, Button } from 'haze-ui';
import { useControl } from 'react-use-control';
import { getChainInfo, getChainName } from '@/config/chains';
import { t, useLocale } from '@/i18n';
import { sanitizeInput } from '@/util/validation';
import { isBackendUnreachable } from '@/util/http';
import { formatAddress } from '@/util/format';
import {
  openEnsSearchDestination,
  recordSearchAtClick,
  runSearchDispatch,
  type SearchNotice,
} from '@/services/searchDispatch';
import type { EnsDestinations } from '@/services/ensForward';
import {
  clearSearchHistory,
  readSearchHistory,
  removeSearchHistoryEntry,
  type SearchHistoryEntry,
} from '@/services/searchHistory';
import { useClickOutside } from '@/util/useClickOutside';
import { goTo } from './goTo';
import {
  searchArea,
  searchRow,
  searchNoticeBox,
  searchNoticeLink,
  searchNoticeActions,
  historyDropdown,
  historyHeader,
  historyClearButton,
  historyItem,
  historyEntryButton,
  historyRemoveButton,
  historyQuery,
  historyQueryMono,
  historyType,
} from './styles/search';

// Translates a search notice at render time; the old JSX template branches (which left
// empty text nodes otherwise) collapsed into one exhaustive switch. `chainName ===
// undefined` is the old "current chain" wording for a chain the explorer does not know.
function searchNoticeMessage(notice: SearchNotice, chainName: string | undefined): string {
  switch (notice.kind) {
    case 'miss':
      return chainName === undefined
        ? t('search.box.notice.hashMissThisChain')
        : t('search.box.notice.hashMiss', { chain: chainName });
    case 'block-miss':
      return chainName === undefined
        ? t('search.box.notice.blockMissThisChain')
        : t('search.box.notice.blockMiss', { chain: chainName });
    case 'failed':
      return chainName === undefined
        ? t('search.box.notice.failedThisChain')
        : t('search.box.notice.failed', { chain: chainName });
    case 'unreachable':
      if (notice.fallbackNote !== true) return t('search.backendUnreachable');
      return chainName === undefined
        ? t('search.box.notice.unreachableFallbackThisChain')
        : t('search.box.notice.unreachableFallback', { chain: chainName });
    case 'ens-resolved':
      return t('search.ens.resolved', {
        name: notice.query,
        address: formatAddress(notice.address),
      });
    case 'ens-not-found':
      return t('search.ens.notFound', { name: notice.query });
    case 'ens-failed':
      return t('search.ens.failed', { name: notice.query });
  }
}

function EnsDestinationActions({
  destinations,
  onOpen,
}: {
  destinations: EnsDestinations;
  onOpen: (chainId: number) => void;
}) {
  const { primaryChainId, alternateChainId } = destinations;
  return (
    <>
      <button type="button" className={searchNoticeLink} onClick={() => onOpen(primaryChainId)}>
        {t('search.box.ens.openOn', { chain: getChainName(primaryChainId) })}
      </button>
      {alternateChainId !== null && (
        <button type="button" className={searchNoticeLink} onClick={() => onOpen(alternateChainId)}>
          {t('search.box.ens.openOnAlternate', { chain: getChainName(alternateChainId) })}
        </button>
      )}
    </>
  );
}

export function SearchBox({
  currentChainId,
  onSearch,
  searchPlaceholder,
}: {
  currentChainId: number;
  onSearch?: (query: string) => void;
  searchPlaceholder?: string;
}) {
  const router = useRouter();
  useLocale();
  const [searchQuery, setSearchQuery, searchQueryControl] = useControl('');
  const [loading, setLoading] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [history, setHistory] = useState<SearchHistoryEntry[]>(() => readSearchHistory());
  const [searchNotice, setSearchNotice] = useState<SearchNotice | null>(null);
  const searchContainerRef = React.useRef<HTMLDivElement>(null);

  const chainName = getChainInfo(currentChainId)?.name;

  const dispatchQuery = (rawQuery: string, chainId: number = currentChainId) =>
    runSearchDispatch(rawQuery, chainId, {
      navigate: to => goTo(router, to),
      onNotice: setSearchNotice,
      onHistory: setHistory,
    });

  const handleSearchFocus = () => {
    setShowHistory(true);
    setHistory(readSearchHistory());
  };

  useClickOutside(searchContainerRef, () => setShowHistory(false), {
    enabled: showHistory,
  });

  const filteredHistory = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return history;
    return history.filter(item => item.query.toLowerCase().includes(q));
  }, [searchQuery, history]);

  const handleClearHistory = () => {
    setHistory(clearSearchHistory());
  };

  const handleRemoveHistoryEntry = (entry: SearchHistoryEntry) => {
    setHistory(removeSearchHistoryEntry(entry.query, entry.chainId));
  };

  const selectHistoryItem = (entry: SearchHistoryEntry) => {
    setSearchQuery(entry.query);
    setShowHistory(false);
    void dispatchQuery(entry.query, entry.chainId ?? currentChainId);
  };

  const openEnsAddress = (query: string, address: string, targetChainId: number) => {
    setHistory(
      openEnsSearchDestination({ name: query, address }, targetChainId, to => goTo(router, to)),
    );
    setSearchNotice(null);
  };

  const handleSearch = async () => {
    if (!searchQuery.trim()) return;

    setLoading(true);
    setSearchNotice(null);
    try {
      if (onSearch) {
        const recorded = recordSearchAtClick(searchQuery, currentChainId);
        if (recorded !== null) setHistory(recorded);
        await onSearch(searchQuery.trim());
      } else {
        await dispatchQuery(searchQuery);
      }
    } catch (error) {
      const query = sanitizeInput(searchQuery.trim());
      setSearchNotice(
        isBackendUnreachable(error) ? { kind: 'unreachable', query } : { kind: 'failed', query },
      );
      console.error('Search failed:', error);
    } finally {
      setLoading(false);
      setShowHistory(false);
    }
  };

  return (
    <div ref={searchContainerRef} className={searchArea}>
      <div className={searchRow}>
        <Input
          value={searchQueryControl}
          onChange={() => {
            setSearchNotice(null);
          }}
          onFocus={handleSearchFocus}
          placeholder={
            searchPlaceholder ??
            (chainName === undefined
              ? t('search.box.placeholderCurrentChain')
              : t('search.box.placeholder', { chain: chainName }))
          }
          onKeyDown={e => {
            if (e.key === 'Enter') handleSearch();
            if (e.key === 'Escape') setShowHistory(false);
          }}
        />
        <Button variant="solid" size="md" onClick={handleSearch} disabled={loading}>
          {loading ? '...' : t('search.submit')}
        </Button>
      </div>

      {searchNotice !== null && (
        <div className={searchNoticeBox}>
          <span>{searchNoticeMessage(searchNotice, chainName)}</span>
          <span className={searchNoticeActions}>
            {(searchNotice.kind === 'miss' ||
              searchNotice.kind === 'block-miss' ||
              searchNotice.kind === 'failed') && (
              <button
                type="button"
                className={searchNoticeLink}
                onClick={() =>
                  goTo(router, `/search?q=${encodeURIComponent(searchNotice.query)}`)}
              >
                {t('search.box.notice.chooseNetwork')}
              </button>
            )}
            {searchNotice.kind === 'unreachable' && (
              <button
                type="button"
                className={searchNoticeLink}
                onClick={() => void handleSearch()}
              >
                {t('common.retry')}
              </button>
            )}
            {searchNotice.kind === 'ens-resolved' && (
              <EnsDestinationActions
                destinations={searchNotice.destinations}
                onOpen={targetChainId => {
                  openEnsAddress(searchNotice.query, searchNotice.address, targetChainId);
                }}
              />
            )}
            {searchNotice.kind === 'ens-failed' && (
              <button
                type="button"
                className={searchNoticeLink}
                onClick={() => void dispatchQuery(searchNotice.query)}
              >
                {t('common.retry')}
              </button>
            )}
          </span>
        </div>
      )}

      {showHistory && filteredHistory.length > 0 && (
        <div className={historyDropdown}>
          <div className={historyHeader}>
            <span>{t('search.box.history.title')}</span>
            <button type="button" className={historyClearButton} onClick={handleClearHistory}>
              {t('search.box.history.clear')}
            </button>
          </div>
          {filteredHistory.map(entry => (
            <div
              key={`${entry.chainId ?? 'unscoped'}-${entry.query}`}
              className={historyItem}
            >
              <button
                type="button"
                className={historyEntryButton}
                onClick={() => selectHistoryItem(entry)}
              >
                <span style={{ color: 'var(--haze-color-text-muted)' }}>🔍</span>
                <span
                  className={cx(
                    historyQuery,
                    /^0x/.test(entry.query) ? historyQueryMono : undefined,
                  )}
                >
                  {entry.query}
                </span>
                <span className={historyType}>
                  {getChainName(entry.chainId ?? currentChainId)}
                </span>
              </button>
              <button
                type="button"
                className={historyRemoveButton}
                aria-label={t('search.box.history.remove', { query: entry.query })}
                onClick={() => handleRemoveHistoryEntry(entry)}
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
