import { cx } from '@linaria/core';
import { EmptyState, ErrorState } from '@/components/ui/ErrorState';
import { spinnerBase } from '@/components/ui/Button';
import { loadingContainer, loadingSpinner, tableContainer } from './styles/tableChrome';
import { t, useLocale } from '@/i18n';

export function LoadingIndicator({ message }: { message: string }) {
  return (
    <div className={loadingContainer}>
      <div className={cx(spinnerBase, loadingSpinner)} />
      <span style={{ marginLeft: 12 }}>{message}</span>
    </div>
  );
}

export function EventTableLoadingFrame({ className }: { className?: string }) {
  useLocale();
  return (
    <div className={cx(tableContainer, className)}>
      <LoadingIndicator message={t('contractEvents.frames.loading')} />
    </div>
  );
}

export function EventTableErrorFrame({
  className,
  error,
  onRetry,
}: {
  className?: string;
  error: string;
  onRetry: () => void;
}) {
  useLocale();
  return (
    <div className={cx(tableContainer, className)}>
      <ErrorState message={t('contractEvents.frames.error', { error })} onRetry={onRetry} />
    </div>
  );
}

export function EventTableEmptyState({ hasActiveFilters }: { hasActiveFilters: boolean }) {
  useLocale();
  return (
    <EmptyState message={t('contractEvents.frames.empty')}>
      <div>
        {hasActiveFilters
          ? t('contractEvents.frames.emptyFiltered')
          : t('contractEvents.frames.emptyRange')}
      </div>
    </EmptyState>
  );
}
