import type { ChangeEvent, KeyboardEvent } from 'react';
import { pageInfoStyle } from '@/components/ui/DataTable';
import { formatNumber } from '@/util/format';
import { t, useLocale } from '@/i18n';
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
  useLocale();
  return (
    <div className={paginationContainer}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
        <div className={pageInfoStyle}>
          {t('contractEvents.pagination.showing', {
            start: pagination.startIndex ?? 1,
            end: pagination.endIndex ?? pageRowCount,
            total: pagination.total,
          })}
        </div>

        {totalPages > 1 && (
          <div className={pageInfo}>
            {t('contractEvents.pagination.pageOf', {
              page: pagination.page,
              total: totalPages,
            })}
          </div>
        )}
      </div>

      <div className={paginationControls}>
        <button
          className={paginationButton}
          onClick={handleFirstPage}
          disabled={pagination.page <= 1 || loading}
          title={t('contractEvents.pagination.firstPageTitle')}
        >
          ⇤
        </button>

        <button
          className={paginationButton}
          onClick={handlePrevPage}
          disabled={pagination.page <= 1 || loading}
          title={t('contractEvents.pagination.prevPageTitle')}
        >
          ←
        </button>

        {totalPages > 1 && (
          <>
            <div className={paginationSeparator} />

            <div className={goToPageContainer}>
              <span className={controlLabelStyle}>{t('contractEvents.pagination.goTo')}</span>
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
                {t('contractEvents.pagination.go')}
              </button>
            </div>

            <div className={paginationSeparator} />
          </>
        )}

        <button
          className={paginationButton}
          onClick={handleNextPage}
          disabled={(!pagination.hasMore && pagination.page >= totalPages) || loading}
          title={t('contractEvents.pagination.nextPageTitle')}
        >
          →
        </button>

        {totalPages > 1 && (
          <button
            className={paginationButton}
            onClick={handleLastPage}
            disabled={pagination.page >= totalPages || loading}
            title={t('contractEvents.pagination.lastPageTitle')}
          >
            ⇥
          </button>
        )}

        {pagination.total > 0 && (
          <>
            {exportExceedsLimit && (
              <span className={exportLimitNotice}>
                {t('contractEvents.pagination.exportLimitNotice', {
                  total: formatNumber(pagination.total),
                })}
              </span>
            )}
            {!backendConnected && (
              <span className={exportLimitNotice}>
                {t('contractEvents.pagination.backendNotConnected')}
              </span>
            )}
            <a
              className={exportCsvButton}
              {...(exportExceedsLimit || !backendConnected
                ? {}
                : { href: exportHref, download: true })}
              aria-disabled={exportExceedsLimit || !backendConnected ? true : undefined}
            >
              {t('contractEvents.pagination.exportCsv')}
            </a>
          </>
        )}
      </div>
    </div>
  );
}
