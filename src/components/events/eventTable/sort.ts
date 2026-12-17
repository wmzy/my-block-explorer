import { multiKeySort, type SortConfig, type SortMetrics } from '@/util/sorting-optimization';
import type { EventData, SortOption, SortState } from './types';

// Default sort options
// SortOption.key must name a REAL EventData field: the sorter's
// extractValue does a literal `obj[key]` walk, so a key that does not
// exist on a row reads undefined for every row and compares equal to
// every other — the column silently stops sorting. These keys used to be
// snake_case (`block_timestamp`, `block_number`, `event_name`,
// `transaction_hash`) while rows are camelCase EventData, so four of the
// five columns — including the default 'Time' — were no-ops in both
// directions. They now name the row fields they claim to sort.
export const defaultSortOptions: SortOption[] = [
  {
    key: 'blockTimestamp',
    label: 'Time',
    type: 'timestamp',
    defaultDirection: 'desc',
    description: 'Sort by block time',
  },
  {
    key: 'blockNumber',
    label: 'Block',
    type: 'numeric',
    defaultDirection: 'desc',
    description: 'Sort by block number',
  },
  {
    key: 'eventName',
    label: 'Event Name',
    type: 'text',
    defaultDirection: 'asc',
    description: 'Sort by event name',
  },
  {
    key: 'from',
    label: 'From',
    type: 'address',
    defaultDirection: 'asc',
    description: 'Sort by sender address',
  },
  {
    key: 'to',
    label: 'To',
    type: 'address',
    defaultDirection: 'asc',
    description: 'Sort by recipient address',
  },
  {
    key: 'value',
    label: 'Value',
    type: 'numeric',
    defaultDirection: 'desc',
    description: 'Sort by transaction value',
  },
  {
    key: 'transactionHash',
    label: 'Tx Hash',
    type: 'text',
    defaultDirection: 'asc',
    description: 'Sort by transaction hash',
  },
];

// The events route caps pageSize at 1000 (routes/events.ts), and the
// client-side-sort threshold is the same 1000. A total above that cap
// therefore cannot be fetched whole, so the branch falls back to
// server-side pagination (see shouldUseClientSideSort) rather than
// promising a set it cannot hold.
export const EVENT_CLIENT_SORT_MAX_PAGE_SIZE = 1000;

// Stable multi-key sort (util/sorting-optimization) behind the table's
// client-side sorting.
export const clientSideSort = (
  data: EventData[],
  sortConfigs: SortConfig[],
  primarySort: SortState,
): { sortedData: EventData[]; metrics: SortMetrics } => {
  // The sorter itself handles the no-config case (returns an unchanged
  // copy), so there is no separate early return here.

  // Prepare sort configurations
  let finalSortConfigs: SortConfig[] = [];

  if (sortConfigs.length > 0) {
    // Use multi-sort configurations
    finalSortConfigs = sortConfigs.map(config => ({
      ...config,
      type: config.type ?? 'text',
    }));
  } else if (primarySort.field) {
    // Use primary sort configuration
    const sortOption = defaultSortOptions.find(opt => opt.key === primarySort.field);
    finalSortConfigs = [
      {
        key: primarySort.field,
        direction: primarySort.direction,
        type: sortOption?.type ?? 'text',
        priority: 0,
      },
    ];
  }

  // Plain stable sort per call — no result cache: the module's old TTL
  // cache needed a key built by serializing every row (O(n) string work)
  // just to skip the O(n log n) sort it was warming for, and a stale hit
  // risked rendering a previous page's rows after a refetch. The returned
  // metrics describe THIS sort and feed the perf panel directly.
  const { rows, metrics } = multiKeySort(data, finalSortConfigs);
  return { sortedData: rows, metrics };
};

export const paginateData = (data: EventData[], page: number, limit: number): EventData[] => {
  const startIndex = (page - 1) * limit;
  const endIndex = startIndex + limit;
  return data.slice(startIndex, endIndex);
};
