import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { cx } from '@linaria/core';
import { ErrorState } from '@/components/ui/ErrorState';
import { errorMessage } from '@/util/errorHandler';
import { useGenerationGuard } from '@/util/useGenerationGuard';
import { EventFilterPanel, type EventFilterState } from './EventFilterPanel';
import { get } from '@/util/http';
import { getApiBase } from '@/util/apiBase';
import { parseStrictInteger } from '@/util/validation';
import { t, useLocale } from '@/i18n';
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
import { toggledInSet } from '@/util/setMembership';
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

const EXPORT_MAX_ROWS = 100_000;

const EventTable: React.FC<EventTableProps> = ({
  chainId,
  contractAddress,
  initialEvents = [],
  className,
  availableSortOptions: providedSortOptions,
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
  useLocale();
  const availableSortOptions = providedSortOptions ?? defaultSortOptions();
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

  const [multiSort, setMultiSort] = useState<SortConfig[]>([]);
  const [currentSortField, setCurrentSortField] = useState<string>('blockTimestamp');
  const [showAdvancedSort, setShowAdvancedSort] = useState(false);

  const [pageInput, setPageInput] = useState<string>('');
  const [totalPages, setTotalPages] = useState<number>(1);

  const [sortingMetrics, setSortingMetrics] = useState<SortMetrics | null>(null);
  const [showPerformanceInfo, setShowPerformanceInfo] = useState(false);

  const [dynamicFilters, setDynamicFilters] = useState<EventFilterState>({});

  const [expandedRawLogs, setExpandedRawLogs] = useState<ReadonlySet<string>>(new Set());

  const toggleRawLog = useCallback((key: string) => {
    setExpandedRawLogs(prev => toggledInSet(prev, key));
  }, []);

  const shouldUseClientSideSort =
    enableClientSideSort &&
    pagination.total > 0 &&
    pagination.total <= clientSideSortThreshold &&
    pagination.total <= EVENT_CLIENT_SORT_MAX_PAGE_SIZE;

  const requestGuard = useGenerationGuard();

  const fetchEvents = useCallback(
    async (
      cursor?: string,
      targetPage?: number,
      totalOverride?: number,
      requestFilters?: EventFilterState,
    ) => {
      const effectiveFilters = requestFilters ?? dynamicFilters;
      const requestId = requestGuard.claim();
      setLoading(true);
      setError(null);

      try {
        const currentPage = targetPage ?? pagination.page;
        const pageSize = totalOverride ?? (shouldUseClientSideSort
          ? Math.min(Math.max(pagination.total, 1), EVENT_CLIENT_SORT_MAX_PAGE_SIZE)
          : pagination.limit);
        const queryParams = new URLSearchParams({
          offset: ((currentPage - 1) * pageSize).toString(),
          limit: pageSize.toString(),
          sort: sort.direction,
          sortBy: sort.field,
        });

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

        Object.entries(filters).forEach(([key, value]) => {
          if (value !== undefined && value !== '') {
            queryParams.set(key, value.toString());
          }
        });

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

        if (!requestGuard.isCurrent(requestId)) return;

        const normalizedEvents = normalizeApiEvents(data.events ?? []);

        const reportedTotal = data.total ?? data.events.length;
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
        setError(errorMessage(err, t('contractEvents.table.failedLoad')));
      } finally {
        if (requestGuard.isCurrent(requestId)) {
          setLoading(false);
        }
      }
    },
    [
      chainId,
      contractAddress,
      requestGuard,
      pagination.page,
      pagination.limit,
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

  useEffect(() => {
    fetchEvents();
  }, [chainId, contractAddress, refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps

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

  // Any sort change restarts at page 1: server-side refetches, client-side re-slices.
  const resetToFirstPage = () => {
    if (!shouldUseClientSideSort) {
      setEvents([]);
      setPagination(prev => ({ ...prev, page: 1, nextCursor: undefined }));
      fetchEvents(undefined, 1);
    } else {
      setPagination(prev => ({ ...prev, page: 1 }));
    }
  };

  const handleSort = (field: string) => {
    const newDirection = sort.field === field && sort.direction === 'asc' ? 'desc' : 'asc';
    setSort({ field, direction: newDirection });
    setCurrentSortField(field);
    resetToFirstPage();
  };

  const handleSortFieldChange = (field: string) => {
    setCurrentSortField(field);
    const sortOption = availableSortOptions.find(option => option.key === field);
    const direction = sortOption?.defaultDirection ?? 'asc';
    setSort({ field, direction });

    resetToFirstPage();
  };

  const handleSortDirectionChange = (direction: 'asc' | 'desc') => {
    setSort(prev => ({ ...prev, direction }));

    resetToFirstPage();
  };

  const handlePageSizeChange = (newLimit: number) => {
    setPagination(prev => ({ ...prev, limit: newLimit, page: 1 }));

    if (!shouldUseClientSideSort) {
      setEvents([]);
      fetchEvents(undefined, 1);
    }
  };

  const addToMultiSort = () => {
    if (!enableMultiSort) return;

    const sortOption = availableSortOptions.find(option => option.key === currentSortField);
    if (!sortOption) return;

    const existingIndex = multiSort.findIndex(s => s.key === currentSortField);
    let newMultiSort: SortConfig[];

    if (existingIndex >= 0) {
      newMultiSort = [...multiSort];
      newMultiSort[existingIndex] = {
        ...newMultiSort[existingIndex],
        direction: newMultiSort[existingIndex].direction === 'asc' ? 'desc' : 'asc',
      };
    } else {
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

    const primarySort = multiSort.sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0))[0];
    setSort({ field: primarySort.key, direction: primarySort.direction });

    resetToFirstPage();
  };

  const handleNextPage = () => {
    if (shouldUseClientSideSort) {
      const nextPage = pagination.page + 1;
      setPagination(prev => ({ ...prev, page: nextPage }));
    } else {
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
      const prevPage = Math.max(1, pagination.page - 1);
      setPagination(prev => ({ ...prev, page: prevPage }));
    } else {
      const prevPage = Math.max(1, pagination.page - 1);
      setPagination(prev => ({ ...prev, page: prevPage }));
      setEvents([]);
      fetchEvents(undefined, prevPage);
    }
  };

  const handleFirstPage = () => {
    if (shouldUseClientSideSort) {
      setPagination(prev => ({ ...prev, page: 1 }));
    } else {
      setPagination(prev => ({ ...prev, page: 1 }));
      setEvents([]);
      fetchEvents(undefined, 1);
    }
  };

  const handleLastPage = () => {
    if (shouldUseClientSideSort) {
      if (totalPages > 0) {
        setPagination(prev => ({ ...prev, page: totalPages }));
      }
    } else {
      if (totalPages > 0) {
        setPagination(prev => ({ ...prev, page: totalPages }));
        setEvents([]);
        fetchEvents(undefined, totalPages);
      }
    }
  };

  const handleGoToPage = () => {
    const pageNumber = parseStrictInteger(pageInput);
    if (pageNumber !== null && pageNumber >= 1 && pageNumber <= totalPages) {
      setPagination(prev => ({ ...prev, page: pageNumber }));

      if (!shouldUseClientSideSort) {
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

  const calculatePaginationInfo = useCallback(() => {
    const totalPagesCount = Math.ceil(pagination.total / pagination.limit);
    const startIndex = (pagination.page - 1) * pagination.limit + 1;
    const endIndex = Math.min(pagination.page * pagination.limit, pagination.total);

    setTotalPages(totalPagesCount);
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
      const sortResult = clientSideSort(allEvents, multiSort, sort);
      const paginatedData = paginateData(
        sortResult.sortedData,
        pagination.page,
        pagination.limit,
      );

      setEvents(paginatedData);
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

      setPagination(prev => ({ ...prev, page: 1, nextCursor: undefined }));
      fetchEvents(undefined, 1, undefined, appliedFilters);
    },
    [onFiltersChange, fetchEvents],
  );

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

  const exportExceedsLimit = pagination.total > EXPORT_MAX_ROWS;

  const backendConnected = getApiBase() !== '';

  const hasActiveFilters = hasActiveEventFilters(dynamicFilters);

  if (loading && events.length === 0) {
    return <EventTableLoadingFrame className={className} />;
  }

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

          {loading && events.length > 0 && (
            <LoadingIndicator message={t('contractEvents.table.loadingMore')} />
          )}

          {error && events.length > 0 && (
            <ErrorState message={t('contractEvents.table.errorLoadingMore')} onRetry={handleRetry} />
          )}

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
