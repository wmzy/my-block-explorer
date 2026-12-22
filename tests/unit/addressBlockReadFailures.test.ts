import { describe, it, expect, vi } from 'vitest';
import { createAddressService } from '@/services/AddressService';

const A = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const LATEST = 64n;

type Block = {
  number: bigint;
  timestamp: bigint;
  transactions: { hash: string; from: string; to: string | null; value: bigint; input: string }[];
};

const blockWith = (number: bigint, ...txs: Block['transactions']): Block => ({
  number,
  timestamp: 1_700_000_000n,
  transactions: txs,
});

const inTx = (block: bigint) => ({
  hash: `0xtx-${block.toString()}`,
  from: '0xdddddddddddddddddddddddddddddddddddddddd',
  to: A,
  value: 1_000n,
  input: '0x',
});

const outTx = (block: bigint) => ({
  hash: `0xout-${block.toString()}`,
  from: A,
  to: '0xcccccccccccccccccccccccccccccccccccccccc',
  value: 7_000n,
  input: '0x',
});

const balanceProfile = async ({ blockNumber }: { blockNumber?: bigint }) =>
  blockNumber === undefined || blockNumber >= 40n ? 2n : 1n;

const makeService = (getBlock: (blockNumber: bigint) => Promise<Block | null | undefined>) => {
  const client = {
    getTransactionCount: vi.fn().mockResolvedValue(4),
    getBlockNumber: vi.fn().mockResolvedValue(LATEST),
    getBalance: vi.fn(balanceProfile),
    getBlock: vi.fn(async ({ blockNumber }: { blockNumber: bigint }) => getBlock(blockNumber)),
  };
  const service = createAddressService({
    db: undefined as unknown as Parameters<typeof createAddressService>[0]['db'],
    indexedAddresses: undefined as unknown as Parameters<
      typeof createAddressService
    >[0]['indexedAddresses'],
    rpcManager: { getClient: vi.fn().mockResolvedValue(client) } as unknown as Parameters<
      typeof createAddressService
    >[0]['rpcManager'],
    contractSourceService: undefined as unknown as Parameters<
      typeof createAddressService
    >[0]['contractSourceService'],
  });
  return { service, client };
};

const blocksWithHit = (blockNumber: bigint): Block =>
  blockNumber === 40n ? blockWith(40n, inTx(40n), outTx(40n)) : blockWith(blockNumber);

describe('address discovery walk — a failed block read is never data', () => {
  it('retries a transient getBlock failure once and still discovers the block', async () => {
    const attempts = new Map<bigint, number>();
    const { service, client } = makeService(async blockNumber => {
      attempts.set(blockNumber, (attempts.get(blockNumber) ?? 0) + 1);
      if (blockNumber === 40n && attempts.get(40n) === 1) throw new Error('socket hang up');
      return blocksWithHit(blockNumber);
    });

    const result = await service.getAddressTransactions(120, A, 20, 0);

    expect(result.coverage).toBe('partial');
    expect(result.transactions.map(row => row.hash)).toEqual(['0xtx-40', '0xout-40']);
    expect(attempts.get(40n)).toBe(2);
    const others = [...attempts.entries()].filter(([block]) => block !== 40n);
    expect(others.every(([, count]) => count === 1)).toBe(true);
    expect(client.getBlock).toHaveBeenCalled();
  });

  it('a block read that survives the retry fails the search honestly instead of dropping its transactions', async () => {
    const { service } = makeService(async blockNumber => {
      if (blockNumber === 40n) throw new Error('provider 500');
      return blocksWithHit(blockNumber);
    });

    const result = await service.getAddressTransactions(121, A, 20, 0);

    expect(result).toMatchObject({
      transactions: [],
      total: 0,
      method: 'fallback',
      coverage: 'none',
      reason: 'search-failed',
    });
  });

  it('a null/undefined block (viem folding a 0x empty block) is data, not a failure', async () => {
    const { service, client } = makeService(async blockNumber => {
      if (blockNumber === 40n) return undefined;
      return blockWith(blockNumber);
    });

    const result = await service.getAddressTransactions(122, A, 20, 0);

    expect(result.coverage).toBe('partial');
    expect(result.transactions).toEqual([]);
    expect(result.reason).toBeUndefined();
    const stepBlockCalls = client.getBlock.mock.calls.filter(
      call => call[0].blockNumber === 40n,
    );
    expect(stepBlockCalls).toHaveLength(1);
  });
});
