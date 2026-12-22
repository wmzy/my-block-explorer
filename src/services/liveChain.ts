import { useEffect, useRef, useState } from 'react';
import { getApiBase, onApiBaseChange } from '@/util/apiBase';
import type { RpcBlock } from '@/util/blockRpcData';
import type { LiveBlockPayload } from '@/types/blockchain';
import type { WatchFeedEvent } from '@/types/watch';

type LiveChainMode = 'polling' | 'live';

type LiveChainState = {
  mode: LiveChainMode;
  blocks: LiveBlockPayload[];
};

export const LIVE_BLOCK_WINDOW = 10;

const SEEN_NUMBERS_CAP = 256;

const POLLING_ONLY_STATE: LiveChainState = { mode: 'polling', blocks: [] };

const isLiveBlockPayload = (value: unknown): value is LiveBlockPayload => {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.number === 'string' &&
    /^\d+$/.test(v.number) &&
    typeof v.hash === 'string' &&
    typeof v.parentHash === 'string' &&
    typeof v.timestamp === 'string' &&
    typeof v.miner === 'string' &&
    typeof v.transactionCount === 'number' &&
    typeof v.gasUsed === 'string' &&
    typeof v.gasLimit === 'string'
  );
};

const isWatchFeedEvent = (value: unknown): value is WatchFeedEvent => {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    (v.kind === 'log' || v.kind === 'gap') &&
    typeof v.chainId === 'number' &&
    typeof v.address === 'string' &&
    typeof v.blockNumber === 'string' &&
    (v.txHash === null || typeof v.txHash === 'string') &&
    (v.logIndex === null || typeof v.logIndex === 'number') &&
    (v.topic0 === null || typeof v.topic0 === 'string') &&
    (v.message === null || typeof v.message === 'string') &&
    typeof v.at === 'string'
  );
};

export { isWatchFeedEvent };

type LiveStreamEntry = {
  chainId: number;
  state: LiveChainState;
  refs: number;
  stateListeners: Set<(state: LiveChainState) => void>;
  blockListeners: Set<(block: LiveBlockPayload) => void>;
  watchListeners: Set<(event: WatchFeedEvent) => void>;
  source: EventSource | null;
  gaveUp: boolean;
  seen: Set<string>;
};

const entries = new Map<number, LiveStreamEntry>();

const liveStreamUrl = (chainId: number): string =>
  `${getApiBase()}/api/chains/${chainId}/blocks/stream`;

const streamPossible = (): boolean => getApiBase() !== '' && typeof EventSource !== 'undefined';

const broadcastState = (entry: LiveStreamEntry): void => {
  for (const listener of entry.stateListeners) listener(entry.state);
};

const closeSource = (entry: LiveStreamEntry): void => {
  if (entry.source === null) return;
  entry.source.close();
  entry.source = null;
};

const handleBlockEvent = (entry: LiveStreamEntry, data: unknown): void => {
  if (!isLiveBlockPayload(data)) return;
  if (entry.seen.has(data.number)) return;
  entry.seen.add(data.number);
  if (entry.seen.size > SEEN_NUMBERS_CAP) entry.seen.clear();

  entry.state = {
    mode: 'live',
    blocks: [data, ...entry.state.blocks.filter(b => b.number !== data.number)].slice(
      0,
      LIVE_BLOCK_WINDOW,
    ),
  };
  broadcastState(entry);
  for (const listener of entry.blockListeners) listener(data);
};

const giveUp = (entry: LiveStreamEntry, reason: string): void => {
  console.warn(`liveChain: falling back to polling (${reason})`);
  entry.gaveUp = true;
  closeSource(entry);
  if (entry.state.mode !== 'polling') {
    entry.state = { mode: 'polling', blocks: entry.state.blocks };
    broadcastState(entry);
  }
};

const openStream = (entry: LiveStreamEntry): void => {
  if (entry.source !== null || entry.gaveUp) return;
  if (!streamPossible()) return;

  const source = new EventSource(liveStreamUrl(entry.chainId));

  source.addEventListener('block', event => {
    let data: unknown;
    try {
      data = JSON.parse((event as MessageEvent<string>).data);
    } catch {
      return;
    }
    handleBlockEvent(entry, data);
  });

  source.addEventListener('watch', event => {
    let data: unknown;
    try {
      data = JSON.parse((event as MessageEvent<string>).data);
    } catch {
      return;
    }
    if (!isWatchFeedEvent(data)) return;
    for (const listener of entry.watchListeners) listener(data);
  });

  source.addEventListener('error', event => {
    const data = (event as MessageEvent<string>).data;
    if (typeof data === 'string' && data.length > 0) {
      console.warn(`liveChain: block stream error event: ${data}`);
    }
  });

  source.onerror = () => {
    giveUp(entry, 'stream error');
  };

  entry.source = source;
};

const acquire = (chainId: number): LiveStreamEntry => {
  const existing = entries.get(chainId);
  if (existing) {
    existing.refs++;
    return existing;
  }
  const entry: LiveStreamEntry = {
    chainId,
    state: POLLING_ONLY_STATE,
    refs: 1,
    stateListeners: new Set(),
    blockListeners: new Set(),
    watchListeners: new Set(),
    source: null,
    gaveUp: false,
    seen: new Set(),
  };
  entries.set(chainId, entry);
  openStream(entry);
  return entry;
};

const release = (chainId: number): void => {
  const entry = entries.get(chainId);
  if (!entry) return;
  entry.refs--;
  if (entry.refs > 0) return;
  closeSource(entry);
  entries.delete(chainId);
};

onApiBaseChange(() => {
  const base = getApiBase();
  for (const entry of entries.values()) {
    if (base === '') {
      closeSource(entry);
      entry.gaveUp = false;
      if (entry.state.mode !== 'polling') {
        entry.state = { mode: 'polling', blocks: entry.state.blocks };
        broadcastState(entry);
      }
      continue;
    }
    entry.gaveUp = false;
    openStream(entry);
  }
});

export function subscribeLiveChain(
  chainId: number,
  listener: (state: LiveChainState) => void,
): () => void {
  if (!(chainId > 0)) {
    listener(POLLING_ONLY_STATE);
    return () => undefined;
  }
  const entry = acquire(chainId);
  entry.stateListeners.add(listener);
  listener(entry.state);
  return () => {
    entry.stateListeners.delete(listener);
    release(chainId);
  };
}

export function subscribeLiveBlockEvents(
  chainId: number,
  onBlock: (block: LiveBlockPayload) => void,
): () => void {
  if (!(chainId > 0)) return () => undefined;
  const entry = acquire(chainId);
  entry.blockListeners.add(onBlock);
  return () => {
    entry.blockListeners.delete(onBlock);
    release(chainId);
  };
}

export function subscribeWatchEvents(
  chainId: number,
  onEvent: (event: WatchFeedEvent) => void,
): () => void {
  if (!(chainId > 0)) return () => undefined;
  const entry = acquire(chainId);
  entry.watchListeners.add(onEvent);
  return () => {
    entry.watchListeners.delete(onEvent);
    release(chainId);
  };
}

export function useLiveBlocks(chainId: number): LiveChainState {
  const [state, setState] = useState<LiveChainState>(POLLING_ONLY_STATE);
  useEffect(() => subscribeLiveChain(chainId, setState), [chainId]);
  return state;
}

export function useLiveBlockEvents(
  chainId: number,
  onBlock: (block: LiveBlockPayload) => void,
): void {
  const onBlockRef = useRef(onBlock);
  onBlockRef.current = onBlock;
  useEffect(() => subscribeLiveBlockEvents(chainId, block => onBlockRef.current(block)), [chainId]);
}

export function useWatchEvents(chainId: number, onEvent: (event: WatchFeedEvent) => void): void {
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;
  useEffect(() => subscribeWatchEvents(chainId, event => onEventRef.current(event)), [chainId]);
}

export const liveBlockToRpcBlock = (block: LiveBlockPayload): RpcBlock => ({
  number: block.number,
  hash: block.hash,
  parentHash: block.parentHash,
  timestamp: block.timestamp,
  miner: block.miner,
  gasUsed: block.gasUsed,
  gasLimit: block.gasLimit,
  baseFeePerGas: block.baseFeePerGas,
  transactionCount: block.transactionCount,
  sizeBytes: block.sizeBytes,
});

export function mergeLiveBlocks(
  feedBlocks: RpcBlock[],
  liveBlocks: LiveBlockPayload[],
  cap: number,
): RpcBlock[] {
  const byNumber = new Map<string, RpcBlock>();
  for (const block of feedBlocks) byNumber.set(block.number, block);
  for (const block of liveBlocks) byNumber.set(block.number, liveBlockToRpcBlock(block));
  return [...byNumber.values()]
    .sort((a, b) => {
      const left = BigInt(a.number);
      const right = BigInt(b.number);
      if (left > right) return -1;
      if (left < right) return 1;
      return 0;
    })
    .slice(0, Math.max(0, cap));
}
