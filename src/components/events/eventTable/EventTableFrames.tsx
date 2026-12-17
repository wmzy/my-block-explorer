import { cx } from '@linaria/core';
import { EmptyState, ErrorState } from '@/components/ui/ErrorState';
import { spinnerBase } from '@/components/ui/Button';
import { loadingContainer, loadingSpinner, tableContainer } from './styles/tableChrome';

// Local loading indicator. Not ui/LoadingState: that renders a vertical
// column around a 32px Skeleton pulse with a 200px floor, while this table
// shows a horizontal 24px border-spinner row — too different to swap
// without a visual change. The spinner itself is shared geometry: Button's
// spinnerBase plus this table's size/color deltas (see loadingSpinner).
// Both loading branches share this single component instead of
// duplicating the layout JSX.
export function LoadingIndicator({ message }: { message: string }) {
  return (
    <div className={loadingContainer}>
      <div className={cx(spinnerBase, loadingSpinner)} />
      <span style={{ marginLeft: 12 }}>{message}</span>
    </div>
  );
}

// Whole-pane frames, rendered in place of the table while the first page
// loads or after it failed.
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

// The empty page. hasActiveFilters picks the guidance (hasActiveEventFilters):
// filtered-to-nothing reads differently from nothing indexed.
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
