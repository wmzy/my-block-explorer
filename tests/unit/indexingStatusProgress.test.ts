import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  supportingRows: [] as unknown[][],
  selectCall: 0,
}));

vi.mock('@/database/drizzle', () => ({
  db: {
    select: () => {
      const rows = mocks.supportingRows[mocks.selectCall] ?? [];
      mocks.selectCall += 1;
      const node: Record<string, unknown> = {};
      for (const method of ['from', 'where', 'orderBy', 'limit', 'groupBy']) {
        node[method] = () => node;
      }
      node.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
        Promise.resolve(rows).then(resolve, reject);
      return node;
    },
  },
}));

vi.mock('@/services/RpcManager', () => ({
  rpcManager: { getClient: vi.fn().mockResolvedValue({ getBlockNumber: vi.fn().mockResolvedValue(30_000n) }) },
}));

import { getIndexingStatus } from '@/services/EventIndexingService';

const ADDRESS = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' as const;

const rangeRow = (fields: {
  rangeId: number;
  status: string;
  fromBlock: bigint;
  toBlock: bigint;
  currentBlock: bigint | null;
  direction: string;
}) => ({ chainId: 1, address: ADDRESS, priority: 0, createdAt: new Date(0), ...fields });

const loadWith = (ranges: ReturnType<typeof rangeRow>[]) => {
  mocks.selectCall = 0;
  mocks.supportingRows = [[], [{ count: '0' }], ranges];
};

beforeEach(() => {
  loadWith([]);
});

describe('getIndexingStatus — range progress arithmetic', () => {
  it('counts the checkpointed block, so a range that walked its first block is not 0%', async () => {
    loadWith([rangeRow({ rangeId: 1, status: 'indexing', fromBlock: 0n, toBlock: 1000n, currentBlock: 0n, direction: 'forward' })]);

    const status = await getIndexingStatus(1, ADDRESS);

    const range = status.ranges[0];
    expect(range.progress).toBeGreaterThan(0);
    expect(range.progress).toBeCloseTo((1 / 1001) * 100, 6);
  });

  it('reaches 100% for a completed range and never exceeds it', async () => {
    loadWith([rangeRow({ rangeId: 1, status: 'completed', fromBlock: 0n, toBlock: 1000n, currentBlock: 1000n, direction: 'forward' })]);

    const status = await getIndexingStatus(1, ADDRESS);

    expect(status.ranges[0].progress).toBe(100);
    expect(status.totalProgress).toBe(100);
  });

  it('reports a fully walked backward range (checkpoint at genesis) as 100%', async () => {
    loadWith([rangeRow({ rangeId: 1, status: 'paused', fromBlock: 0n, toBlock: 1000n, currentBlock: 0n, direction: 'backward' })]);

    const status = await getIndexingStatus(1, ADDRESS);

    expect(status.ranges[0].progress).toBe(100);
  });

  it('reports a genuinely unstarted range as 0%', async () => {
    loadWith([rangeRow({ rangeId: 1, status: 'pending', fromBlock: 0n, toBlock: 1000n, currentBlock: null, direction: 'forward' })]);

    const status = await getIndexingStatus(1, ADDRESS);

    expect(status.ranges[0].progress).toBe(0);
    expect(status.totalProgress).toBe(0);
  });
});
