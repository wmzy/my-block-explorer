import { describe, it, expect, vi, beforeEach } from 'vitest';

import { createTransactionService } from '@/services/TransactionService';

const CHAIN_ID = 1;
const ADDRESS = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' as const;
const HASH: `0x${string}` = `0x${'11'.repeat(32)}`;
const BLOCK_TIMESTAMP = 1_700_000_000;

type RpcTx = Record<string, unknown>;

const minedTx = (): RpcTx => ({
  hash: HASH,
  blockNumber: 42n,
  transactionIndex: 7,
  from: ADDRESS,
  to: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
  value: 1_000n,
  gas: 21_000n,
  gasPrice: 5n,
  nonce: 0n,
  input: '0x',
  type: 'legacy',
});

const receipt = (logs = 3) => ({
  status: 'success' as const,
  blockNumber: 42n,
  gasUsed: 21_000n,
  effectiveGasPrice: 5n,
  cumulativeGasUsed: 21_000n,
  contractAddress: null,
  logs: Array.from({ length: logs }, (_, i) => ({ logIndex: i })),
});

type Harness = {
  service: ReturnType<typeof createTransactionService>;
  inserted: Array<Record<string, unknown>>;
  setReceipt: (impl: () => Promise<unknown>) => void;
};

const harness = (): Harness => {
  const inserted: Array<Record<string, unknown>> = [];
  let selects = 0;

  const chainable = (rows: unknown[]) => {
    const node: Record<string, unknown> = {};
    for (const method of ['from', 'where', 'orderBy', 'limit', 'groupBy']) {
      node[method] = () => node;
    }
    node.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
      Promise.resolve(rows).then(resolve, reject);
    return node;
  };

  const db = {
    select: () => {
      const call = selects++;
      if (call === 0) return chainable([]);
      return chainable(inserted.length > 0 ? [...inserted] : [{ timestamp: BLOCK_TIMESTAMP }]);
    },
    insert: () => ({
      values: (row: Record<string, unknown>) => {
        inserted.push(row);
        return {
          onConflictDoUpdate: () => chainable([]),
        };
      },
    }),
  };

  const getTransactionReceipt = vi.fn(async () => receipt());

  const service = createTransactionService({
    db: db as never,
    transactions: {} as never,
    blocks: {} as never,
    rpcManager: {
      getClient: vi.fn(async () => ({
        getTransaction: vi.fn(async () => minedTx()),
        getTransactionReceipt,
        getBlock: vi.fn(async () => ({ timestamp: BigInt(BLOCK_TIMESTAMP) })),
        getBlockByNumber: vi.fn(async () => ({ timestamp: BigInt(BLOCK_TIMESTAMP) })),
      })),
    } as never,
  });

  return {
    service,
    inserted,
    setReceipt: impl => {
      getTransactionReceipt.mockImplementation(impl as never);
    },
  };
};

const transportFailure = () => new Error('fetch failed: ECONNRESET');

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

describe('TransactionService — a receipt that could not be read is never stored as a fact', () => {
  it('retries a dropped receipt read once and stores the real receipt', async () => {
    const { service, inserted, setReceipt } = harness();
    let attempts = 0;
    setReceipt(async () => {
      attempts += 1;
      if (attempts === 1) throw transportFailure();
      return receipt(5);
    });

    const result = await service.getTransactionByHash(CHAIN_ID, HASH);

    expect(attempts).toBe(2);
    expect(result?.status).toBe(1);
    expect(result?.logsCount).toBe(5);
    expect(inserted).toHaveLength(1);
    expect(inserted[0]?.logsCount).toBe(5);
  });

  it('does not persist a row when the receipt read fails after the retry', async () => {
    const { service, inserted, setReceipt } = harness();
    setReceipt(async () => {
      throw transportFailure();
    });

    await expect(service.getTransactionByHash(CHAIN_ID, HASH)).rejects.toThrow();

    expect(inserted).toHaveLength(0);
  });

  it('reports the receipt failure instead of answering "not found"', async () => {
    const { service, setReceipt } = harness();
    setReceipt(async () => {
      throw transportFailure();
    });

    await expect(service.getTransactionByHash(CHAIN_ID, HASH)).rejects.toThrow();
  });

  it('treats a not-yet-mined transaction as data and stores no receipt facts', async () => {
    const { service, inserted, setReceipt } = harness();
    setReceipt(async () => {
      const error = new Error('Transaction receipt could not be found.');
      error.name = 'TransactionReceiptNotFoundError';
      throw error;
    });

    const result = await service.getTransactionByHash(CHAIN_ID, HASH);

    expect(result?.hash).toBe(HASH);
    expect(result?.status).toBeUndefined();
    expect(result?.logsCount).toBeUndefined();
    expect(inserted).toHaveLength(0);
  });

  it('keeps the mined receipt facts addressable through the API formatter', async () => {
    const { service, setReceipt } = harness();
    setReceipt(async () => receipt(2));

    const result = await service.getTransactionByHash(CHAIN_ID, HASH);

    expect(result?.blockNumber).toBe(42n);
    expect(result?.nonce).toBe(0n);
    expect(result?.gasUsed).toBe(21_000n);
    expect(result?.timestamp).toEqual(new Date(BLOCK_TIMESTAMP * 1000));
  });
});
