import { multiKeySort, type SortConfig, type SortMetrics } from '@/util/sorting-optimization';
import { t } from '@/i18n';
import type { EventData, SortOption, SortState } from './types';

export const defaultSortOptions = (): SortOption[] => [
  {
    key: 'blockTimestamp',
    label: t('contractEvents.sort.option.time'),
    type: 'timestamp',
    defaultDirection: 'desc',
    description: t('contractEvents.sort.option.timeDesc'),
  },
  {
    key: 'blockNumber',
    label: t('contractEvents.sort.option.block'),
    type: 'numeric',
    defaultDirection: 'desc',
    description: t('contractEvents.sort.option.blockDesc'),
  },
  {
    key: 'eventName',
    label: t('contractEvents.sort.option.eventName'),
    type: 'text',
    defaultDirection: 'asc',
    description: t('contractEvents.sort.option.eventNameDesc'),
  },
  {
    key: 'from',
    label: t('contractEvents.sort.option.from'),
    type: 'address',
    defaultDirection: 'asc',
    description: t('contractEvents.sort.option.fromDesc'),
  },
  {
    key: 'to',
    label: t('contractEvents.sort.option.to'),
    type: 'address',
    defaultDirection: 'asc',
    description: t('contractEvents.sort.option.toDesc'),
  },
  {
    key: 'value',
    label: t('contractEvents.sort.option.value'),
    type: 'numeric',
    defaultDirection: 'desc',
    description: t('contractEvents.sort.option.valueDesc'),
  },
  {
    key: 'transactionHash',
    label: t('contractEvents.sort.option.txHash'),
    type: 'text',
    defaultDirection: 'asc',
    description: t('contractEvents.sort.option.txHashDesc'),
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
    const sortOption = defaultSortOptions().find(opt => opt.key === primarySort.field);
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
