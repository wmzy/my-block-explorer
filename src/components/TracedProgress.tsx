import { LoadingState } from '@/components/ui/LoadingState';
import { formatNumber } from '@/util/format';

export function TracedProgress({ settled, total }: { settled: number; total: number }) {
  return (
    <LoadingState
      message={`Traced ${formatNumber(settled)} of ${formatNumber(total)} transactions…`}
    />
  );
}
