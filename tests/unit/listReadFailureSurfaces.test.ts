import { describe, it, expect, vi } from 'vitest';

import { createTransactionService } from '@/services/TransactionService';

const dbReadFailure = () =>
  new Error('Failed query: Catalog Error: Table with address does not exist');

const chainable = (rows: unknown[]) => {
  const node: Record<string, unknown> = {};
  for (const method of ['from', 'where', 'orderBy', 'limit', 'offset', 'groupBy']) {
    node[method] = () => node;
  }
  node.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
    Promise.resolve(rows).then(resolve, reject);
  return node;
};

const makeTransactionService = (select: () => unknown) =>
  createTransactionService({
    db: { select } as never,
    transactions: {} as never,
    blocks: {} as never,
    rpcManager: { getClient: vi.fn() } as never,
  });

describe('a failed list read is not an empty list', () => {
  it('TransactionService.getLatestTransactions rejects instead of an empty page', async () => {
    const service = makeTransactionService(() => {
      throw dbReadFailure();
    });

    await expect(service.getLatestTransactions(1, 20, 0)).rejects.toThrow(/Failed query/);
  });

  it('TransactionService.getLatestTransactions still answers an empty page for an empty table', async () => {
    const service = makeTransactionService(() => chainable([]));

    await expect(service.getLatestTransactions(1, 20, 0)).resolves.toEqual({
      transactions: [],
      total: 0,
    });
  });
});
