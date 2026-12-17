import type { Address, AbiEvent } from 'viem';
import type { EventFilterState } from '../EventFilterPanel';

export type EventData = {
  blockNumber: number;
  // null when the block timestamp could not be fetched; rendered as a placeholder
  blockTimestamp: string | null;
  transactionHash: `0x${string}`;
  eventName: string;
  // false until the event's block finalizes and reorg reconciliation
  // verifies the log; undefined when the API omits the field
  isFinalized?: boolean | null;
  from?: string;
  to?: string;
  value?: string;
  // Raw log fields carried straight from the indexed contract_events row.
  // All nullable: rows written before a field existed (or rows supplied
  // via initialEvents) legitimately lack them, and the raw-log disclosure
  // degrades honestly instead of erroring.
  logIndex?: number | null;
  // The emitting contract of the log (indexing fetches logs by contract
  // address, so this is normally the table's own contractAddress)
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
  // Enhanced filtering props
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

// One row of the events API response, before normalizeApiEvents flattens it
// into an EventData row.
export type ApiEvent = {
  decodedArgs?: string | Record<string, unknown>;
  blockTimestamp?: number | string | null;
  isFinalized?: boolean | null;
  [key: string]: unknown;
};

// Memoized table row: the toggle cell, the data cells, and the lazy
// disclosure row, exactly as the former inline map body rendered them.
// React.memo over {event, rowKey, chainId, emitterFallback, isExpanded,
// onToggle} means a single disclosure toggle re-renders only that row —
// event objects keep their identity across renders (expandedRawLogs is
// separate state) and onToggle (toggleRawLog) is a stable useCallback.
export type EventRowProps = {
  event: EventData;
  // Row identity (tx hash + log index), doubling as the disclosure key.
  rowKey: string;
  chainId: number;
  // Rendered as the emitter fallback when the row lacks contractAddress.
  emitterFallback: Address;
  isExpanded: boolean;
  onToggle: (key: string) => void;
};
