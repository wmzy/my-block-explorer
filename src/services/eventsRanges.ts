import { useEffect } from 'react';
import { hashArgs } from 'react-toolroom/async';

import { get } from '@/util/http';
import { bindQueryFn, createQueryCache } from '@/util/useQuery';
import { useQueryComposition, type PolledQueryResult } from './polledQuery';
import type { IndexingRange } from '@/types/indexingRange';

export const EVENT_RANGES_POLL_INTERVAL = 3_000;

const EVENT_RANGES_STALE_TIME = 0;

export type EventRangeRow = IndexingRange<number | string, string | Date, string>;

type EventRangesPayload = { ranges: EventRangeRow[] };

async function fetchEventRanges(
  chainId: number,
  contractAddress: string,
  signal?: AbortSignal,
): Promise<EventRangesPayload> {
  void signal;
  const data = await get<{ ranges?: EventRangeRow[] }>(
    `/api/chains/${chainId}/contracts/${contractAddress}/events/ranges`,
  );
  return { ranges: data.ranges ?? [] };
}

const eventRangesCache = createQueryCache<EventRangesPayload, [number, string]>(
  'event-ranges',
);

const queryEventRanges = bindQueryFn(fetchEventRanges, eventRangesCache);

type RangePollMember = { run: () => Promise<unknown> };

type RangePollEntry = {
  members: Set<RangePollMember>;
  pollRequests: number;
  interval: ReturnType<typeof setInterval> | undefined;
  ticksInFlight: number;
};

const pollEntries = new Map<string, RangePollEntry>();

const pollEntryFor = (chainId: number, contractAddress: string): RangePollEntry => {
  const key = hashArgs([chainId, contractAddress]);
  let entry = pollEntries.get(key);
  if (!entry) {
    entry = { members: new Set(), pollRequests: 0, interval: undefined, ticksInFlight: 0 };
    pollEntries.set(key, entry);
  }
  return entry;
};

const dropEntryIfIdle = (chainId: number, contractAddress: string) => {
  const key = hashArgs([chainId, contractAddress]);
  const entry = pollEntries.get(key);
  if (
    entry?.members.size === 0 &&
    entry?.pollRequests === 0 &&
    entry?.interval === undefined
  ) {
    pollEntries.delete(key);
  }
};

const runPollTick = (entry: RangePollEntry) => {
  if (entry.ticksInFlight > 0) return;
  const members = [...entry.members];
  if (members.length === 0) return;
  entry.ticksInFlight += 1;
  let settling = members.length;
  const settled = () => {
    settling -= 1;
    if (settling === 0) entry.ticksInFlight = 0;
  };
  for (const member of members) {
    try {
      Promise.resolve(member.run()).then(settled, settled);
    } catch {
      settled();
    }
  }
};

export function useEventRanges(
  chainId: number,
  contractAddress: string,
  aggregateIndexing = false,
): PolledQueryResult<EventRangesPayload> {
  const { injectable, result } = useQueryComposition(
    queryEventRanges,
    EVENT_RANGES_STALE_TIME,
    [chainId, contractAddress],
  );
  const data = result.data;

  const anyRangeIndexing = (data?.ranges ?? []).some(range => range.status === 'indexing');
  const pollEnabled = anyRangeIndexing || aggregateIndexing;

  useEffect(() => {
    const entry = pollEntryFor(chainId, contractAddress);
    const member: RangePollMember = { run: () => injectable(chainId, contractAddress) };
    entry.members.add(member);
    return () => {
      entry.members.delete(member);
      dropEntryIfIdle(chainId, contractAddress);
    };
  }, [chainId, contractAddress, injectable]);

  useEffect(() => {
    if (!pollEnabled) return;
    const entry = pollEntryFor(chainId, contractAddress);
    entry.pollRequests += 1;
    entry.interval ??= setInterval(() => runPollTick(entry), EVENT_RANGES_POLL_INTERVAL);
    return () => {
      entry.pollRequests -= 1;
      if (entry.pollRequests <= 0 && entry.interval !== undefined) {
        clearInterval(entry.interval);
        entry.interval = undefined;
      }
      dropEntryIfIdle(chainId, contractAddress);
    };
  }, [pollEnabled, chainId, contractAddress]);

  return result;
}
