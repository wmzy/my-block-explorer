import { describe, it, expect, vi } from 'vitest';
import { createTransactionService } from '@/services/TransactionService';
import { formatTransactionForApi } from '@/server/serialization';
import type { Transaction } from 'viem';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const asAny = (value: unknown): any => value;

const CHAIN_ID = 1;
const HASH = '0xfeed0000000000000000000000000000000000000000000000000000000000ff';

const genesisTx = {
  hash: HASH,
  blockNumber: 0n,
  transactionIndex: 0,
  from: '0x1111111111111111111111111111111111111111',
  to: '0x2222222222222222222222222222222222222222',
  value: 0n,
  gas: 21_000n,
  nonce: 0,
  type: 'eip1559',
  input: '0x',
} as unknown as Transaction;

const makeTransactionService = (client: unknown) => {
  const inserted: Array<Record<string, unknown>> = [];
  const chain = (rows: unknown[]): unknown => {
    const node: Record<string, unknown> = {};
    for (const method of ['from', 'where', 'orderBy', 'limit', 'offset', 'groupBy']) {
      node[method] = () => node;
    }
    node.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
      Promise.resolve(rows).then(resolve, reject);
    return node;
  };
  return {
    inserted,
    service: createTransactionService({
      db: {
        select: (...args: unknown[]) => {
          const withFields = args.length > 0;
          return chain(
            withFields
              ? [{ count: inserted.length, value: inserted.length }]
              : inserted.map(row => ({ chainId: CHAIN_ID, ...row })),
          );
        },
        insert: () => ({
          values: (values: Record<string, unknown>) => {
            inserted.push(values);
            return { onConflictDoUpdate: async () => undefined };
          },
        }),
      } as never,
      transactions: asAny({}),
      blocks: asAny({}),
      rpcManager: asAny({ getClient: async () => client }),
    }),
  };
};

const genesisClient = (tx: unknown, receiptValue: unknown) => ({
  getTransaction: vi.fn().mockResolvedValue(tx),
  getTransactionReceipt: vi.fn().mockResolvedValue(receiptValue),
});

describe('indexing a genesis transaction', () => {
  it('stores blockNumber 0 rather than NULL, and serves it in the API payload', async () => {
    const { service, inserted } = makeTransactionService(genesisClient(genesisTx, null));

    const stored = await service.getTransactionByHash(CHAIN_ID, HASH);

    expect(inserted).toHaveLength(1);
    expect(inserted[0].blockNumber).toBe(0n);
    const payload = formatTransactionForApi(stored);
    expect(payload?.blockNumber).toBe('0');
  });

  it('stores nonce 0 (the first transaction of every account) rather than NULL', async () => {
    const { service, inserted } = makeTransactionService(genesisClient(genesisTx, null));

    const stored = await service.getTransactionByHash(CHAIN_ID, HASH);

    expect(inserted[0].nonce).toBe(0n);
    const payload = formatTransactionForApi(stored);
    expect(payload?.nonce).toBe('0');
  });

  it('still records a genuinely unknown block position as null', async () => {
    const pending = { ...genesisTx, blockNumber: null, nonce: 5 } as unknown as Transaction;
    const { service, inserted } = makeTransactionService(genesisClient(pending, null));

    await service.getTransactionByHash(CHAIN_ID, HASH);

    expect(inserted[0].blockNumber).toBeNull();
    expect(inserted[0].nonce).toBe(5n);
  });

  it('resolves the block timestamp for a GENESIS receipt and stores seconds, not an ISO string', async () => {
    const genesisReceipt = {
      blockNumber: 0n,
      status: 'success',
      gasUsed: 21_000n,
      cumulativeGasUsed: 21_000n,
      effectiveGasPrice: 1_000_000_000n,
      contractAddress: null,
      logs: [],
      transactionIndex: 0,
      type: 'eip1559',
    };
    const chain = (rows: unknown[]): unknown => {
      const node: Record<string, unknown> = {};
      for (const method of ['from', 'where', 'orderBy', 'limit', 'offset', 'groupBy']) {
        node[method] = () => node;
      }
      node.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
        Promise.resolve(rows).then(resolve, reject);
      return node;
    };
    const inserted: Array<Record<string, unknown>> = [];
    const service = createTransactionService({
      db: {
        select: (...args: unknown[]) =>
          chain(args.length > 0 ? [{ timestamp: 1_700_000_000 }] : inserted),
        insert: () => ({
          values: (values: Record<string, unknown>) => {
            inserted.push(values);
            return { onConflictDoUpdate: async () => undefined };
          },
        }),
      } as never,
      transactions: asAny({}),
      blocks: asAny({}),
      rpcManager: asAny({
        getClient: async () => genesisClient(genesisTx, genesisReceipt),
      }),
    });

    await service.getTransactionByHash(CHAIN_ID, HASH);

    expect(inserted).toHaveLength(1);
    expect(inserted[0].timestamp).toBe(1_700_000_000);
  });
});
