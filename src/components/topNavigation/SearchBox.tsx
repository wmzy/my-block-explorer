import React, { useState, useMemo } from 'react';
import { useRouter } from '@native-router/react';
import { cx } from '@linaria/core';
import { Input, Button } from 'haze-ui';
import { useControl } from 'react-use-control';
import { getChainInfo, getChainName } from '@/config/chains';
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
        Open on {getChainName(primaryChainId)} →
      </button>
      {alternateChainId !== null && (
        <button type="button" className={searchNoticeLink} onClick={() => onOpen(alternateChainId)}>
          on {getChainName(alternateChainId)} →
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
  const [searchQuery, setSearchQuery, searchQueryControl] = useControl('');
  const [loading, setLoading] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [history, setHistory] = useState<SearchHistoryEntry[]>(() => readSearchHistory());
  const [searchNotice, setSearchNotice] = useState<SearchNotice | null>(null);
  const searchContainerRef = React.useRef<HTMLDivElement>(null);

  const chainInfo = getChainInfo(currentChainId);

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
            searchPlaceholder ?? `Search on ${chainInfo?.name ?? 'current chain'}...`
          }
          onKeyDown={e => {
            if (e.key === 'Enter') handleSearch();
            if (e.key === 'Escape') setShowHistory(false);
          }}
        />
        <Button variant="solid" size="md" onClick={handleSearch} disabled={loading}>
          {loading ? '...' : 'Search'}
        </Button>
      </div>

      {searchNotice !== null && (
        <div className={searchNoticeBox}>
          <span>
            {searchNotice.kind === 'miss' &&
              `Hash not found on ${chainInfo?.name ?? 'this chain'} — it may exist on another network`}
            {searchNotice.kind === 'block-miss' &&
              `Block not found on ${chainInfo?.name ?? 'this chain'} — it may exist on another network`}
            {searchNotice.kind === 'failed' &&
              `Search failed on ${chainInfo?.name ?? 'this chain'} — a data source errored`}
            {searchNotice.kind === 'unreachable' &&
              (searchNotice.fallbackNote
                ? `Search unavailable — cannot reach the explorer backend; direct RPC check of ${
                  chainInfo?.name ?? 'this chain'
                } found no match (full cross-chain search requires the backend)`
                : 'Search unavailable — cannot reach the explorer backend')}
            {searchNotice.kind === 'ens-resolved' &&
              `Resolved ${searchNotice.query} → ${formatAddress(searchNotice.address)} on Ethereum`}
            {searchNotice.kind === 'ens-not-found' &&
              `ENS name "${searchNotice.query}" not found (checked on Ethereum)`}
            {searchNotice.kind === 'ens-failed' &&
              `ENS resolution failed for "${searchNotice.query}" — Ethereum RPC did not answer`}
          </span>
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
                Choose a network →
              </button>
            )}
            {searchNotice.kind === 'unreachable' && (
              <button
                type="button"
                className={searchNoticeLink}
                onClick={() => void handleSearch()}
              >
                Retry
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
                Retry
              </button>
            )}
          </span>
        </div>
      )}

      {showHistory && filteredHistory.length > 0 && (
        <div className={historyDropdown}>
          <div className={historyHeader}>
            <span>Recent Searches</span>
            <button type="button" className={historyClearButton} onClick={handleClearHistory}>
              Clear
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
                aria-label={`Remove ${entry.query} from history`}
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
