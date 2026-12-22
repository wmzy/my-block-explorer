import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createBlockService } from '@/services/BlockService';
import { formatBlockForApi } from '@/server/serialization';

const { mockGet, mockPost, mockDel } = vi.hoisted(() => ({
  mockGet: vi.fn(),
  mockPost: vi.fn(),
  mockDel: vi.fn(),
}));

vi.mock('@/util/http', () => ({
  get: mockGet,
  post: mockPost,
  del: mockDel,
  put: vi.fn(),
}));

const CHAIN_ID = 1;
const ADDR = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' as const;
const rangesUrl = `/api/chains/${CHAIN_ID}/contracts/${ADDR}/events/ranges`;
const statusUrl = `${rangesUrl.replace(/\/ranges$/, '')}/indexing-status`;
const HASH = '0xfeed0000000000000000000000000000000000000000000000000000000000ff';

let ranges: unknown[] = [];

beforeEach(() => {
  ranges = [];
  mockGet.mockReset().mockImplementation(async (url: string) => {
    if (url === rangesUrl) return { ranges };
    if (url === statusUrl) return { latestBlock: 30_000 };
    return {};
  });
  mockPost.mockReset().mockResolvedValue({});
  mockDel.mockReset();
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const asAny = (value: unknown): any => value;

const chainable = (rows: unknown[]): unknown => {
  const node: Record<string, unknown> = {};
  for (const method of ['from', 'where', 'orderBy', 'limit', 'offset', 'groupBy']) {
    node[method] = () => node;
  }
  node.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
    Promise.resolve(rows).then(resolve, reject);
  return node;
};

const emptyBlockRow = {
  chainId: CHAIN_ID,
  number: 0n,
  hash: HASH,
  parentHash: '0xparent',
  gasLimit: 30_000_000n,
  gasUsed: 0n,
  transactionCount: 0,
  sizeBytes: 540,
  timestamp: 1_700_000_000,
  indexedAt: new Date('2026-01-01T00:00:00.000Z'),
};

const makeBlockService = (row: Record<string, unknown>) =>
  createBlockService({
    db: { select: () => chainable([row]) } as never,
    blocks: asAny({}),
    rpcManager: asAny({}),
    blockCache: { get: () => undefined, set: () => undefined },
    createRetryableRpcCall: ((fn: unknown) => fn) as never,
    createRetryableDbCall: ((fn: unknown) => fn) as never,
    logError: () => undefined,
  } as never);

describe('BlockService.formatBlock — a stored zero is a value, not an absence', () => {
  it('reports transactionCount 0 for an empty block instead of dropping the field', async () => {
    const service = makeBlockService(emptyBlockRow);

    const block = await service.getBlockByNumber(CHAIN_ID, 0n);

    expect(block?.transactionCount).toBe(0);
    expect(block?.sizeBytes).toBe(540);
  });

  it('serves 0 over the API instead of an absent key', async () => {
    const service = makeBlockService(emptyBlockRow);

    const block = await service.getBlockByNumber(CHAIN_ID, 0n);
    const payload = formatBlockForApi(block);

    expect(Object.hasOwn(payload ?? {}, 'transactionCount')).toBe(true);
    expect(payload?.transactionCount).toBe(0);
  });

  it('still reports a genuinely unknown size as absent', async () => {
    const service = makeBlockService({ ...emptyBlockRow, sizeBytes: null });

    const block = await service.getBlockByNumber(CHAIN_ID, 0n);

    expect(block?.transactionCount).toBe(0);
    expect(block?.sizeBytes).toBeUndefined();
  });
});

describe('IndexingRangeManager walked progress from the checkpoint', () => {
  const backwardRange = {
    chainId: CHAIN_ID,
    address: ADDR,
    rangeId: 3,
    fromBlock: 0n,
    toBlock: 20_000n,
    direction: 'backward' as const,
    currentBlock: 0n,
    status: 'indexing' as const,
    totalEventsIndexed: 0,
    errorMessage: null,
    priority: 0,
    createdAt: null,
    updatedAt: null,
  };

  const forwardRange = { ...backwardRange, direction: 'forward' as const, currentBlock: 10_000n };

  const pausedPastEnd = { ...forwardRange, currentBlock: 21_000n, status: 'paused' as const };

  const renderProgress = async () => {
    const { render, screen } = await import('@testing-library/react');
    const { default: IndexingRangeManager } = await import('@/components/events/IndexingRangeManager');

    render(<IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDR} />);

    const node = await screen.findByText(/Progress:/);
    return node.textContent ?? '';
  };

  it('reports a backward range that reached genesis as fully covered', async () => {
    ranges = [backwardRange];
    expect(await renderProgress()).toContain('100%');
  });

  it('counts the checkpointed block itself (inclusive covered prefix)', async () => {
    ranges = [forwardRange];
    expect(await renderProgress()).toContain('50%');
  });

  it('never reports more than 100% for a checkpoint that overshoots the end bound', async () => {
    ranges = [pausedPastEnd];
    const text = await renderProgress();
    expect(text).toContain('100%');
    expect(text).not.toContain('101%');
    expect(text).not.toContain('105%');
  });
});
