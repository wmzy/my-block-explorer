import { describe, it, expect, vi, beforeEach } from 'vitest';

import { getTransactionByHash } from '@/util/blockRpcData';
import { createRpcClient } from '@/util/realTimeData';

vi.mock('@/util/realTimeData', () => ({
  createRpcClient: vi.fn(),
}));

const TX_HASH = '0xabc0000000000000000000000000000000000000000000000000000000000def';

const pendingRpcTx = {
  hash: TX_HASH,
  blockNumber: null,
  transactionIndex: null,
  from: '0x1111111111111111111111111111111111111111',
  to: '0x2222222222222222222222222222222222222222',
  value: 1_000_000_000_000_000_000n,
  gas: 21_000n,
  nonce: 7,
  type: 'eip1559',
  input: '0x',
};

const minedRpcTx = {
  ...pendingRpcTx,
  blockNumber: 18_000_001n,
  transactionIndex: 5,
};

const receipt = {
  status: 'success',
  gasUsed: 21_000n,
  effectiveGasPrice: 20_000_000_000n,
  logs: [],
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('getTransactionByHash block-position serialization', () => {
  it('serializes a pending transaction (null blockNumber) with null fields, not 0', async () => {
    const getBlock = vi.fn();
    vi.mocked(createRpcClient).mockResolvedValue({
      getTransaction: vi.fn().mockResolvedValue(pendingRpcTx),
      getTransactionReceipt: vi.fn().mockRejectedValue(new Error('not found')),
      getBlock,
    } as never);

    const tx = await getTransactionByHash(1, TX_HASH);

    expect(tx.blockNumber).toBeNull();
    expect(tx.transactionIndex).toBeNull();
    expect(tx.status).toBe(-1);
    expect(tx.timestamp).toBeUndefined();
    expect(getBlock).not.toHaveBeenCalled();
  });

  it('serializes a mined transaction with string blockNumber and numeric index', async () => {
    vi.mocked(createRpcClient).mockResolvedValue({
      getTransaction: vi.fn().mockResolvedValue(minedRpcTx),
      getTransactionReceipt: vi.fn().mockResolvedValue(receipt),
      getBlock: vi.fn().mockResolvedValue({ timestamp: 1_700_000_000n }),
    } as never);

    const tx = await getTransactionByHash(1, TX_HASH);

    expect(tx.blockNumber).toBe('18000001');
    expect(tx.transactionIndex).toBe(5);
    expect(tx.status).toBe(1);
    expect(tx.timestamp).toBe(new Date(1_700_000_000_000).toISOString());
  });
});
