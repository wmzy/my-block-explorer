import { toast } from 'haze-ui';

import { formatNumber } from '@/util/format';

// actionLoading sentinels for the form-level actions: -1 manual add, -2
// quick create, -3 catch-up-to-head. Range rows use their rangeId.
export const CATCHUP_ACTION_LOADING = -3;

// Response of POST /ranges/quick: the created range's bounds plus whether
// the backend's auto-start actually kicked indexing off (and why not).
// truncatedToBlock is present when the backend clamped the toBlock to the
// chain head.
export type QuickCreateResponse = {
  rangeId?: number;
  fromBlock?: number | string;
  toBlock?: number | string;
  truncatedToBlock?: number;
  started?: boolean;
  startError?: string;
};

// Success copy for the quick modes: they create AND auto-start, so the
// toast says "indexing started" only when the backend actually did. A
// clamped toBlock is appended so the created bounds are never a surprise.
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
