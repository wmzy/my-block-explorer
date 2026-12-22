import { toast } from 'haze-ui';

import { formatNumber } from '@/util/format';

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
  const blocks = `blocks ${
    data.fromBlock === undefined ? '?' : formatNumber(data.fromBlock)
  } - ${data.toBlock === undefined ? '?' : formatNumber(data.toBlock)}`;
  const truncated =
    data.truncatedToBlock !== undefined
      ? ` — toBlock exceeds chain head ${formatNumber(data.truncatedToBlock)} — truncated`
      : '';
  if (data.started) {
    toast.success(`Indexing started: ${blocks}${truncated}`);
    return;
  }
  toast.success(
    `Range created: ${blocks}${data.startError ? ` — not started: ${data.startError}` : ''}${truncated}`,
  );
};
