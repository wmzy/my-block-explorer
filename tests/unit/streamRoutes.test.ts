import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  getClient: vi.fn(),
}));

vi.mock('@/services/RpcManager', () => ({
  rpcManager: { getClient: mocks.getClient },
}));

import app from '@/routes/stream';
import { resetRateLimiterState } from '@/middleware/rate-limit';
import { BLOCK_FIXTURE, createSseTestKit } from './helpers/sseTestKit';

vi.useFakeTimers();

const sse = createSseTestKit();
const streamRequest = (path: string, signal?: AbortSignal) => sse.request(app, path, signal);
const startReading = sse.startReading;

beforeEach(() => {
  vi.clearAllMocks();
  resetRateLimiterState();
  process.env.RATE_LIMIT_DISABLED = '1';
});

afterEach(async () => {
  await sse.disposeAll();
  delete process.env.RATE_LIMIT_DISABLED;
});

describe('GET /chains/:chainId/blocks/stream', () => {
  it('emits one block event per NEW block, never for the connect-time head', async () => {
    mocks.getClient.mockResolvedValue({
      getBlockNumber: vi
        .fn()
        .mockResolvedValueOnce(100n)
        .mockResolvedValueOnce(101n)
        .mockResolvedValue(101n),
      getBlock: vi.fn().mockResolvedValue(BLOCK_FIXTURE),
    });

    const response = await streamRequest('/chains/1/blocks/stream');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/event-stream');

    const reading = startReading(response);
    await vi.advanceTimersByTimeAsync(2_000);
    const text = reading.text();

    expect(text.match(/event: block/g)).toHaveLength(1);

    const dataLine = text.split('\n').find(line => line.startsWith('data: '));
    expect(dataLine).toBeDefined();
    expect(JSON.parse(dataLine!.slice('data: '.length))).toEqual({
      number: '101',
      hash: BLOCK_FIXTURE.hash,
      parentHash: BLOCK_FIXTURE.parentHash,
      timestamp: '1690000000',
      miner: BLOCK_FIXTURE.miner,
      transactionCount: 2,
      gasUsed: '15000000',
      gasLimit: '30000000',
      baseFeePerGas: '1500000000',
      sizeBytes: 45678,
    });

    await reading.cancel();
    await reading.finished();
  });

  it('sends a heartbeat comment while the head is idle', async () => {
    mocks.getClient.mockResolvedValue({
      getBlockNumber: vi.fn().mockResolvedValue(100n),
      getBlock: vi.fn(),
    });

    const response = await streamRequest('/chains/1/blocks/stream');
    const reading = startReading(response);
    await vi.advanceTimersByTimeAsync(16_000);

    expect(reading.text()).toContain(': heartbeat');
    expect(reading.text()).not.toContain('event: block');
    await reading.cancel();
    await reading.finished();
  });

  it('answers an unknown chain with one error event, then closes', async () => {
    const response = await streamRequest('/chains/999999/blocks/stream');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/event-stream');

    const text = await startReading(response).finished();
    expect(text).toContain('event: error');
    const dataLine = text.split('\n').find(line => line.startsWith('data: '));
    const payload = JSON.parse(dataLine!.slice('data: '.length));
    expect(payload.error).toBe('invalid_chain');
    expect(mocks.getClient).not.toHaveBeenCalled();
  });

  it('answers a missing RPC client with one error event, then closes', async () => {
    mocks.getClient.mockRejectedValue(new Error('no client'));

    const response = await streamRequest('/chains/1/blocks/stream');
    const text = await startReading(response).finished();
    expect(text).toContain('event: error');
    const dataLine = text.split('\n').find(line => line.startsWith('data: '));
    expect(JSON.parse(dataLine!.slice('data: '.length)).error).toBe('rpc_unavailable');
  });

  it('gives up with an error event after repeated head-poll failures', async () => {
    mocks.getClient.mockResolvedValue({
      getBlockNumber: vi.fn().mockRejectedValue(new Error('rpc down')),
      getBlock: vi.fn(),
    });

    const response = await streamRequest('/chains/1/blocks/stream');
    const reading = startReading(response);
    await vi.advanceTimersByTimeAsync(12_000);
    const text = await reading.finished();

    expect(text).toContain('event: error');
    const dataLine = text.split('\n').find(line => line.startsWith('data: '));
    expect(JSON.parse(dataLine!.slice('data: '.length)).error).toBe('rpc_failed');
  });

  it('closes cleanly when the client aborts', async () => {
    const controller = new AbortController();
    mocks.getClient.mockResolvedValue({
      getBlockNumber: vi.fn().mockResolvedValue(100n),
      getBlock: vi.fn(),
    });

    const response = await streamRequest('/chains/1/blocks/stream', controller.signal);
    const reading = startReading(response);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(reading.text()).not.toContain('event: block');

    controller.abort();
    await vi.advanceTimersByTimeAsync(5_000);
    const text = await reading.finished();

    expect(text).not.toContain('event: block');
  });

  it('caps the catch-up batch after a long stall', async () => {
    const getBlockNumber = vi
      .fn()
      .mockResolvedValueOnce(100n)
      .mockResolvedValueOnce(115n)
      .mockResolvedValue(115n);
    const getBlock = vi
      .fn()
      .mockImplementation(({ blockNumber }: { blockNumber: bigint }) =>
        Promise.resolve({ ...BLOCK_FIXTURE, number: blockNumber }),
      );
    mocks.getClient.mockResolvedValue({ getBlockNumber, getBlock });

    const response = await streamRequest('/chains/1/blocks/stream');
    const reading = startReading(response);
    await vi.advanceTimersByTimeAsync(2_000);

    const numbers = [...reading.text().matchAll(/"number":"(\d+)"/g)].map(m => Number(m[1]));
    expect(numbers).toHaveLength(10);
    expect(Math.min(...numbers)).toBe(106);
    expect(Math.max(...numbers)).toBe(115);

    await reading.cancel();
    await reading.finished();
  });

  it('rate-limits stream creation beyond the burst', async () => {
    delete process.env.RATE_LIMIT_DISABLED;
    resetRateLimiterState();
    mocks.getClient.mockResolvedValue({
      getBlockNumber: vi.fn().mockResolvedValue(100n),
      getBlock: vi.fn(),
    });

    const controllers: AbortController[] = [];
    const statuses: number[] = [];
    for (let i = 0; i < 7; i++) {
      const controller = new AbortController();
      controllers.push(controller);
      const response = await streamRequest('/chains/1/blocks/stream', controller.signal);
      statuses.push(response.status);
    }

    expect(statuses.slice(0, 6)).toEqual([200, 200, 200, 200, 200, 200]);
    expect(statuses[6]).toBe(429);

    for (const controller of controllers) controller.abort();
  });
});
