import { describe, it, expect } from 'vitest';
import { createBlockService } from '@/services/BlockService';
import { createTransactionService } from '@/services/TransactionService';
import { formatBlockForApi, formatTransactionForApi } from '@/server/serialization';

const SECONDS = 1759324823;
const ISO = '2025-10-01T13:20:23.000Z';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const row = (extra: Record<string, unknown>): any => ({
  chainId: 1,
  number: 23_500_000n,
  hash: '0xabc',
  gasLimit: 36_000_000n,
  gasUsed: 12_345_678n,
  transactionCount: 180,
  sizeBytes: 4096,
  timestamp: SECONDS,
  indexedAt: new Date('2026-01-01T00:00:00.000Z'),
  ...extra,
});

const fakeDb = (rows: unknown[]) => {
  const chain = (): unknown => {
    const node: Record<string, unknown> = {};
    for (const method of ['from', 'where', 'orderBy', 'limit', 'offset', 'groupBy']) {
      node[method] = chain;
    }
    node.then = (resolve: (value: unknown) => unknown) => Promise.resolve(rows).then(resolve);
    return node;
  };
  return { select: () => chain() };
};

const makeBlockService = (rows: unknown[]) =>
  createBlockService({
    db: {
      ...fakeDb(rows),
      insert: () => ({
        values: () => ({
          onConflictDoUpdate: async () => undefined,
          onConflictDoNothing: async () => undefined,
        }),
      }),
    } as never,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    blocks: {} as any,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    rpcManager: {} as any,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    blockCache: { get: () => undefined, set: () => undefined } as any,
    createRetryableRpcCall: ((fn: unknown) => fn) as never,
    createRetryableDbCall: ((fn: unknown) => fn) as never,

    logError: () => undefined,
  });

const makeTransactionService = (rows: unknown[]) =>
  createTransactionService({
    db: fakeDb(rows) as never,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    transactions: {} as any,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    blocks: {} as any,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    rpcManager: {} as any,
  });

describe('DB timestamps are unix seconds, not milliseconds', () => {
  it('formatBlock turns the stored seconds into the real block time', async () => {
    const service = makeBlockService([row({})]);

    const block = await service.getBlockByNumber(1, 23_500_000n);

    expect(block?.timestamp?.toISOString()).toBe(ISO);
  });

  it('formatTransaction turns the stored seconds into the real block time', async () => {
    const service = makeTransactionService([
      row({ hash: '0xdead', blockNumber: 23_500_000n, transactionIndex: 0, value: '5' }),
    ]);

    const tx = await service.getTransactionByHash(1, '0xdead');

    expect(tx?.timestamp?.toISOString()).toBe(ISO);
  });

  it('the API payload carries the real ISO timestamp, not 1970', async () => {
    const service = makeBlockService([row({})]);
    const block = await service.getBlockByNumber(1, 23_500_000n);

    const payload = formatBlockForApi(block);

    expect(payload?.timestamp).toBe(ISO);
  });

  it('the transaction API payload carries the real ISO timestamp', async () => {
    const service = makeTransactionService([
      row({ hash: '0xdead', blockNumber: 23_500_000n, transactionIndex: 0, value: '5' }),
    ]);
    const tx = await service.getTransactionByHash(1, '0xdead');

    const payload = formatTransactionForApi(tx);

    expect(payload?.timestamp).toBe(ISO);
  });

  it('indexedAt survives the row round-trip as a Date', async () => {
    const service = makeBlockService([row({})]);

    const block = await service.getBlockByNumber(1, 23_500_000n);

    expect(block?.indexedAt?.toISOString()).toBe('2026-01-01T00:00:00.000Z');
  });

  it('drizzle returns camelCase rows, and every field survives the round-trip', async () => {
    const service = makeTransactionService([
      row({
        hash: '0xdead',
        blockNumber: 23_500_000n,
        transactionIndex: 4,
        fromAddress: '0x1111111111111111111111111111111111111111',
        toAddress: '0x2222222222222222222222222222222222222222',
        value: 1234567890123456789n,
        gasLimit: 21_000n,
        gasPrice: 1_000_000_007n,
        gasUsed: 20_000n,
        effectiveGasPrice: 999_999_999n,
        status: 1,
        type: 2,
        nonce: 7n,
        inputData: '0xdeadbeef',
        contractAddress: '0x3333333333333333333333333333333333333333',
      }),
    ]);

    const tx = await service.getTransactionByHash(1, '0xdead');
    if (tx === null) throw new Error('expected the stored transaction to be served');

    expect(tx.chainId).toBe(1);
    expect(tx.blockNumber).toBe(23_500_000n);
    expect(tx.transactionIndex).toBe(4);
    expect(tx.fromAddress).toBe('0x1111111111111111111111111111111111111111');
    expect(tx.toAddress).toBe('0x2222222222222222222222222222222222222222');
    expect(tx.value).toBe('1234567890123456789');
    expect(tx.gasLimit).toBe(21_000n);
    expect(tx.gasPrice).toBe(1_000_000_007n);
    expect(tx.gasUsed).toBe(20_000n);
    expect(tx.effectiveGasPrice).toBe(999_999_999n);
    expect(tx.status).toBe(1);
    expect(tx.type).toBe(2);
    expect(tx.nonce).toBe(7n);
    expect(tx.inputData).toBe('0xdeadbeef');
    expect(tx.contractAddress).toBe('0x3333333333333333333333333333333333333333');
  });

  it('a bigint `value` column is stringified exactly, never flattened to 0', async () => {
    const service = makeTransactionService([
      row({ hash: '0xdead', blockNumber: 1n, transactionIndex: 0, value: 1n }),
    ]);

    const tx = await service.getTransactionByHash(1, '0xdead');
    if (tx === null) throw new Error('expected the stored transaction to be served');

    expect(tx.value).toBe('1');
  });
});
