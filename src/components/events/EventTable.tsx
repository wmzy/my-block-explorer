/**
 * EventTable component - displays contract events with pagination, sorting, and filtering
 * Integrates with events API endpoints for real-time data display
 */

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { cx } from '@linaria/core';
import { ErrorState } from '@/components/ui/ErrorState';
import { errorMessage } from '@/util/errorHandler';
import { useGenerationGuard } from '@/util/useGenerationGuard';
import { EventFilterPanel, type EventFilterState } from './EventFilterPanel';
import { get } from '@/util/http';
import { getApiBase } from '@/util/apiBase';
import { parseStrictInteger } from '@/util/validation';
import type { SortConfig, SortMetrics } from '@/util/sorting-optimization';
import { argFiltersQueryParam, hasActiveEventFilters } from './eventTable/filters';
import { normalizeApiEvents } from './eventTable/normalize';
import { EventRow } from './eventTable/EventRow';
import {
  EventTableEmptyState,
  EventTableErrorFrame,
  EventTableLoadingFrame,
  LoadingIndicator,
} from './eventTable/EventTableFrames';
import { EventTableHeader } from './eventTable/EventTableHeader';
import { MultiSortControls, SortControls } from './eventTable/SortControls';
import { PaginationControls } from './eventTable/PaginationControls';
import {
  clientSideSort,
  defaultSortOptions,
  EVENT_CLIENT_SORT_MAX_PAGE_SIZE,
  paginateData,
} from './eventTable/sort';
import { tableBody, tableContainer, tableStyle } from './eventTable/styles/tableChrome';
import type {
  ApiEvent,
  EventData,
  EventTableProps,
  FilterState,
  PaginationState,
  SortState,
} from './eventTable/types';

export { EventRow } from './eventTable/EventRow';
export type { EventRowProps } from './eventTable/types';

// Mirrors EXPORT_MAX_ROWS in src/services/EventExportService.ts, enforced by
// the /events/export route in src/routes/events.ts (which 400s above it).
// Keep both values in sync. The backend 400 remains the backstop for cases
// where the client-side total is unknown.
const EXPORT_MAX_ROWS = 100_000;

// Main component
export const EventTable: React.FC<EventTableProps> = ({
  chainId,
  contractAddress,
  initialEvents = [],
  className,
  availableSortOptions = defaultSortOptions,
  defaultPageSize = 50,
  enableMultiSort = true,
  enableCustomPageSize = true,
  enableClientSideSort = true,
  clientSideSortThreshold = 1000,
  abiEvents = [],
  enableDynamicFiltering = false,
  onFiltersChange,
  refreshKey = 0,
}) => {
  const [allEvents, setAllEvents] = useState<EventData[]>(initialEvents);
  const [events, setEvents] = useState<EventData[]>(initialEvents);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pagination, setPagination] = useState<PaginationState>({
    page: 1,
    limit: defaultPageSize,
    total: initialEvents.length,
    hasMore: false,
  });
  const [filters, _setFilters] = useState<FilterState>({});
  const [sort, setSort] = useState<SortState>({
    field: 'blockTimestamp',
    direction: 'desc',
  });

  // Enhanced sorting state
  const [multiSort, setMultiSort] = useState<SortConfig[]>([]);
  const [currentSortField, setCurrentSortField] = useState<string>('blockTimestamp');
  const [showAdvancedSort, setShowAdvancedSort] = useState(false);

  // Enhanced pagination state
  const [pageInput, setPageInput] = useState<string>('');
  const [totalPages, setTotalPages] = useState<number>(1);

  // Performance monitoring state — per-sort facts straight from the sorter's
  // metrics (no global history: the deleted SortingPerformanceMonitor kept a
  // process-lifetime buffer whose averages mixed pages and sessions).
  const [sortingMetrics, setSortingMetrics] = useState<SortMetrics | null>(null);
  const [showPerformanceInfo, setShowPerformanceInfo] = useState(false);

  // Enhanced filtering state
  const [dynamicFilters, setDynamicFilters] = useState<EventFilterState>({});

  // Raw-log disclosure: which rows are expanded. Detail rows render only
  // while their key is in the set (lazy), and keys survive sort/pagination
  // re-orders because they are the row identity (tx hash + log index).
  const [expandedRawLogs, setExpandedRawLogs] = useState<ReadonlySet<string>>(new Set());

  const toggleRawLog = useCallback((key: string) => {
    setExpandedRawLogs(prev => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }, []);

  // Determine if we should use client-side sorting
  // Use pagination.total (server-reported count) instead of allEvents.length (loaded data)
  // This prevents incorrect total count when only a page of data is loaded
  //
  // The branch also has to be a set it can actually HOLD: it paginates and
  // sorts locally, so the whole reported total must fit in one server
  // response. The events route caps pageSize at 1000, so a total above
  // that can never be fetched whole — that case stays server-paginated
  // rather than silently rendering an unreachable last page.
  const shouldUseClientSideSort =
    enableClientSideSort &&
    pagination.total > 0 &&
    pagination.total <= clientSideSortThreshold &&
    pagination.total <= EVENT_CLIENT_SORT_MAX_PAGE_SIZE;

  // Request-race guard (util/useGenerationGuard): every fetchEvents call
  // CLAIMS a fresh monotonic id, and each async setState below is gated on
  // the id still being current. When a slower earlier request (previous
  // page, old sort) resolves after a newer one, its response is discarded
  // instead of clobbering rows that no longer match the pagination/sort
  // state. The hook's unmount cleanup invalidates in-flight responses so
  // they never setState on a dead component.
  const requestGuard = useGenerationGuard();

  // API call function
  const fetchEvents = useCallback(
    async (
      cursor?: string,
      targetPage?: number,
      totalOverride?: number,
      // The filters THIS request must carry. Apply passes the just-applied
      // set explicitly: setDynamicFilters only lands on the next render, so
      // the dynamicFilters this closure still holds is the previous one.
      requestFilters?: EventFilterState,
    ) => {
      const effectiveFilters = requestFilters ?? dynamicFilters;
      const requestId = requestGuard.claim();
      setLoading(true);
      setError(null);

      try {
        const currentPage = targetPage ?? pagination.page;
        // The client-side branch paginates and sorts the rows it HOLDS,
        // and its threshold is the server-reported total — so the request
        // must cover that whole set. Asking for `pagination.limit` (50)
        // left `allEvents` holding one truncated server page while
        // `total` reported more: with 60 events the footer read
        // "Page 1 / 2", Next only bumped the page number, and page 2
        // sliced rows 50..60 out of a 50-row array — an empty page whose
        // last 10 events were unreachable. Server-side pagination keeps
        // asking for one page, which is all it renders.
        const pageSize = totalOverride ?? (shouldUseClientSideSort
          ? Math.min(Math.max(pagination.total, 1), EVENT_CLIENT_SORT_MAX_PAGE_SIZE)
          : pagination.limit);
        const queryParams = new URLSearchParams({
          // API pagination is offset+limit; the table keeps its 1-based
          // page state and translates at the transport boundary.
          offset: ((currentPage - 1) * pageSize).toString(),
          limit: pageSize.toString(),
          sort: sort.direction,
          sortBy: sort.field,
        });

        // Add multi-sort support
        if (enableMultiSort && multiSort.length > 0) {
          queryParams.set(
            'multiSort',
            JSON.stringify(
              multiSort.map(s => ({
                field: s.key,
                direction: s.direction,
                type: s.type,
                priority: s.priority,
              })),
            ),
          );
        }

        if (cursor) {
          queryParams.set('cursor', cursor);
        }

        // Add basic filters
        Object.entries(filters).forEach(([key, value]) => {
          if (value !== undefined && value !== '') {
            queryParams.set(key, value.toString());
          }
        });

        // Dynamic filters: eventName + block range ride along as dedicated
        // params, and ABI arg filters are serialized as `argFilters` JSON so
        // matching runs server-side over the full indexed set instead of only
        // the loaded page.
        if (effectiveFilters.eventName) {
          queryParams.set('eventName', effectiveFilters.eventName);
        }
        if (effectiveFilters.fromBlock !== undefined) {
          queryParams.set('fromBlock', effectiveFilters.fromBlock.toString());
        }
        if (effectiveFilters.toBlock !== undefined) {
          queryParams.set('toBlock', effectiveFilters.toBlock.toString());
        }
        const argFilters = argFiltersQueryParam(effectiveFilters.abiFilters);
        if (argFilters) {
          queryParams.set('argFilters', argFilters);
        }

        const url = `/api/chains/${chainId}/contracts/${contractAddress}/events?${queryParams}`;

        const data = await get<{
          events: ApiEvent[];
          total?: number;
          page?: number;
          totalPages?: number;
        }>(url);

        // Superseded by a newer request (or unmounted): discard instead of
        // rendering rows that no longer match the current pagination/sort.
        if (!requestGuard.isCurrent(requestId)) return;

        const normalizedEvents = normalizeApiEvents(data.events ?? []);

        const reportedTotal = data.total ?? data.events.length;
        // The client-side branch can only paginate the rows it HOLDS, and
        // the total is only known from this response — the mount request
        // could not have been sized by it. When the answer says the set
        // spans more than one page and the whole set fits the branch's
        // threshold, re-issue at full width exactly once so `allEvents`
        // really is the set the footer counts. A short first page
        // (reportedTotal > pageSize) is the trigger; the widened request
        // returns pageSize === reportedTotal, so this cannot loop.
        if (
          !cursor &&
          targetPage === undefined &&
          currentPage === 1 &&
          enableClientSideSort &&
          reportedTotal > pageSize &&
          reportedTotal <= Math.min(clientSideSortThreshold, EVENT_CLIENT_SORT_MAX_PAGE_SIZE)
        ) {
          setPagination(prev => ({ ...prev, total: reportedTotal }));
          void fetchEvents(undefined, 1, reportedTotal, requestFilters);
          return;
        }

        if (cursor) {
          setAllEvents(prev => [...prev, ...normalizedEvents]);
        } else {
          setAllEvents(normalizedEvents);
        }

        setPagination(prev => ({
          ...prev,
          total: reportedTotal,
          hasMore: (data.page ?? 1) < (data.totalPages ?? 1),
          totalPages: data.totalPages,
        }));
      } catch (err) {
        if (!requestGuard.isCurrent(requestId)) return;
        console.error('Failed to fetch events:', err);
        setError(errorMessage(err, 'Failed to load events'));
      } finally {
        // Only the newest request owns the loading flag: a superseded
        // request clearing it would un-disable controls mid-flight.
        if (requestGuard.isCurrent(requestId)) {
          setLoading(false);
        }
      }
    },
    [
      chainId,
      contractAddress,
      // Referentially stable (useGenerationGuard memoizes its api object),
      // listed for exhaustive-deps like the values above.
      requestGuard,
      pagination.page,
      pagination.limit,
      // The client-side branch's page size is derived from the reported
      // total, and the widened re-issue reads the threshold/cap, so all
      // three must be able to re-create this request.
      pagination.total,
      shouldUseClientSideSort,
      clientSideSortThreshold,
      sort,
      filters,
      enableClientSideSort,
      enableMultiSort,
      multiSort,
      dynamicFilters,
    ],
  );

  // Initial load + refresh when refreshKey changes
  useEffect(() => {
    fetchEvents();
  }, [chainId, contractAddress, refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Limit/sort changes refetch — except on mount, where the initial-load
  // effect above already issued the identical request (initialEvents
  // pre-populating allEvents makes the gate below pass, which used to
  // produce two identical fetches on mount).
  const skipFirstSortEffectRef = useRef(true);
  useEffect(() => {
    if (skipFirstSortEffectRef.current) {
      skipFirstSortEffectRef.current = false;
      return;
    }
    if (allEvents.length > 0) {
      fetchEvents();
    }
  }, [pagination.limit, sort.field, sort.direction]); // eslint-disable-line react-hooks/exhaustive-deps

  // Enhanced sorting handlers
  const handleSort = (field: string) => {
    const newDirection = sort.field === field && sort.direction === 'asc' ? 'desc' : 'asc';
    setSort({ field, direction: newDirection });
    setCurrentSortField(field);

    if (!shouldUseClientSideSort) {
      // For server-side sorting, reset and fetch new data
      setEvents([]);
      setPagination(prev => ({ ...prev, page: 1, nextCursor: undefined }));
      fetchEvents(undefined, 1);
    } else {
      // For client-side sorting, just reset to first page
      setPagination(prev => ({ ...prev, page: 1 }));
    }
  };

  const handleSortFieldChange = (field: string) => {
    setCurrentSortField(field);
    const sortOption = availableSortOptions.find(option => option.key === field);
    const direction = sortOption?.defaultDirection ?? 'asc';
    setSort({ field, direction });

    if (!shouldUseClientSideSort) {
      // For server-side sorting, reset and fetch new data
      setEvents([]);
      setPagination(prev => ({ ...prev, page: 1, nextCursor: undefined }));
      fetchEvents(undefined, 1);
    } else {
      // For client-side sorting, just reset to first page
      setPagination(prev => ({ ...prev, page: 1 }));
    }
  };

  const handleSortDirectionChange = (direction: 'asc' | 'desc') => {
    setSort(prev => ({ ...prev, direction }));

    if (!shouldUseClientSideSort) {
      // For server-side sorting, reset and fetch new data
      setEvents([]);
      setPagination(prev => ({ ...prev, page: 1, nextCursor: undefined }));
      fetchEvents(undefined, 1);
    } else {
      // For client-side sorting, just reset to first page
      setPagination(prev => ({ ...prev, page: 1 }));
    }
  };

  const handlePageSizeChange = (newLimit: number) => {
    setPagination(prev => ({ ...prev, limit: newLimit, page: 1 }));

    if (!shouldUseClientSideSort) {
      // For server-side pagination, fetch new data
      setEvents([]);
      fetchEvents(undefined, 1);
    }
    // For client-side pagination, the useEffect will handle the update
  };

  const addToMultiSort = () => {
    if (!enableMultiSort) return;

    const sortOption = availableSortOptions.find(option => option.key === currentSortField);
    if (!sortOption) return;

    const existingIndex = multiSort.findIndex(s => s.key === currentSortField);
    let newMultiSort: SortConfig[];

    if (existingIndex >= 0) {
      // Toggle direction if already exists
      newMultiSort = [...multiSort];
      newMultiSort[existingIndex] = {
        ...newMultiSort[existingIndex],
        direction: newMultiSort[existingIndex].direction === 'asc' ? 'desc' : 'asc',
      };
    } else {
      // Add new sort
      const newSortConfig: SortConfig = {
        key: currentSortField,
        direction: sortOption.defaultDirection ?? 'asc',
        type: sortOption.type,
        priority: multiSort.length,
      };
      newMultiSort = [...multiSort, newSortConfig];
    }

    setMultiSort(newMultiSort);
  };

  const removeFromMultiSort = (key: string) => {
    setMultiSort(prev => prev.filter(s => s.key !== key));
  };

  const clearMultiSort = () => {
    setMultiSort([]);
  };

  const applyMultiSort = () => {
    if (multiSort.length === 0) return;

    // Use the highest priority sort as the primary sort
    const primarySort = multiSort.sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0))[0];
    setSort({ field: primarySort.key, direction: primarySort.direction });

    if (!shouldUseClientSideSort) {
      // For server-side sorting, reset and fetch new data
      setEvents([]);
      setPagination(prev => ({ ...prev, page: 1, nextCursor: undefined }));
      fetchEvents(undefined, 1);
    } else {
      // For client-side sorting, just reset to first page
      setPagination(prev => ({ ...prev, page: 1 }));
    }
  };

  // Enhanced pagination handlers
  const handleNextPage = () => {
    if (shouldUseClientSideSort) {
      // Client-side pagination - just update page state
      const nextPage = pagination.page + 1;
      setPagination(prev => ({ ...prev, page: nextPage }));
    } else {
      // Server-side pagination
      if (pagination.nextCursor) {
        fetchEvents(pagination.nextCursor);
      } else {
        const nextPage = pagination.page + 1;
        setPagination(prev => ({ ...prev, page: nextPage }));
        setEvents([]);
        fetchEvents(undefined, nextPage);
      }
    }
  };

  const handlePrevPage = () => {
    if (shouldUseClientSideSort) {
      // Client-side pagination - just update page state
      const prevPage = Math.max(1, pagination.page - 1);
      setPagination(prev => ({ ...prev, page: prevPage }));
    } else {
      // Server-side pagination
      const prevPage = Math.max(1, pagination.page - 1);
      setPagination(prev => ({ ...prev, page: prevPage }));
      setEvents([]);
      fetchEvents(undefined, prevPage);
    }
  };

  const handleFirstPage = () => {
    if (shouldUseClientSideSort) {
      // Client-side pagination - just update page state
      setPagination(prev => ({ ...prev, page: 1 }));
    } else {
      // Server-side pagination
      setPagination(prev => ({ ...prev, page: 1 }));
      setEvents([]);
      fetchEvents(undefined, 1);
    }
  };

  const handleLastPage = () => {
    if (shouldUseClientSideSort) {
      // Client-side pagination - just update page state
      if (totalPages > 0) {
        setPagination(prev => ({ ...prev, page: totalPages }));
      }
    } else {
      // Server-side pagination
      if (totalPages > 0) {
        setPagination(prev => ({ ...prev, page: totalPages }));
        setEvents([]);
        fetchEvents(undefined, totalPages);
      }
    }
  };

  const handleGoToPage = () => {
    // Strict parse: a page is an addressable offset, and parseInt's prefix
    // acceptance meant '2e' jumped to page 2 (or '3abc' to page 3) —
    // silently showing a page the user never asked for.
    const pageNumber = parseStrictInteger(pageInput);
    if (pageNumber !== null && pageNumber >= 1 && pageNumber <= totalPages) {
      setPagination(prev => ({ ...prev, page: pageNumber }));

      if (!shouldUseClientSideSort) {
        // For server-side pagination, fetch new data
        setEvents([]);
        fetchEvents(undefined, pageNumber);
      }
      setPageInput('');
    }
  };

  const handlePageInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setPageInput(e.target.value);
  };

  const handlePageInputKeyPress = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      handleGoToPage();
    }
  };

  // Calculate pagination info - FIXED to avoid infinite loop
  const calculatePaginationInfo = useCallback(() => {
    const totalPagesCount = Math.ceil(pagination.total / pagination.limit);
    const startIndex = (pagination.page - 1) * pagination.limit + 1;
    const endIndex = Math.min(pagination.page * pagination.limit, pagination.total);

    setTotalPages(totalPagesCount);
    // Update pagination info in state
    setPagination(prev => ({
      ...prev,
      startIndex,
      endIndex,
    }));
  }, [pagination.total, pagination.limit, pagination.page]);

  useEffect(() => {
    calculatePaginationInfo();
  }, [calculatePaginationInfo]);

  useEffect(() => {
    if (shouldUseClientSideSort) {
      // Arg filtering runs server-side (argFilters query param); this block
      // only sorts/paginates the loaded rows for display. The server-reported
      // pagination total stays authoritative.
      const sortResult = clientSideSort(allEvents, multiSort, sort);
      const paginatedData = paginateData(
        sortResult.sortedData,
        pagination.page,
        pagination.limit,
      );

      setEvents(paginatedData);
      // The sorter's own facts for THIS sort (row count, keys applied,
      // duration) — never a wall-clock guess.
      setSortingMetrics(sortResult.metrics);
    } else {
      setEvents(allEvents);
      setSortingMetrics(null);
    }
  }, [allEvents, sort, multiSort, pagination.page, pagination.limit, shouldUseClientSideSort]);

  const handleRetry = () => {
    setError(null);
    fetchEvents();
  };

  // Enhanced filtering handlers
  const handleFilterChange = useCallback(
    (newFilters: EventFilterState) => {
      setDynamicFilters(newFilters);
      onFiltersChange?.(newFilters);
    },
    [onFiltersChange],
  );

  const handleFilterApply = useCallback(
    (appliedFilters: EventFilterState) => {
      setDynamicFilters(appliedFilters);
      onFiltersChange?.(appliedFilters);

      // Reset pagination and refetch with the filters JUST applied — the
      // dynamicFilters state update above is not visible to the fetchEvents
      // closure of this render.
      setPagination(prev => ({ ...prev, page: 1, nextCursor: undefined }));
      fetchEvents(undefined, 1, undefined, appliedFilters);
    },
    [onFiltersChange, fetchEvents],
  );

  // CSV export link carrying the same filters as the table query. The backend
  // replies with Content-Disposition, so the browser saves it as
  // events-{chainId}-{address}-{timestamp}.csv.
  const exportHref = useMemo(() => {
    const params = new URLSearchParams();
    if (dynamicFilters.eventName) {
      params.set('eventName', dynamicFilters.eventName);
    }
    if (dynamicFilters.fromBlock !== undefined) {
      params.set('fromBlock', dynamicFilters.fromBlock.toString());
    }
    if (dynamicFilters.toBlock !== undefined) {
      params.set('toBlock', dynamicFilters.toBlock.toString());
    }
    const argFilters = argFiltersQueryParam(dynamicFilters.abiFilters);
    if (argFilters) {
      params.set('argFilters', argFilters);
    }
    const query = params.toString();
    return `${getApiBase()}/api/chains/${chainId}/contracts/${contractAddress}/events/export${query ? `?${query}` : ''}`;
  }, [chainId, contractAddress, dynamicFilters]);

  // The server-reported total of the current filtered query (set by every
  // fetchEvents response) drives the export preflight. When the response
  // carried no total, pagination.total falls back to the loaded page size —
  // far below the cap — so the button stays enabled and the backend 400
  // remains the backstop, per design.
  const exportExceedsLimit = pagination.total > EXPORT_MAX_ROWS;

  // Degraded mode: with no discovered backend the export href would be a
  // broken same-origin relative link — disable the button instead.
  const backendConnected = getApiBase() !== '';

  const hasActiveFilters = hasActiveEventFilters(dynamicFilters);

  // Render loading state
  if (loading && events.length === 0) {
    return <EventTableLoadingFrame className={className} />;
  }

  // Render error state
  if (error && events.length === 0) {
    return <EventTableErrorFrame className={className} error={error} onRetry={handleRetry} />;
  }

  return (
    <div className={cx(tableContainer, className)}>
      {enableDynamicFiltering && abiEvents.length > 0 && (
        <EventFilterPanel
          abiEvents={abiEvents}
          initialFilters={dynamicFilters}
          onApply={handleFilterApply}
          onFiltersChange={handleFilterChange}
          disabled={loading}
        />
      )}

      {events.length === 0 && !loading ? (
        <EventTableEmptyState hasActiveFilters={hasActiveFilters} />
      ) : (
        <>
          {/* Enhanced Sorting Controls */}
          <SortControls
            currentSortField={currentSortField}
            handleSortFieldChange={handleSortFieldChange}
            availableSortOptions={availableSortOptions}
            sort={sort}
            handleSortDirectionChange={handleSortDirectionChange}
            enableMultiSort={enableMultiSort}
            addToMultiSort={addToMultiSort}
            showAdvancedSort={showAdvancedSort}
            setShowAdvancedSort={setShowAdvancedSort}
            enableCustomPageSize={enableCustomPageSize}
            pageSize={pagination.limit}
            handlePageSizeChange={handlePageSizeChange}
            shouldUseClientSideSort={shouldUseClientSideSort}
            sortingMetrics={sortingMetrics}
            showPerformanceInfo={showPerformanceInfo}
            setShowPerformanceInfo={setShowPerformanceInfo}
          />

          {/* Advanced Multi-Sort Controls */}
          {showAdvancedSort && enableMultiSort && multiSort.length > 0 && (
            <MultiSortControls
              availableSortOptions={availableSortOptions}
              multiSort={multiSort}
              removeFromMultiSort={removeFromMultiSort}
              clearMultiSort={clearMultiSort}
              applyMultiSort={applyMultiSort}
            />
          )}

          <table className={tableStyle}>
            <EventTableHeader sort={sort} handleSort={handleSort} />
            <tbody className={tableBody}>
              {events.map((event, index) => {
                // Row identity for the disclosure: tx hash + log index is the
                // primary key of the indexed row (index only as a fallback for
                // rows supplied without a logIndex).
                const rowKey = `${event.transactionHash}-${event.logIndex ?? index}`;
                return (
                  <EventRow
                    key={rowKey}
                    event={event}
                    rowKey={rowKey}
                    chainId={chainId}
                    emitterFallback={contractAddress}
                    isExpanded={expandedRawLogs.has(rowKey)}
                    onToggle={toggleRawLog}
                  />
                );
              })}
            </tbody>
          </table>

          {/* Loading indicator for pagination */}
          {loading && events.length > 0 && <LoadingIndicator message="Loading more events..." />}

          {/* Error overlay for pagination errors */}
          {error && events.length > 0 && (
            <ErrorState message="Error loading more events" onRetry={handleRetry} />
          )}

          {/* Enhanced Pagination controls */}
          <PaginationControls
            pagination={pagination}
            totalPages={totalPages}
            pageRowCount={events.length}
            loading={loading}
            handleFirstPage={handleFirstPage}
            handlePrevPage={handlePrevPage}
            handleNextPage={handleNextPage}
            handleLastPage={handleLastPage}
            pageInput={pageInput}
            handlePageInputChange={handlePageInputChange}
            handlePageInputKeyPress={handlePageInputKeyPress}
            handleGoToPage={handleGoToPage}
            exportExceedsLimit={exportExceedsLimit}
            backendConnected={backendConnected}
            exportHref={exportHref}
          />
        </>
      )}
    </div>
  );
};

export default EventTable;
