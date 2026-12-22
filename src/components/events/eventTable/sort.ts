import { multiKeySort, type SortConfig, type SortMetrics } from '@/util/sorting-optimization';
import type { EventData, SortOption, SortState } from './types';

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

export const EVENT_CLIENT_SORT_MAX_PAGE_SIZE = 1000;

export const clientSideSort = (
  data: EventData[],
  sortConfigs: SortConfig[],
  primarySort: SortState,
): { sortedData: EventData[]; metrics: SortMetrics } => {
  let finalSortConfigs: SortConfig[] = [];

  if (sortConfigs.length > 0) {
    finalSortConfigs = sortConfigs.map(config => ({
      ...config,
      type: config.type ?? 'text',
    }));
  } else if (primarySort.field) {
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

  const { rows, metrics } = multiKeySort(data, finalSortConfigs);
  return { sortedData: rows, metrics };
};

export const paginateData = (data: EventData[], page: number, limit: number): EventData[] => {
  const startIndex = (page - 1) * limit;
  const endIndex = startIndex + limit;
  return data.slice(startIndex, endIndex);
};
