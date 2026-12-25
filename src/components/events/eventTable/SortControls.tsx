import { formatNumber } from '@/util/format';
import { t, useLocale } from '@/i18n';
import type { SortConfig, SortMetrics } from '@/util/sorting-optimization';
import {
  addSortButton,
  controlLabelStyle,
  multiSortContainer,
  multiSortRemove,
  multiSortTag,
  pageSizeControl,
  performanceCloseButton,
  performanceHeader,
  performanceInfoContainer,
  performanceMetric,
  performanceMetricLabel,
  performanceMetricValue,
  performanceToggleButton,
  sortControlsContainer,
  sortDirectionButton,
  sortLabel,
  sortOptionsContainer,
  sortSelect,
} from './styles/controls';
import type { SortOption, SortState } from './types';

const pageSizeOptions = [10, 20, 50, 100, 200];

type SortControlsProps = {
  currentSortField: string;
  handleSortFieldChange: (field: string) => void;
  availableSortOptions: SortOption[];
  sort: SortState;
  handleSortDirectionChange: (direction: 'asc' | 'desc') => void;
  enableMultiSort: boolean;
  addToMultiSort: () => void;
  showAdvancedSort: boolean;
  setShowAdvancedSort: (show: boolean) => void;
  enableCustomPageSize: boolean;
  pageSize: number;
  handlePageSizeChange: (newLimit: number) => void;
  shouldUseClientSideSort: boolean;
  sortingMetrics: SortMetrics | null;
  showPerformanceInfo: boolean;
  setShowPerformanceInfo: (show: boolean) => void;
};

export function SortControls({
  currentSortField,
  handleSortFieldChange,
  availableSortOptions,
  sort,
  handleSortDirectionChange,
  enableMultiSort,
  addToMultiSort,
  showAdvancedSort,
  setShowAdvancedSort,
  enableCustomPageSize,
  pageSize,
  handlePageSizeChange,
  shouldUseClientSideSort,
  sortingMetrics,
  showPerformanceInfo,
  setShowPerformanceInfo,
}: SortControlsProps) {
  useLocale();
  return (
    <div className={sortControlsContainer}>
      <div className={sortOptionsContainer}>
        <span className={sortLabel}>{t('contractEvents.sort.label')}</span>
        <select
          className={sortSelect}
          value={currentSortField}
          onChange={e => handleSortFieldChange(e.target.value)}
        >
          {availableSortOptions.map(option => (
            <option key={option.key} value={option.key}>
              {option.label}
            </option>
          ))}
        </select>
        <button
          className={sortDirectionButton}
          aria-pressed={sort.direction === 'desc'}
          onClick={() => handleSortDirectionChange(sort.direction === 'asc' ? 'desc' : 'asc')}
        >
          {sort.direction === 'asc'
            ? t('contractEvents.sort.ascending')
            : t('contractEvents.sort.descending')}
        </button>

        {enableMultiSort && (
          <>
            <button className={addSortButton} onClick={addToMultiSort}>
              {t('contractEvents.sort.addMulti')}
            </button>
            <button
              className={addSortButton}
              onClick={() => setShowAdvancedSort(!showAdvancedSort)}
            >
              {showAdvancedSort
                ? t('contractEvents.sort.hideAdvanced')
                : t('contractEvents.sort.showAdvanced')}
            </button>
          </>
        )}
      </div>

      {enableCustomPageSize && (
        <div className={pageSizeControl}>
          <span className={controlLabelStyle}>{t('contractEvents.sort.rowsPerPage')}</span>
          <select
            className={sortSelect}
            value={pageSize}
            onChange={e => handlePageSizeChange(Number(e.target.value))}
          >
            {pageSizeOptions.map(size => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </div>
      )}

      {shouldUseClientSideSort && sortingMetrics && (
        <div style={{ position: 'relative' }}>
          <button
            className={performanceToggleButton}
            aria-pressed={showPerformanceInfo}
            onClick={() => setShowPerformanceInfo(!showPerformanceInfo)}
          >
            {t('contractEvents.sort.perfToggle', {
              ms: sortingMetrics.durationMs.toFixed(1),
            })}
          </button>

          {showPerformanceInfo && (
            <div className={performanceInfoContainer}>
              <div className={performanceHeader}>
                {t('contractEvents.sort.perfHeader')}
                <button
                  className={performanceCloseButton}
                  onClick={() => setShowPerformanceInfo(false)}
                >
                  ×
                </button>
              </div>

              <div className={performanceMetric}>
                <span className={performanceMetricLabel}>
                  {t('contractEvents.sort.perfRows')}
                </span>
                <span className={performanceMetricValue}>
                  {formatNumber(sortingMetrics.rowCount)}
                </span>
              </div>

              <div className={performanceMetric}>
                <span className={performanceMetricLabel}>
                  {t('contractEvents.sort.perfSortKeys')}
                </span>
                <span className={performanceMetricValue}>
                  {sortingMetrics.sortKeys.join(' → ') || t('contractEvents.sort.perfNone')}
                </span>
              </div>

              <div className={performanceMetric}>
                <span className={performanceMetricLabel}>
                  {t('contractEvents.sort.perfSortTime')}
                </span>
                <span
                  className={performanceMetricValue}
                  data-highlight={sortingMetrics.durationMs < 10 || undefined}
                >
                  {sortingMetrics.durationMs.toFixed(2)} ms
                </span>
              </div>

              <div className={performanceMetric}>
                <span className={performanceMetricLabel}>
                  {t('contractEvents.sort.perfSortMode')}
                </span>
                <span className={performanceMetricValue} data-highlight>
                  {t('contractEvents.sort.perfModeClient')}
                </span>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

type MultiSortControlsProps = {
  availableSortOptions: SortOption[];
  multiSort: SortConfig[];
  removeFromMultiSort: (key: string) => void;
  clearMultiSort: () => void;
  applyMultiSort: () => void;
};

export function MultiSortControls({
  availableSortOptions,
  multiSort,
  removeFromMultiSort,
  clearMultiSort,
  applyMultiSort,
}: MultiSortControlsProps) {
  useLocale();
  return (
    <div
      className={sortControlsContainer}
      style={{
        background: 'var(--haze-color-bg-muted)',
        paddingTop: '8px',
        paddingBottom: '8px',
      }}
    >
      <div>
        <span className={sortLabel}>{t('contractEvents.sort.multiSortLabel')}</span>
        <div className={multiSortContainer}>
          {multiSort.map(sortConfig => {
            const option = availableSortOptions.find(opt => opt.key === sortConfig.key);
            return (
              <div className={multiSortTag} key={sortConfig.key}>
                {option?.label ?? sortConfig.key} (
                {sortConfig.direction === 'asc' ? '↑' : '↓'})
                <button
                  className={multiSortRemove}
                  onClick={() => removeFromMultiSort(sortConfig.key)}
                >
                  ×
                </button>
              </div>
            );
          })}
          <button className={addSortButton} onClick={clearMultiSort}>
            {t('contractEvents.sort.clearAll')}
          </button>
          <button className={addSortButton} onClick={applyMultiSort}>
            {t('contractEvents.sort.applyMulti')}
          </button>
        </div>
      </div>
    </div>
  );
}
