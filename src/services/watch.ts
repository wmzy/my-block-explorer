import { api, get, put, del, withSignal } from '@/util/http';
import { ApiError } from '@/util/apiError';
import { bindQueryFn, createQueryCache, createQueryHook } from '@/util/useQuery';
import type { WatchFeedEvent, WatchSubscriptionView } from '@/types/watch';

export const WATCH_FEED_ITEMS = 10;

type SubscriptionBody = {
  chainId?: unknown;
  address?: unknown;
  label?: unknown;
  lastProcessedBlock?: unknown;
  webhookUrl?: unknown;
  webhookStatus?: unknown;
  webhookLastAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
};

const parseSubscription = (body: SubscriptionBody): WatchSubscriptionView => {
  if (typeof body.address !== 'string' || typeof body.chainId !== 'number') {
    throw new ApiError('Malformed watch subscription response', 0);
  }
  return {
    chainId: body.chainId,
    address: body.address.toLowerCase(),
    label: typeof body.label === 'string' ? body.label : null,
    lastProcessedBlock:
      typeof body.lastProcessedBlock === 'string' ? body.lastProcessedBlock : null,
    webhookUrl:
      typeof body.webhookUrl === 'string' && body.webhookUrl !== '' ? body.webhookUrl : null,
    webhookStatus: typeof body.webhookStatus === 'string' ? body.webhookStatus : null,
    webhookLastAt: typeof body.webhookLastAt === 'string' ? body.webhookLastAt : null,
    createdAt: typeof body.createdAt === 'string' ? body.createdAt : null,
    updatedAt: typeof body.updatedAt === 'string' ? body.updatedAt : null,
  };
};

async function fetchWatchSubscriptions(
  chainId: number,
  signal?: AbortSignal,
): Promise<WatchSubscriptionView[]> {
  if (chainId <= 0) return [];
  const body = await get<{ subscriptions?: unknown }>(
    `/api/chains/${chainId}/watch`,
    undefined,
    withSignal(api, signal),
  );
  const rows = body?.subscriptions;
  if (!Array.isArray(rows)) {
    throw new ApiError('Malformed watch subscriptions response', 0);
  }
  return rows.map((row): WatchSubscriptionView => parseSubscription(row));
}

export async function saveWatchSubscription(
  chainId: number,
  address: string,
  label: string | null,
  webhookUrl?: string | null,
): Promise<WatchSubscriptionView> {
  const lower = address.toLowerCase();
  const body: Record<string, unknown> = { label };
  if (webhookUrl !== undefined) {
    body.webhookUrl = webhookUrl;
  }
  const res = await put<{ subscription?: unknown }>(`/api/chains/${chainId}/watch/${lower}`, body);
  if (typeof res?.subscription !== 'object' || res.subscription === null) {
    throw new ApiError('Malformed watch subscription response', 0);
  }
  return parseSubscription(res.subscription);
}

export async function deleteWatchSubscription(chainId: number, address: string): Promise<void> {
  await del(`/api/chains/${chainId}/watch/${address.toLowerCase()}`);
}

export async function fetchWatchEvents(
  chainId: number,
  limit: number = WATCH_FEED_ITEMS,
  signal?: AbortSignal,
): Promise<WatchFeedEvent[]> {
  if (chainId <= 0) return [];
  const body = await get<{ events?: unknown }>(
    `/api/chains/${chainId}/watch/events`,
    { limit },
    withSignal(api, signal),
  );
  const events = body?.events;
  if (!Array.isArray(events)) {
    throw new ApiError('Malformed watch events response', 0);
  }
  return events.filter(
    (event): event is WatchFeedEvent =>
      typeof event === 'object' &&
      event !== null &&
      typeof (event as WatchFeedEvent).kind === 'string',
  );
}

export function watchEventKey(event: WatchFeedEvent): string {
  if (event.kind === 'log') {
    return `${event.chainId}:${event.txHash ?? 'tx?'}:${event.logIndex ?? -1}`;
  }
  return `${event.chainId}:gap:${event.address}:${event.blockNumber}`;
}

const watchSubscriptionsCache = createQueryCache<
  WatchSubscriptionView[] | undefined,
  [number]
>('watch-subscriptions');

const queryWatchSubscriptions = bindQueryFn(fetchWatchSubscriptions, watchSubscriptionsCache);

const useWatchSubscriptionsQuery = createQueryHook({
  queryFn: queryWatchSubscriptions,
});

export function useWatchSubscriptions(chainId: number) {
  return useWatchSubscriptionsQuery([chainId]);
}
