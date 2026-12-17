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

// Destination actions for a resolved ENS name in the inline notice:
// Ethereum (where the name resolved) is the primary; the chain the search
// ran on is the secondary, shown only when it differs. The click is what
// history records — the chain actually opened, never a default.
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
  // A Control (not a plain value): history-item picks and the header's
  // URL-driven searches set the box programmatically, and haze-ui's Input
  // only follows those through a Control — a plain value prop is initial.
  const [searchQuery, setSearchQuery, searchQueryControl] = useControl('');
  const [loading, setLoading] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  // Recent searches live in this browser only (localStorage), never on the
  // server — the old global history endpoint leaked every visitor's
  // queries to everyone.
  const [history, setHistory] = useState<SearchHistoryEntry[]>(() => readSearchHistory());
  // Inline hint under the search box, cleared as soon as the input changes
  // (see SearchNotice in services/searchDispatch for the kinds).
  const [searchNotice, setSearchNotice] = useState<SearchNotice | null>(null);
  const searchContainerRef = React.useRef<HTMLDivElement>(null);

  const chainInfo = getChainInfo(currentChainId);

  // Query dispatcher for the search box and history items: the shared
  // pipeline in services/searchDispatch, with this island's own router,
  // inline notices and history state wired in as the side-effect ports.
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
    // Legacy entries predate per-chain recording: they re-run on the
    // currently selected chain instead of one they never carried.
    void dispatchQuery(entry.query, entry.chainId ?? currentChainId);
  };

  // Opens a resolved ENS address on the chain the user chose — the moment
  // history records the entry, with the destination actually opened (not
  // the chain the search happened to run on).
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
        // The parent handles dispatch; history is recorded here only for
        // queries whose destination is known up front (address deep-links
        // immediately, block/hash are facts of one chain) — at click time,
        // with the landing chain, through the shared core. ENS is skipped
        // — its destination only exists after resolution — and free text
        // ('unknown') is skipped too: its outcome is unknown until the
        // Search view lands somewhere, and that landing is what records.
        const recorded = recordSearchAtClick(searchQuery, currentChainId);
        if (recorded !== null) setHistory(recorded);
        await onSearch(searchQuery.trim());
      } else {
        await dispatchQuery(searchQuery);
      }
    } catch (error) {
      // A failed dispatch must be visible, not just logged: name what
      // broke. No HTTP response at all (backend offline / not connected)
      // is 'unreachable' with a retry; any other request failure is the
      // data-source wording — neither is ever worded as "no results".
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
                  // No ?chain= on purpose: the query's chain is
                  // unknown (it just missed here), so the Search view
                  // must ask which network to search next instead of
                  // re-running it on this one — the link opens the
                  // network picker.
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
                {/* Legacy entries carry no chain: the badge shows
                    where a click would run them now (the currently
                    selected chain), which is exactly what happens. */}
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
