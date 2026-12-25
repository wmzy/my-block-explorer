import { toast } from 'haze-ui';

import { formatNumber } from '@/util/format';
import { t } from '@/i18n';

export const CATCHUP_ACTION_LOADING = -3;

export type QuickCreateResponse = {
  rangeId?: number;
  fromBlock?: number | string;
  toBlock?: number | string;
  truncatedToBlock?: number;
  started?: boolean;
  startError?: string;
};

export const quickCreateToast = (data: QuickCreateResponse): void => {
  const blocks = t('contractEvents.ranges.blocksSpan', {
    from: data.fromBlock === undefined ? '?' : formatNumber(data.fromBlock),
    to: data.toBlock === undefined ? '?' : formatNumber(data.toBlock),
  });
  const truncatedHead = data.truncatedToBlock;
  if (data.started) {
    toast.success(
      truncatedHead !== undefined
        ? t('contractEvents.ranges.toast.startedTruncated', {
            blocks,
            head: formatNumber(truncatedHead),
          })
        : t('contractEvents.ranges.toast.started', { blocks }),
    );
    return;
  }
  if (data.startError) {
    toast.success(
      truncatedHead !== undefined
        ? t('contractEvents.ranges.toast.createdNotStartedTruncated', {
            blocks,
            error: data.startError,
            head: formatNumber(truncatedHead),
          })
        : t('contractEvents.ranges.toast.createdNotStarted', {
            blocks,
            error: data.startError,
          }),
    );
    return;
  }
  toast.success(
    truncatedHead !== undefined
      ? t('contractEvents.ranges.toast.createdTruncated', {
          blocks,
          head: formatNumber(truncatedHead),
        })
      : t('contractEvents.ranges.toast.created', { blocks }),
  );
};
