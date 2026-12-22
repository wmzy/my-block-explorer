import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  getClient: vi.fn(),
  subscribeChainEvents: vi.fn(),
  emit: null as ((event: unknown) => void) | null,
  activeSubscriptions: 0,
  warns: [] as Array<{ payload: Record<string, unknown>; message: string }>,
}));

vi.mock('@/server/logger', () => ({
  createLogger: (module: string) => ({
    info: () => undefined,
    warn: (payload: Record<string, unknown>, message: string) => {
      if (module === 'stream-routes') mocks.warns.push({ payload, message });
    },
    error: () => undefined,
    debug: () => undefined,
  }),
}));

vi.mock('@/services/RpcManager', () => ({
  rpcManager: { getClient: mocks.getClient },
}));

vi.mock('@/services/WatchService', () => ({
  watchService: { subscribeChainEvents: mocks.subscribeChainEvents, start: vi.fn() },
}));

import app from '@/routes/stream';
import { resetRateLimiterState } from '@/middleware/rate-limit';
import { createSseTestKit } from './helpers/sseTestKit';

vi.useFakeTimers();

const ADDRESS = '0x1234567890abcdef1234567890abcdef12345678';

const LOG_EVENT = {
  kind: 'log',
  chainId: 1,
  address: ADDRESS,
  blockNumber: '101',
  txHash: '0xtx0000000000000000000000000000000000000000000000000000000000001',
  logIndex: 2,
  topic0: '0xtopic00000000000000000000000000000000000000000000000000000000',
  message: null,
  at: '2026-09-23T10:00:00.000Z',
} as const;

const GAP_EVENT = {
  kind: 'gap',
  chainId: 1,
  address: ADDRESS,
  blockNumber: '95',
  txHash: null,
  logIndex: null,
  topic0: null,
  message: 'monitoring lagged; blocks 90–95 unchecked',
  at: '2026-09-23T10:00:00.000Z',
} as const;

const sse = createSseTestKit();
const streamRequest = (path: string, signal?: AbortSignal) => sse.request(app, path, signal);
const startReading = sse.startReading;

beforeEach(() => {
  vi.clearAllMocks();
  resetRateLimiterState();
  process.env.RATE_LIMIT_DISABLED = '1';
  mocks.warns.length = 0;
  mocks.emit = null;
  mocks.activeSubscriptions = 0;
  mocks.subscribeChainEvents.mockImplementation(
    (_chainId: number, listener: (event: unknown) => void) => {
      mocks.emit = listener;
      mocks.activeSubscriptions += 1;
      return () => {
        mocks.emit = null;
        mocks.activeSubscriptions -= 1;
      };
    },
  );
});

afterEach(async () => {
  await sse.disposeAll();
  await vi.advanceTimersByTimeAsync(2_500);
  delete process.env.RATE_LIMIT_DISABLED;
});

describe('GET /chains/:chainId/blocks/stream — watch frames', () => {
  it('forwards WatchService events as `watch` frames with the exact ring-buffer JSON', async () => {
    mocks.getClient.mockResolvedValue({
      getBlockNumber: vi.fn().mockResolvedValue(100n),
      getBlock: vi.fn(),
    });

    const response = await streamRequest('/chains/1/blocks/stream');
    expect(response.status).toBe(200);

    expect(mocks.subscribeChainEvents).toHaveBeenCalledWith(1, expect.any(Function));

    const reading = startReading(response);
    await vi.advanceTimersByTimeAsync(1_200);

    mocks.emit?.(LOG_EVENT);
    mocks.emit?.(GAP_EVENT);

    await vi.advanceTimersByTimeAsync(1_200);
    const text = reading.text();

    expect(text.match(/event: watch/g)).toHaveLength(2);

    const dataLines = text
      .split('\n')
      .filter(line => line.startsWith('data: '))
      .map(line => JSON.parse(line.slice('data: '.length)));
    expect(dataLines[0]).toEqual(LOG_EVENT);
    expect(dataLines[1]).toEqual(GAP_EVENT);

    expect(text).not.toContain('event: block');

    await reading.cancel();
    await reading.finished();
  });

  it('releases the watch subscription when the client aborts', async () => {
    const controller = new AbortController();
    mocks.getClient.mockResolvedValue({
      getBlockNumber: vi.fn().mockResolvedValue(100n),
      getBlock: vi.fn(),
    });

    const response = await streamRequest('/chains/1/blocks/stream', controller.signal);
    const reading = startReading(response);
    await vi.advanceTimersByTimeAsync(1_500);
    expect(mocks.activeSubscriptions).toBe(1);

    controller.abort();
    await vi.advanceTimersByTimeAsync(2_000);
    await reading.finished();
    expect(mocks.activeSubscriptions).toBe(0);
  });

  it('does not subscribe the watch feed when the RPC client is unavailable', async () => {
    mocks.getClient.mockRejectedValue(new Error('no client'));
    const response = await streamRequest('/chains/1/blocks/stream');
    await startReading(response).finished();
    expect(mocks.subscribeChainEvents).not.toHaveBeenCalled();
  });

  it('caps the queued watch events at 1000 (drop-oldest) and warns once with the dropped count', async () => {
    mocks.getClient.mockResolvedValue({
      getBlockNumber: vi.fn().mockResolvedValue(100n),
      getBlock: vi.fn(),
    });

    const response = await streamRequest('/chains/1/blocks/stream');
    const reading = startReading(response);
    await vi.advanceTimersByTimeAsync(1_200);

    for (let i = 0; i < 1_050; i++) {
      mocks.emit?.({ ...LOG_EVENT, blockNumber: String(1_000 + i) });
    }
    await vi.advanceTimersByTimeAsync(1_200);

    const text = reading.text();
    expect(text.match(/event: watch/g)).toHaveLength(1_000);

    const firstData = text
      .split('\n')
      .find(line => line.startsWith('data: ')) as string;
    expect(JSON.parse(firstData.slice('data: '.length)).blockNumber).toBe('1050');

    expect(mocks.warns).toHaveLength(1);
    expect(mocks.warns[0]).toMatchObject({
      payload: { chainId: 1, dropped: 50, queueCap: 1_000 },
      message: expect.stringContaining('overflow'),
    });

    await reading.cancel();
    await reading.finished();
  });
});
