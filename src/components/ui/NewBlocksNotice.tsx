import { Button } from './Button';
import { noticeBarStyle } from './noticeBar';
import { formatNumber } from '@/util/format';

type NewBlocksNoticeProps = {
  count: number | null;
  refreshing: boolean;
  onRefresh: () => void;
};

export function NewBlocksNotice({ count, refreshing, onRefresh }: NewBlocksNoticeProps) {
  if (count === null) return null;

  return (
    <div className={noticeBarStyle}>
      <span>
        {formatNumber(count)} new {count === 1 ? 'block' : 'blocks'} —
      </span>
      <Button variant="secondary" size="sm" onClick={onRefresh} disabled={refreshing}>
        Refresh
      </Button>
    </div>
  );
}
