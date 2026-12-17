import { formatNumber } from '@/util/format';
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

// The toolbar above the table: primary sort field/direction, multi-sort
// toggles, rows per page, and the client-side sort performance panel.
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
  return (
    <div className={sortControlsContainer}>
      <div className={sortOptionsContainer}>
        <span className={sortLabel}>Sort:</span>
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
          {sort.direction === 'asc' ? '↑ Ascending' : '↓ Descending'}
        </button>

        {enableMultiSort && (
          <>
            <button className={addSortButton} onClick={addToMultiSort}>
              + Add to multi-sort
            </button>
            <button
              className={addSortButton}
              onClick={() => setShowAdvancedSort(!showAdvancedSort)}
            >
              {showAdvancedSort ? 'Hide' : 'Show'} advanced sort
            </button>
          </>
        )}
      </div>

      {enableCustomPageSize && (
        <div className={pageSizeControl}>
          <span className={controlLabelStyle}>Rows per page:</span>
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

      {/* Performance Info Toggle and Display */}
      {shouldUseClientSideSort && sortingMetrics && (
        <div style={{ position: 'relative' }}>
          <button
            className={performanceToggleButton}
            aria-pressed={showPerformanceInfo}
            onClick={() => setShowPerformanceInfo(!showPerformanceInfo)}
          >
            Perf: {sortingMetrics.durationMs.toFixed(1)}
            ms
          </button>

          {showPerformanceInfo && (
            <div className={performanceInfoContainer}>
              <div className={performanceHeader}>
                Sorting performance
                <button
                  className={performanceCloseButton}
                  onClick={() => setShowPerformanceInfo(false)}
                >
                  ×
                </button>
              </div>

              <div className={performanceMetric}>
                <span className={performanceMetricLabel}>Rows:</span>
                <span className={performanceMetricValue}>
                  {formatNumber(sortingMetrics.rowCount)}
                </span>
              </div>

              <div className={performanceMetric}>
                <span className={performanceMetricLabel}>Sort keys:</span>
                <span className={performanceMetricValue}>
                  {sortingMetrics.sortKeys.join(' → ') || 'none'}
                </span>
              </div>

              <div className={performanceMetric}>
                <span className={performanceMetricLabel}>Sort time:</span>
                <span
                  className={performanceMetricValue}
                  data-highlight={sortingMetrics.durationMs < 10 || undefined}
                >
                  {sortingMetrics.durationMs.toFixed(2)} ms
                </span>
              </div>

              <div className={performanceMetric}>
                <span className={performanceMetricLabel}>Sort mode:</span>
                <span className={performanceMetricValue} data-highlight>
                  Client-side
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

// Advanced multi-sort controls: the added sort keys as removable tags, plus
// clear/apply. The parent decides visibility (advanced sort shown and at
// least one key added).
export function MultiSortControls({
  availableSortOptions,
  multiSort,
  removeFromMultiSort,
  clearMultiSort,
  applyMultiSort,
}: MultiSortControlsProps) {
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
        <span className={sortLabel}>Multi-sort:</span>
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
            Clear all
          </button>
          <button className={addSortButton} onClick={applyMultiSort}>
            Apply multi-sort
          </button>
        </div>
      </div>
    </div>
  );
}
