type RpcClient = {
  getBlockNumber: () => Promise<bigint>;
  getLogs: (args: {
    address: `0x${string}`;
    fromBlock: bigint;
    toBlock: bigint;
  }) => Promise<Array<{ blockNumber: bigint }>>;
};

const CREATION_PROBE_WINDOW = 10_000n;

export const getContractCreationBlock = async (
  client: unknown,
  contractAddress: string,
): Promise<bigint | null> => {
  const rpc = client as RpcClient;
  const addr = contractAddress as `0x${string}`;

  try {
    const latestBlock = await rpc.getBlockNumber();

    if (latestBlock + 1n < CREATION_PROBE_WINDOW) return null;

    let searchHigh = latestBlock;
    let span = CREATION_PROBE_WINDOW;

    while (span >= CREATION_PROBE_WINDOW) {
      const fromBlock = searchHigh - span + 1n;
      const toBlock = searchHigh;

      let logs: Array<{ blockNumber: bigint }>;
      try {
        logs = await rpc.getLogs({ address: addr, fromBlock, toBlock });
      } catch {
        return null;
      }

      if (logs.length > 0) {
        return fromBlock > 100n ? fromBlock - 100n : 0n;
      }

      searchHigh = fromBlock - 1n;
      span = span * 2n;
      if (span > searchHigh + 1n) span = searchHigh + 1n;
    }

    return null;
  } catch {
    return null;
  }
};
