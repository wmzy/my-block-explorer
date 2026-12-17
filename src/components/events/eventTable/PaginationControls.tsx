import type { ChangeEvent, KeyboardEvent } from 'react';
import { pageInfoStyle } from '@/components/ui/DataTable';
import { formatNumber } from '@/util/format';
import {
  controlLabelStyle,
  exportCsvButton,
  exportLimitNotice,
  goToPageContainer,
  pageInfo,
  paginationButton,
  paginationContainer,
  paginationControls,
  paginationInput,
  paginationSeparator,
} from './styles/controls';
import type { PaginationState } from './types';

type PaginationControlsProps = {
  pagination: PaginationState;
  totalPages: number;
  // Rows on the current page — the "Showing a–b" fallback while the
  // response's endIndex is not in state yet.
  pageRowCount: number;
  loading: boolean;
  handleFirstPage: () => void;
  handlePrevPage: () => void;
  handleNextPage: () => void;
  handleLastPage: () => void;
  pageInput: string;
  handlePageInputChange: (e: ChangeEvent<HTMLInputElement>) => void;
  handlePageInputKeyPress: (e: KeyboardEvent<HTMLInputElement>) => void;
  handleGoToPage: () => void;
  exportExceedsLimit: boolean;
  backendConnected: boolean;
  exportHref: string;
};

// Pager bar under the table: the "Showing x–y of n" counts, first/prev/next/
// last, the jump-to-page input (when there is more than one page) and the
// CSV export link with its preflight notices.
export function PaginationControls({
  pagination,
  totalPages,
  pageRowCount,
  loading,
  handleFirstPage,
  handlePrevPage,
  handleNextPage,
  handleLastPage,
  pageInput,
  handlePageInputChange,
  handlePageInputKeyPress,
  handleGoToPage,
  exportExceedsLimit,
  backendConnected,
  exportHref,
}: PaginationControlsProps) {
  return (
    <div className={paginationContainer}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
        <div className={pageInfoStyle}>
          Showing {pagination.startIndex ?? 1}-{pagination.endIndex ?? pageRowCount} of{' '}
          {pagination.total} events
        </div>

        {totalPages > 1 && (
          <div className={pageInfo}>
            Page {pagination.page} / {totalPages}
          </div>
        )}
      </div>

      <div className={paginationControls}>
        <button
          className={paginationButton}
          onClick={handleFirstPage}
          disabled={pagination.page <= 1 || loading}
          title="First page"
        >
          ⇤
        </button>

        <button
          className={paginationButton}
          onClick={handlePrevPage}
          disabled={pagination.page <= 1 || loading}
          title="Previous page"
        >
          ←
        </button>

        {totalPages > 1 && (
          <>
            <div className={paginationSeparator} />

            <div className={goToPageContainer}>
              <span className={controlLabelStyle}>Go to:</span>
              <input
                className={paginationInput}
                type="number"
                value={pageInput}
                onChange={handlePageInputChange}
                onKeyPress={handlePageInputKeyPress}
                placeholder={pagination.page.toString()}
                min={1}
                max={totalPages}
              />
              <button
                className={paginationButton}
                onClick={handleGoToPage}
                disabled={!pageInput || loading}
              >
                Go
              </button>
            </div>

            <div className={paginationSeparator} />
          </>
        )}

        <button
          className={paginationButton}
          onClick={handleNextPage}
          disabled={(!pagination.hasMore && pagination.page >= totalPages) || loading}
          title="Next page"
        >
          →
        </button>

        {totalPages > 1 && (
          <button
            className={paginationButton}
            onClick={handleLastPage}
            disabled={pagination.page >= totalPages || loading}
            title="Last page"
          >
            ⇥
          </button>
        )}

        {pagination.total > 0 && (
          <>
            {/* Export preflight: the query total is known here, so
                refuse above the cap up front instead of letting the
                click hit the backend 400. */}
            {exportExceedsLimit && (
              <span className={exportLimitNotice}>
                Too many rows ({formatNumber(pagination.total)}) — narrow the block range
                or filters and export in chunks (limit 100,000 rows).
              </span>
            )}
            {!backendConnected && (
              <span className={exportLimitNotice}>
                Backend not connected — export unavailable.
              </span>
            )}
            <a
              className={exportCsvButton}
              {...(exportExceedsLimit || !backendConnected
                ? {}
                : { href: exportHref, download: true })}
              aria-disabled={exportExceedsLimit || !backendConnected ? true : undefined}
            >
              Export CSV
            </a>
          </>
        )}
      </div>
    </div>
  );
}
