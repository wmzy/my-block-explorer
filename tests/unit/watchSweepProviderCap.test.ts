// WatchService sweep vs provider getLogs range caps: the window is fetched
// as consecutive sub-spans bounded by the shared 'getLogs' ceiling; a
// rejected span halves and retries the SAME sub-span (no skipped blocks),
// the learned span is recorded, and the cursor only advances when every
// block of the window was actually queried.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getEventSelector, toHex, type Log } from 'viem';

const state = vi.hoisted(() => ({
  rows: [] as Array<Record<string, unknown>>,
  updates: [] as Array<{ table: unknown; set: Record<string, unknown> }>,
  calls: [] as Array<{ fromBlock: bigint; toBlock: bigint }>,
  client: {
    getBlockNumber: async () => 0n,
    getLogs: async (_args: { fromBlock: bigint; toBlock: bigint }): Promise<Log[]> => [],
  },
  ceiling: undefined as bigint | undefined,
  recordedCeilings: [] as Array<{ chainId: number; kind: string; span: bigint }>,
  recordedSuccesses: [] as Array<{ chainId: number; kind: string; span: bigint }>,
}));

vi.mock('@/database/drizzle', () => ({
  db: {
    select: () => ({
      from: () => {
        const query = {
          where: async () => state.rows,
          then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
            Promise.resolve(state.rows).then(resolve, reject),
        };
        return query;
      },
    }),
    update: (table: unknown) => ({
      set: (fields: Record<string, unknown>) => ({
        where: async () => {
          state.updates.push({ table, set: fields });
        },
      }),
    }),
  },
}));

vi.mock('@/services/RpcManager', () => ({
  rpcManager: {
    getClient: async () => state.client,
  },
}));

// Capture the learned-ceiling writes and serve a scripted remembered
// ceiling (the real store is exercised by providerCeilings tests).
vi.mock('@/services/providerCeilings', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/providerCeilings')>();
  return {
    ...actual,
    getProviderSpanCeiling: async () => state.ceiling,
    recordProviderSpanCeiling: (chainId: number, kind: string, span: bigint) => {
      state.recordedCeilings.push({ chainId, kind, span });
      state.ceiling = span;
    },
    recordProviderSpanSuccess: (chainId: number, kind: string, span: bigint) => {
      state.recordedSuccesses.push({ chainId, kind, span });
    },
  };
});

import { WatchService } from '@/services/WatchService';

const CHAIN_ID = 1;
const ADDRESS = '0x1234567890abcdef1234567890abcdef12345678';
const TRANSFER_TOPIC0 = getEventSelector('Transfer(address,address,uint256)');
const HEAD = 1000n;
const CURSOR = 800n;

const paddedAddressTopic = (address: string): `0x${string}` =>
  `0x${'0'.repeat(24)}${address.slice(2)}` as `0x${string}`;

const transferLogAt = (blockNumber: bigint): Log =>
  ({
    address: ADDRESS,
    topics: [TRANSFER_TOPIC0, paddedAddressTopic(ADDRESS), paddedAddressTopic(ADDRESS)],
    data: toHex(5n, { size: 32 }),
    blockNumber,
    transactionHash: `0x${blockNumber.toString(16).padStart(64, '0')}`,
    transactionIndex: 0,
    blockHash: '0xblock00000000000000000000000000000000000000000000000000000d',
    logIndex: 0,
    removed: false,
  }) satisfies Log;

const subscriptionRow = (): Record<string, unknown> => ({
  chainId: CHAIN_ID,
  address: ADDRESS,
  label: null,
  lastProcessedBlock: CURSOR,
  webhookUrl: null,
  webhookStatus: null,
  webhookLastAt: null,
  createdAt: new Date('2026-09-25T09:00:00.000Z'),
  updatedAt: new Date('2026-09-25T09:00:00.000Z'),
});

beforeEach(() => {
  state.rows = [subscriptionRow()];
  state.updates = [];
  state.calls = [];
  state.ceiling = undefined;
  state.recordedCeilings = [];
  state.recordedSuccesses = [];
  state.client = {
    getBlockNumber: async () => HEAD,
    getLogs: async () => [],
  };
});

describe('WatchService sweep — provider getLogs range caps', () => {
  it('halves the span until the provider accepts it and covers every block exactly once', async () => {
    // Provider rejects any span above 50 blocks (range-cap error shape).
    state.client.getLogs = async args => {
      state.calls.push({ fromBlock: args.fromBlock, toBlock: args.toBlock });
      const span = args.toBlock - args.fromBlock + 1n;
      if (span > 50n) throw new Error('eth_getLogs: block range exceeds the 50 block limit');
      return [transferLogAt(args.fromBlock)];
    };
    const service = new WatchService({ webhookSender: vi.fn() });

    await service.tick();

    // 801..1000 (200) rejected → 801..900 (100) rejected → 50 accepted,
    // then consecutive 50-block sub-spans to the head.
    expect(state.calls).toEqual([
      { fromBlock: 801n, toBlock: 1000n },
      { fromBlock: 801n, toBlock: 900n },
      { fromBlock: 801n, toBlock: 850n },
      { fromBlock: 851n, toBlock: 900n },
      { fromBlock: 901n, toBlock: 950n },
      { fromBlock: 951n, toBlock: 1000n },
    ]);
    // The rejected spans were remembered (same shared store as event
    // indexing); the accepted span fed the success streak.
    expect(state.recordedCeilings).toEqual([
      { chainId: CHAIN_ID, kind: 'getLogs', span: 100n },
      { chainId: CHAIN_ID, kind: 'getLogs', span: 50n },
    ]);
    expect(state.recordedSuccesses.map(s => s.span)).toEqual([50n, 50n, 50n, 50n]);

    // Every block covered: one log per sub-span top, no gap marker, and the
    // cursor moved to the head only after all sub-spans succeeded.
    const events = service.recentEvents(CHAIN_ID, 10);
    expect(events.map(e => e.blockNumber)).toEqual(['951', '901', '851', '801']);
    expect(events.every(e => e.kind === 'log')).toBe(true);
    expect(state.updates).toHaveLength(1);
    expect(state.updates[0].set.lastProcessedBlock).toBe(HEAD);
  });

  it('starts a later sweep at the remembered ceiling without re-probing the cap', async () => {
    state.ceiling = 50n;
    state.client.getLogs = async args => {
      state.calls.push({ fromBlock: args.fromBlock, toBlock: args.toBlock });
      return [transferLogAt(args.fromBlock)];
    };

    await new WatchService({ webhookSender: vi.fn() }).tick();

    expect(state.calls).toEqual([
      { fromBlock: 801n, toBlock: 850n },
      { fromBlock: 851n, toBlock: 900n },
      { fromBlock: 901n, toBlock: 950n },
      { fromBlock: 951n, toBlock: 1000n },
    ]);
    expect(state.recordedCeilings).toEqual([]);
  });

  it('leaves the cursor in place when the error is not a range cap', async () => {
    state.client.getLogs = async args => {
      state.calls.push({ fromBlock: args.fromBlock, toBlock: args.toBlock });
      throw new Error('execution reverted');
    };

    await new WatchService({ webhookSender: vi.fn() }).tick();

    expect(state.calls).toHaveLength(1);
    expect(state.recordedCeilings).toEqual([]);
    expect(state.updates).toEqual([]);
    expect(state.ceiling).toBeUndefined();
  });

  it('stops at the window-scan floor: a sub-floor cap fails the sweep instead of shrinking forever', async () => {
    // Provider accepts at most 2 blocks — below util/scanLadder's floor.
    state.client.getLogs = async args => {
      state.calls.push({ fromBlock: args.fromBlock, toBlock: args.toBlock });
      if (args.toBlock - args.fromBlock + 1n > 2n) throw new Error('block range limit exceeded');
      return [];
    };

    await new WatchService({ webhookSender: vi.fn() }).tick();

    expect(state.calls.map(c => c.toBlock - c.fromBlock + 1n)).toEqual([
      200n,
      100n,
      50n,
      25n,
      12n,
      10n,
    ]);
    expect(state.recordedCeilings.at(-1)?.span).toBe(10n);
    // Failure is honest: nothing published, cursor unchanged.
    expect(state.updates).toEqual([]);
  });
});
