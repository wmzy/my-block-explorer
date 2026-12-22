import { cx } from '@linaria/core';
import { sortIndicator, tableHeader, tableHeaderCell, tableHeaderCellSortable } from './styles/tableChrome';
import type { SortState } from './types';

function SortIndicator({ field, sort }: { field: string; sort: SortState }) {
  return (
    <span className={sortIndicator}>
      {sort.field === field ? (sort.direction === 'asc' ? '↑' : '↓') : '↕'}
    </span>
  );
}

export function EventTableHeader({
  sort,
  handleSort,
}: {
  sort: SortState;
  handleSort: (field: string) => void;
}) {
  return (
    <thead className={tableHeader}>
      <tr>
        <th scope="col" className={tableHeaderCell} aria-label="Raw log" />
        <th
          className={cx(tableHeaderCell, tableHeaderCellSortable)}
          onClick={() => handleSort('blockNumber')}
        >
          Block
          <SortIndicator field="blockNumber" sort={sort} />
        </th>
        <th
          className={cx(tableHeaderCell, tableHeaderCellSortable)}
          onClick={() => handleSort('blockTimestamp')}
        >
          Time
          <SortIndicator field="blockTimestamp" sort={sort} />
        </th>
        <th
          className={cx(tableHeaderCell, tableHeaderCellSortable)}
          onClick={() => handleSort('eventName')}
        >
          Event
          <SortIndicator field="eventName" sort={sort} />
        </th>
        <th className={tableHeaderCell}>From</th>
        <th className={tableHeaderCell}>To</th>
        <th className={tableHeaderCell}>Value</th>
        <th className={tableHeaderCell}>Tx Hash</th>
      </tr>
    </thead>
  );
}
