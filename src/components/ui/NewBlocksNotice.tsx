import { Button } from './Button';
import { noticeBarStyle } from './noticeBar';
import { formatNumber } from '@/util/format';
import { t, tPlural, useLocale } from '@/i18n';

type NewBlocksNoticeProps = {
  count: number | null;
  refreshing: boolean;
  onRefresh: () => void;
};

export function NewBlocksNotice({ count, refreshing, onRefresh }: NewBlocksNoticeProps) {
  useLocale();
  if (count === null) return null;

  return (
    <div className={noticeBarStyle}>
      <span>
        {t('ui.newBlocks.label', {
          count: formatNumber(count),
          unit: tPlural('ui.newBlocks.unit', count),
        })}
      </span>
      <Button variant="secondary" size="sm" onClick={onRefresh} disabled={refreshing}>
        {t('ui.newBlocks.refresh')}
      </Button>
    </div>
  );
}
