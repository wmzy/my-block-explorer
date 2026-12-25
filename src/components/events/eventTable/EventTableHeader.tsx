import { cx } from '@linaria/core';
import { sortIndicator, tableHeader, tableHeaderCell, tableHeaderCellSortable } from './styles/tableChrome';
import type { SortState } from './types';
import { t, useLocale } from '@/i18n';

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
  useLocale();
  return (
    <thead className={tableHeader}>
      <tr>
        <th scope="col" className={tableHeaderCell} aria-label={t('contractEvents.header.rawLogAria')} />
        <th
          className={cx(tableHeaderCell, tableHeaderCellSortable)}
          onClick={() => handleSort('blockNumber')}
        >
          {t('contractEvents.header.block')}
          <SortIndicator field="blockNumber" sort={sort} />
        </th>
        <th
          className={cx(tableHeaderCell, tableHeaderCellSortable)}
          onClick={() => handleSort('blockTimestamp')}
        >
          {t('contractEvents.header.time')}
          <SortIndicator field="blockTimestamp" sort={sort} />
        </th>
        <th
          className={cx(tableHeaderCell, tableHeaderCellSortable)}
          onClick={() => handleSort('eventName')}
        >
          {t('contractEvents.header.event')}
          <SortIndicator field="eventName" sort={sort} />
        </th>
        <th className={tableHeaderCell}>{t('contractEvents.header.from')}</th>
        <th className={tableHeaderCell}>{t('contractEvents.header.to')}</th>
        <th className={tableHeaderCell}>{t('contractEvents.header.value')}</th>
        <th className={tableHeaderCell}>{t('contractEvents.header.txHash')}</th>
      </tr>
    </thead>
  );
}
