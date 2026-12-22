import type { Address, AbiEvent } from 'viem';
import type { EventFilterState } from '../EventFilterPanel';

export type EventData = {
  blockNumber: number;
  blockTimestamp: string | null;
  transactionHash: `0x${string}`;
  eventName: string;
  isFinalized?: boolean | null;
  from?: string;
  to?: string;
  value?: string;
  logIndex?: number | null;
  contractAddress?: string | null;
  topic0?: string | null;
  topic1?: string | null;
  topic2?: string | null;
  topic3?: string | null;
  data?: string | null;
  [key: string]: unknown;
};

export type EventTableProps = {
  chainId: number;
  contractAddress: Address;
  initialEvents?: EventData[];
  className?: string;
  availableSortOptions?: SortOption[];
  defaultPageSize?: number;
  enableMultiSort?: boolean;
  enableCustomPageSize?: boolean;
  columnConfig?: ColumnConfig[];
  enableClientSideSort?: boolean;
  clientSideSortThreshold?: number;
  abiEvents?: AbiEvent[];
  enableDynamicFiltering?: boolean;
  onFiltersChange?: (filters: EventFilterState) => void;
  refreshKey?: number;
};

export type PaginationState = {
  page: number;
  limit: number;
  total: number;
  hasMore: boolean;
  nextCursor?: string;
  prevCursor?: string;
  totalPages?: number;
  startIndex?: number;
  endIndex?: number;
};

export type FilterState = {
  eventName?: string;
  fromBlock?: number;
  toBlock?: number;
  fromAddress?: string;
  toAddress?: string;
};

export type SortState = {
  field: string;
  direction: 'asc' | 'desc';
};

export type SortOption = {
  key: string;
  label: string;
  type: 'numeric' | 'text' | 'address' | 'timestamp';
  defaultDirection?: 'asc' | 'desc';
  description?: string;
};

export type ColumnConfig = {
  key: string;
  label: string;
  sortable: boolean;
  width?: string;
  visible: boolean;
  priority: number;
};

export type ApiEvent = {
  decodedArgs?: string | Record<string, unknown>;
  blockTimestamp?: number | string | null;
  isFinalized?: boolean | null;
  [key: string]: unknown;
};

export type EventRowProps = {
  event: EventData;
  rowKey: string;
  chainId: number;
  emitterFallback: Address;
  isExpanded: boolean;
  onToggle: (key: string) => void;
};
