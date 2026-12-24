import { LoadingState } from '@/components/ui/LoadingState';
import { formatNumber } from '@/util/format';
import { t, useLocale } from '@/i18n';

export function TracedProgress({ settled, total }: { settled: number; total: number }) {
  useLocale();
  return (
    <LoadingState
      message={t('ui.tracedProgress', {
        settled: formatNumber(settled),
        total: formatNumber(total),
      })}
    />
  );
}
