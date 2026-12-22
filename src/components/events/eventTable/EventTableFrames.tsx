import { cx } from '@linaria/core';
import { EmptyState, ErrorState } from '@/components/ui/ErrorState';
import { spinnerBase } from '@/components/ui/Button';
import { loadingContainer, loadingSpinner, tableContainer } from './styles/tableChrome';

export function LoadingIndicator({ message }: { message: string }) {
  return (
    <div className={loadingContainer}>
      <div className={cx(spinnerBase, loadingSpinner)} />
      <span style={{ marginLeft: 12 }}>{message}</span>
    </div>
  );
}

export function EventTableLoadingFrame({ className }: { className?: string }) {
  return (
    <div className={cx(tableContainer, className)}>
      <LoadingIndicator message="Loading events..." />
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
  return (
    <div className={cx(tableContainer, className)}>
      <ErrorState message={`Failed to load events: ${error}`} onRetry={onRetry} />
    </div>
  );
}

export function EventTableEmptyState({ hasActiveFilters }: { hasActiveFilters: boolean }) {
  return (
    <EmptyState message="No events found">
      <div>
        {hasActiveFilters
          ? 'No events match the current filters.'
          : 'No events indexed in this range yet.'}
      </div>
    </EmptyState>
  );
}
