import { describe, it, expect } from 'vitest';
import { getContractCreationBlock } from '@/util/events';

type Log = { blockNumber: bigint };

const makeClient = (latest: bigint, eventsAt: (from: bigint, to: bigint) => Log[]) => {
  const windows: Array<{ fromBlock: bigint; toBlock: bigint }> = [];
  return {
    windows,
    client: {
      getBlockNumber: async () => latest,
      getLogs: async ({ fromBlock, toBlock }: { fromBlock: bigint; toBlock: bigint }) => {
        windows.push({ fromBlock, toBlock });
        return eventsAt(fromBlock, toBlock);
      },
    },
  };
};

const ADDR = '0x1111111111111111111111111111111111111111' as `0x${string}`;

describe('getContractCreationBlock refuses to fabricate a boundary', () => {
  it('returns null (not a guessed block) when no events are found anywhere', async () => {
    const { client } = makeClient(10_000_000n, () => []);

    const result = await getContractCreationBlock(client, ADDR);

    expect(result).toBeNull();
  });

  it('returns null on a chain too young for any probe window instead of answering 0', async () => {
    const { client } = makeClient(5_000n, () => []);

    const result = await getContractCreationBlock(client, ADDR);

    expect(result).toBeNull();
  });

  it('returns null when the RPC fails, instead of a fabricated fallback', async () => {
    const client = {
      getBlockNumber: async () => {
        throw new Error('node unreachable');
      },
      getLogs: async () => [],
    };

    const result = await getContractCreationBlock(client, ADDR);

    expect(result).toBeNull();
  });

  it('bounds a contract that emits in every window at the first window, never below', async () => {
    const created = 9_970_000n;
    const latest = 10_000_000n;
    const { client } = makeClient(latest, (from, to) => {
      const logs: Log[] = [];
      const start = from > created ? from : created;
      for (let b = start; b <= to; b += 1_000n) logs.push({ blockNumber: b });
      return logs;
    });

    const result = await getContractCreationBlock(client, ADDR);

    expect(result).not.toBeNull();
    expect(result as bigint).toBe(9_989_901n);
  });

  it('descends past empty recent blocks to find events in an older band', async () => {
    const created = 14_000_000n;
    const activeUntil = 15_000_000n;
    const latest = 22_000_000n;
    const { client, windows } = makeClient(latest, (from, to) => {
      if (to < created || from > activeUntil) return [];
      return [{ blockNumber: from > created ? from : created }];
    });

    const result = await getContractCreationBlock(client, ADDR);

    expect(result).not.toBeNull();
    expect(result as bigint).toBeLessThanOrEqual(created);
    expect(windows.length).toBeGreaterThan(1);
  });

  it('tiles the chain with abutting windows, never leaving an unprobed gap', async () => {
    const latest = 22_000_000n;
    const { client, windows } = makeClient(latest, () => []);

    await getContractCreationBlock(client, ADDR);

    expect(windows.length).toBeGreaterThan(1);
    let expectedTo = latest;
    for (const w of windows) {
      expect(w.toBlock).toBe(expectedTo);
      expect(w.toBlock).toBeGreaterThanOrEqual(w.fromBlock);
      expectedTo = w.fromBlock - 1n;
    }
    expect(expectedTo).toBeLessThan(0n);
  });
});
