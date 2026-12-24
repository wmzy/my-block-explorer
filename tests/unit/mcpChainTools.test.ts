import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, describe, expect, it } from 'vitest';
import { encodeAbiParameters, getAddress, parseAbiParameters } from 'viem';
import { createExplorerMcpServer } from '@/mcp/server';
import { ExplorerApi } from '@/mcp/rest';
import type { ChainMeta, RpcReader } from '@/mcp/rpc';
import { MAX_TOKEN_TRANSFER_LIMIT, MAX_TOKEN_TRANSFER_WINDOW } from '@/mcp/chainTools';

const CHAIN: ChainMeta = {
  chainId: 1,
  name: 'Ethereum',
  symbol: 'ETH',
  rpcUrl: 'http://rpc.test',
  rpcSource: 'viem-default',
};

const FAR_BLOCK = 19_000_000;

type RecordedCall = { method: string; args: unknown[] };

function stubRpc(overrides: Partial<RpcReader> = {}, recorded: RecordedCall[] = []): RpcReader {
  return {
    chainMeta: async () => CHAIN,
    getBlock: async () => null,
    getTransactionWithReceipt: async () => ({ transaction: null, receipt: null }),
    getAddressState: async () => ({ chain: CHAIN, balance: 0n, nonce: 0, code: '0x' }),
    getStorageAt: async () => '0x',
    callReadonly: async () => null,
    getBlockNumber: async chainId => {
      recorded.push({ method: 'getBlockNumber', args: [chainId] });
      return FAR_BLOCK;
    },
    debugTrace: async () => ({}),
    traceReplay: async () => ({}),
    feeHistory: async (chainId, blockCount, rewardPercentiles) => {
      recorded.push({ method: 'feeHistory', args: [chainId, blockCount, rewardPercentiles] });
      return {};
    },
    ethGetLogs: async (chainId, filter) => {
      recorded.push({ method: 'ethGetLogs', args: [chainId, filter] });
      return [];
    },
    getEnsAddress: async (chainId, name) => {
      recorded.push({ method: 'getEnsAddress', args: [chainId, name] });
      return null;
    },
    ...overrides,
  };
}

let restoreClose: (() => Promise<void>) | null = null;

afterEach(async () => {
  await restoreClose?.();
  restoreClose = null;
});

async function connect(overrides: Partial<RpcReader> = {}, recorded: RecordedCall[] = []) {
  const api = new ExplorerApi('http://127.0.0.1:8201');
  const server = createExplorerMcpServer({ api, rpc: stubRpc(overrides, recorded) });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test-client', version: '0.0.0' });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  restoreClose = async () => {
    await client.close();
    await server.close();
  };
  return { client };
}

function textOf(result: unknown): string {
  const content = (result as { content?: unknown }).content;
  if (!Array.isArray(content)) return '';
  const first = content[0] as { text?: unknown } | undefined;
  return typeof first?.text === 'string' ? first.text : '';
}

function payloadOf(result: unknown): Record<string, unknown> {
  const structured = (result as { structuredContent?: unknown }).structuredContent;
  if (structured !== null && typeof structured === 'object' && !Array.isArray(structured)) {
    return structured as Record<string, unknown>;
  }
  return JSON.parse(textOf(result)) as Record<string, unknown>;
}

const TRANSFER_TOPIC0 = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const TRANSFER_SINGLE_TOPIC0 = '0xc3d58168c5ae7397731d063d5bbf3d657854427343f4c083240f7aacaa2d0f62';
const TRANSFER_BATCH_TOPIC0 = '0x4a39dc06d4c0dbc64b70af90fd698a233a518aa5d07e595d983b8c0526c8f7fb';
const ALL_TRANSFER_TOPICS = [TRANSFER_TOPIC0, TRANSFER_SINGLE_TOPIC0, TRANSFER_BATCH_TOPIC0];

const TOKEN = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const SENDER = '0x1111111111111111111111111111111111111111';
const RECIPIENT = '0x2222222222222222222222222222222222222222';
const OPERATOR = '0x4444444444444444444444444444444444444444';

const padAddress = (address: string): string =>
  `0x${'0'.repeat(24)}${address.slice(2).toLowerCase()}`;
const word = (value: number | bigint): string =>
  `0x${BigInt(value).toString(16).padStart(64, '0')}`;
const txHash = (n: number): string => `0x${n.toString(16).padStart(64, '0')}`;
const blockHex = (n: number): string => `0x${n.toString(16)}`;

function erc20Log(overrides: Record<string, unknown> = {}) {
  return {
    address: TOKEN,
    topics: [TRANSFER_TOPIC0, padAddress(SENDER), padAddress(RECIPIENT)],
    data: word(1000),
    blockNumber: blockHex(FAR_BLOCK),
    logIndex: '0x3',
    transactionHash: txHash(3),
    removed: false,
    ...overrides,
  };
}

function erc721Log(overrides: Record<string, unknown> = {}) {
  return {
    address: TOKEN,
    topics: [TRANSFER_TOPIC0, padAddress(SENDER), padAddress(RECIPIENT), word(42)],
    data: '0x',
    blockNumber: blockHex(FAR_BLOCK),
    logIndex: '0x1',
    transactionHash: txHash(1),
    removed: false,
    ...overrides,
  };
}

function erc1155SingleLog(overrides: Record<string, unknown> = {}) {
  return {
    address: TOKEN,
    topics: [
      TRANSFER_SINGLE_TOPIC0,
      padAddress(OPERATOR),
      padAddress(SENDER),
      padAddress(RECIPIENT),
    ],
    data: `0x${word(7).slice(2)}${word(5).slice(2)}`,
    blockNumber: blockHex(FAR_BLOCK),
    logIndex: '0x2',
    transactionHash: txHash(2),
    removed: false,
    ...overrides,
  };
}

function erc1155BatchLog(overrides: Record<string, unknown> = {}) {
  const data = encodeAbiParameters(parseAbiParameters('uint256[], uint256[]'), [
    [1n, 2n],
    [10n, 20n],
  ]);
  return {
    address: TOKEN,
    topics: [
      TRANSFER_BATCH_TOPIC0,
      padAddress(OPERATOR),
      padAddress(SENDER),
      padAddress(RECIPIENT),
    ],
    data,
    blockNumber: blockHex(FAR_BLOCK),
    logIndex: '0x4',
    transactionHash: txHash(4),
    removed: false,
    ...overrides,
  };
}

function tokenTransferLogFilters(recorded: RecordedCall[]) {
  return recorded
    .filter(call => call.method === 'ethGetLogs')
    .map(call => {
      const filter = call.args[1] as { fromBlock: number; toBlock: number };
      return { fromBlock: filter.fromBlock, toBlock: filter.toBlock };
    });
}

describe('get_token_transfers', () => {
  it('decodes ERC-20 / ERC-721 / ERC-1155 logs, sorts them, and defaults toBlock to the latest block', async () => {
    const recorded: RecordedCall[] = [];
    const handle = await connect(
      {
        ethGetLogs: async (chainId, filter) => {
          recorded.push({ method: 'ethGetLogs', args: [chainId, filter] });
          return [erc20Log(), erc721Log(), erc1155SingleLog(), erc1155BatchLog()];
        },
      },
      recorded,
    );
    const result = await handle.client.callTool({
      name: 'get_token_transfers',
      arguments: { chainId: 1, fromBlock: FAR_BLOCK },
    });
    expect(result.isError).toBeFalsy();
    expect(recorded).toEqual([
      { method: 'getBlockNumber', args: [1] },
      {
        method: 'ethGetLogs',
        args: [1, { fromBlock: FAR_BLOCK, toBlock: FAR_BLOCK, topic0s: ALL_TRANSFER_TOPICS }],
      },
    ]);
    const body = payloadOf(result);
    expect(body).toMatchObject({
      chain: { chainId: 1, name: 'Ethereum', symbol: 'ETH', rpcSource: 'viem-default' },
      window: { fromBlock: FAR_BLOCK, toBlock: FAR_BLOCK },
      token: null,
      coverage: 'live',
      source: 'rpc:eth_getLogs',
      totalReturned: 4,
      truncated: false,
      partial: false,
      chunksScanned: 1,
      requests: 1,
      undecodableLogs: 0,
      removedLogs: 0,
    });
    expect(String(body.note)).toContain('not a complete address history');
    const transfers = body.transfers as Array<Record<string, unknown>>;
    expect(transfers.map(row => row.kind)).toEqual([
      'erc721',
      'erc1155_single',
      'erc20',
      'erc1155_batch',
    ]);
    expect(transfers[0]).toMatchObject({
      blockNumber: FAR_BLOCK,
      logIndex: 1,
      transactionHash: txHash(1),
      token: TOKEN,
      from: getAddress(SENDER),
      to: getAddress(RECIPIENT),
      tokenId: '42',
    });
    expect(transfers[1]).toMatchObject({
      kind: 'erc1155_single',
      logIndex: 2,
      token: TOKEN,
      from: getAddress(SENDER),
      to: getAddress(RECIPIENT),
      id: '7',
      amount: '5',
    });
    expect(transfers[2]).toMatchObject({
      kind: 'erc20',
      logIndex: 3,
      value: '1000',
      from: getAddress(SENDER),
      to: getAddress(RECIPIENT),
    });
    expect(transfers[3]).toMatchObject({
      kind: 'erc1155_batch',
      logIndex: 4,
      ids: ['1', '2'],
      amounts: ['10', '20'],
    });
  });

  it('rejects toBlock < fromBlock', async () => {
    const recorded: RecordedCall[] = [];
    const handle = await connect({}, recorded);
    const result = await handle.client.callTool({
      name: 'get_token_transfers',
      arguments: { chainId: 1, fromBlock: 100, toBlock: 99 },
    });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('toBlock (99) must be >= fromBlock (100)');
    expect(recorded).toEqual([]);
  });

  it('rejects a block window larger than the limit', async () => {
    const recorded: RecordedCall[] = [];
    const handle = await connect({}, recorded);
    const result = await handle.client.callTool({
      name: 'get_token_transfers',
      arguments: { chainId: 1, fromBlock: 0, toBlock: MAX_TOKEN_TRANSFER_WINDOW },
    });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('5001');
    expect(textOf(result)).toContain(String(MAX_TOKEN_TRANSFER_WINDOW));
    expect(recorded).toEqual([]);
  });

  it('scans a full 5000-block window in 1000-block chunks', async () => {
    const recorded: RecordedCall[] = [];
    const handle = await connect({}, recorded);
    const result = await handle.client.callTool({
      name: 'get_token_transfers',
      arguments: { chainId: 1, fromBlock: 0, toBlock: MAX_TOKEN_TRANSFER_WINDOW - 1 },
    });
    expect(result.isError).toBeFalsy();
    expect(tokenTransferLogFilters(recorded)).toEqual([
      { fromBlock: 0, toBlock: 999 },
      { fromBlock: 1000, toBlock: 1999 },
      { fromBlock: 2000, toBlock: 2999 },
      { fromBlock: 3000, toBlock: 3999 },
      { fromBlock: 4000, toBlock: 4999 },
    ]);
    expect(payloadOf(result)).toMatchObject({
      coverage: 'live',
      chunksScanned: 5,
      requests: 5,
    });
  });

  it('validates the token filter, forwards it checksummed, and keeps the topic0 OR list', async () => {
    const recorded: RecordedCall[] = [];
    const tokenInput = TOKEN.toLowerCase();
    const handle = await connect({}, recorded);
    const result = await handle.client.callTool({
      name: 'get_token_transfers',
      arguments: { chainId: 1, fromBlock: 10, toBlock: 20, token: tokenInput },
    });
    expect(result.isError).toBeFalsy();
    expect(recorded).toEqual([
      {
        method: 'ethGetLogs',
        args: [
          1,
          {
            address: getAddress(tokenInput),
            fromBlock: 10,
            toBlock: 20,
            topic0s: ALL_TRANSFER_TOPICS,
          },
        ],
      },
    ]);
    expect(payloadOf(result).token).toBe(tokenInput);
  });

  it('rejects an invalid token address before touching RPC', async () => {
    const recorded: RecordedCall[] = [];
    const handle = await connect({}, recorded);
    const result = await handle.client.callTool({
      name: 'get_token_transfers',
      arguments: { chainId: 1, fromBlock: 0, toBlock: 10, token: '0x1234' },
    });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('Invalid address');
    expect(recorded).toEqual([]);
  });

  it('halves the chunk on a retryable range error and retries the same cursor', async () => {
    const recorded: RecordedCall[] = [];
    let attempts = 0;
    const handle = await connect(
      {
        ethGetLogs: async (chainId, filter) => {
          recorded.push({ method: 'ethGetLogs', args: [chainId, filter] });
          attempts += 1;
          if (attempts === 1) throw new Error('block range too large');
          return [];
        },
      },
      recorded,
    );
    const result = await handle.client.callTool({
      name: 'get_token_transfers',
      arguments: { chainId: 1, fromBlock: 1000, toBlock: 2000 },
    });
    expect(result.isError).toBeFalsy();
    expect(tokenTransferLogFilters(recorded)).toEqual([
      { fromBlock: 1000, toBlock: 1999 },
      { fromBlock: 1000, toBlock: 1499 },
      { fromBlock: 1500, toBlock: 1999 },
      { fromBlock: 2000, toBlock: 2000 },
    ]);
    expect(payloadOf(result)).toMatchObject({
      coverage: 'live',
      partial: false,
      requests: 4,
      chunksScanned: 3,
    });
  });

  it('returns a partial result when retryable errors persist at the minimum chunk', async () => {
    const recorded: RecordedCall[] = [];
    const handle = await connect(
      {
        ethGetLogs: async (chainId, filter) => {
          recorded.push({ method: 'ethGetLogs', args: [chainId, filter] });
          throw new Error('block range too large');
        },
      },
      recorded,
    );
    const result = await handle.client.callTool({
      name: 'get_token_transfers',
      arguments: { chainId: 1, fromBlock: 0, toBlock: 100 },
    });
    expect(result.isError).toBeFalsy();
    const body = payloadOf(result);
    expect(body).toMatchObject({
      coverage: 'partial',
      partial: true,
      truncated: false,
      failedRange: { fromBlock: 0, toBlock: 9 },
      error: 'block range too large',
      chunksScanned: 0,
      requests: 5,
      transfers: [],
    });
  });

  it('keeps already-decoded rows when a later chunk fails at the minimum chunk', async () => {
    const recorded: RecordedCall[] = [];
    const handle = await connect(
      {
        ethGetLogs: async (chainId, filter) => {
          recorded.push({ method: 'ethGetLogs', args: [chainId, filter] });
          if (recorded.length === 1) {
            return [erc20Log({ blockNumber: '0xa', logIndex: '0x1' })];
          }
          throw new Error('block range too large');
        },
      },
      recorded,
    );
    const result = await handle.client.callTool({
      name: 'get_token_transfers',
      arguments: { chainId: 1, fromBlock: 0, toBlock: 1000 },
    });
    expect(result.isError).toBeFalsy();
    const body = payloadOf(result);
    expect(body).toMatchObject({
      coverage: 'partial',
      partial: true,
      failedRange: { fromBlock: 1000, toBlock: 1000 },
      chunksScanned: 1,
      requests: 9,
    });
    const transfers = body.transfers as Array<Record<string, unknown>>;
    expect(transfers).toHaveLength(1);
    expect(transfers[0]).toMatchObject({ kind: 'erc20', blockNumber: 10, value: '1000' });
  });

  it('surfaces non-retryable RPC errors as tool errors', async () => {
    const recorded: RecordedCall[] = [];
    const handle = await connect(
      {
        ethGetLogs: async (chainId, filter) => {
          recorded.push({ method: 'ethGetLogs', args: [chainId, filter] });
          throw new Error('execution reverted');
        },
      },
      recorded,
    );
    const result = await handle.client.callTool({
      name: 'get_token_transfers',
      arguments: { chainId: 1, fromBlock: 0, toBlock: 100 },
    });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('execution reverted');
    expect(recorded).toHaveLength(1);
  });

  it('truncates at the limit, reports a resume block, and stops scanning further chunks', async () => {
    const recorded: RecordedCall[] = [];
    const handle = await connect(
      {
        ethGetLogs: async (chainId, filter) => {
          recorded.push({ method: 'ethGetLogs', args: [chainId, filter] });
          return [
            erc20Log({ blockNumber: '0x1e', logIndex: '0x1', transactionHash: txHash(30) }),
            erc20Log({ blockNumber: '0xa', logIndex: '0x2', transactionHash: txHash(10) }),
            erc20Log({ blockNumber: '0x14', logIndex: '0x3', transactionHash: txHash(20) }),
          ];
        },
      },
      recorded,
    );
    const result = await handle.client.callTool({
      name: 'get_token_transfers',
      arguments: { chainId: 1, fromBlock: 0, toBlock: 2500, limit: 2 },
    });
    expect(result.isError).toBeFalsy();
    const body = payloadOf(result);
    expect(body).toMatchObject({
      coverage: 'sampled',
      truncated: true,
      partial: false,
      totalReturned: 2,
      resumeFromBlock: 20,
      chunksScanned: 1,
      requests: 1,
    });
    expect(String(body.resumeNote)).toContain('fromBlock = 20');
    expect(String(body.resumeNote)).toContain('same block');
    const transfers = body.transfers as Array<Record<string, unknown>>;
    expect(transfers.map(row => row.blockNumber)).toEqual([10, 20]);
    expect(recorded).toHaveLength(1);
  });

  it('accepts the maximum limit in the schema and counts undecodable and removed logs', async () => {
    const recorded: RecordedCall[] = [];
    const handle = await connect(
      {
        ethGetLogs: async (chainId, filter) => {
          recorded.push({ method: 'ethGetLogs', args: [chainId, filter] });
          return [
            erc20Log({ blockNumber: '0x64', logIndex: '0x1' }),
            erc20Log({ blockNumber: '0x64', logIndex: '0x2', removed: true }),
            {
              address: TOKEN,
              topics: [`0x${'9'.repeat(64)}`, padAddress(SENDER), padAddress(RECIPIENT)],
              data: '0x',
              blockNumber: '0x64',
              logIndex: '0x3',
              transactionHash: txHash(5),
            },
            erc20Log({ blockNumber: '0x64', logIndex: '0x4', data: '0x1234' }),
            { address: TOKEN, topics: 'nope', data: '0x' },
            'garbage',
          ];
        },
      },
      recorded,
    );
    const result = await handle.client.callTool({
      name: 'get_token_transfers',
      arguments: { chainId: 1, fromBlock: 100, toBlock: 100, limit: MAX_TOKEN_TRANSFER_LIMIT },
    });
    expect(result.isError).toBeFalsy();
    const body = payloadOf(result);
    expect(body).toMatchObject({
      coverage: 'live',
      totalReturned: 1,
      undecodableLogs: 4,
      removedLogs: 1,
      truncated: false,
    });
  });

  it('fails when eth_getLogs returns a non-array result', async () => {
    const recorded: RecordedCall[] = [];
    const handle = await connect(
      {
        ethGetLogs: async (chainId, filter) => {
          recorded.push({ method: 'ethGetLogs', args: [chainId, filter] });
          return { ok: true };
        },
      },
      recorded,
    );
    const result = await handle.client.callTool({
      name: 'get_token_transfers',
      arguments: { chainId: 1, fromBlock: 0, toBlock: 10 },
    });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('non-array');
  });
});

describe('get_gas_oracle', () => {
  const FEE_HISTORY_RAW = {
    oldestBlock: '0x10',
    baseFeePerGas: ['0x64', '0x96', '0xc8'],
    gasUsedRatio: [0.5, 0.75],
    reward: [
      ['0x65', '0xc8', '0x12c'],
      ['0x96', '0x12c', '0x190'],
    ],
  };

  it('forwards the default params and computes averages, tiers and maxFee math', async () => {
    const recorded: RecordedCall[] = [];
    const handle = await connect(
      {
        feeHistory: async (chainId, blockCount, rewardPercentiles) => {
          recorded.push({ method: 'feeHistory', args: [chainId, blockCount, rewardPercentiles] });
          return FEE_HISTORY_RAW;
        },
      },
      recorded,
    );
    const result = await handle.client.callTool({
      name: 'get_gas_oracle',
      arguments: { chainId: 1 },
    });
    expect(result.isError).toBeFalsy();
    expect(recorded).toEqual([{ method: 'feeHistory', args: [1, 20, [10, 50, 90]] }]);
    const body = payloadOf(result);
    expect(body).toMatchObject({
      chain: { chainId: 1, name: 'Ethereum', symbol: 'ETH' },
      coverage: 'live',
      source: 'rpc:eth_feeHistory',
      blockCount: 20,
      blocksSampled: 2,
      oldestBlock: 16,
      newestBlock: 17,
      rewardPercentiles: [10, 50, 90],
      baseFeePerGasWei: '200',
      rewardsAvailable: true,
      safe: { percentile: 10, maxPriorityFeePerGasWei: '125', maxFeePerGasWei: '325' },
      proposed: { percentile: 50, maxPriorityFeePerGasWei: '250', maxFeePerGasWei: '450' },
      fast: { percentile: 90, maxPriorityFeePerGasWei: '350', maxFeePerGasWei: '550' },
    });
    expect(String(body.note)).toContain('Approximate EIP-1559 fee suggestions');
    expect(String(body.note)).not.toContain('The node returned no reward percentiles');
  });

  it('uses custom block windows and the middle index for even-length percentile lists', async () => {
    const recorded: RecordedCall[] = [];
    const raw = {
      oldestBlock: '0x64',
      baseFeePerGas: ['0x3e8', '0x44c'],
      gasUsedRatio: [0.4],
      reward: [['0x1', '0x2', '0x3', '0x4']],
    };
    const handle = await connect(
      {
        feeHistory: async (chainId, blockCount, rewardPercentiles) => {
          recorded.push({ method: 'feeHistory', args: [chainId, blockCount, rewardPercentiles] });
          return raw;
        },
      },
      recorded,
    );
    const result = await handle.client.callTool({
      name: 'get_gas_oracle',
      arguments: { chainId: 1, blockCount: 5, rewardPercentiles: [1, 20, 70, 99] },
    });
    expect(recorded).toEqual([{ method: 'feeHistory', args: [1, 5, [1, 20, 70, 99]] }]);
    const body = payloadOf(result);
    expect(body).toMatchObject({
      blockCount: 5,
      blocksSampled: 1,
      oldestBlock: 100,
      newestBlock: 100,
      baseFeePerGasWei: '1100',
      safe: { percentile: 1, maxPriorityFeePerGasWei: '1', maxFeePerGasWei: '1101' },
      proposed: { percentile: 70, maxPriorityFeePerGasWei: '3', maxFeePerGasWei: '1103' },
      fast: { percentile: 99, maxPriorityFeePerGasWei: '4', maxFeePerGasWei: '1104' },
    });
  });

  it('returns null priority fees and a caveat note when the node sends no rewards', async () => {
    const recorded: RecordedCall[] = [];
    let includeEmptyReward = false;
    const handle = await connect(
      {
        feeHistory: async (chainId, blockCount, rewardPercentiles) => {
          recorded.push({ method: 'feeHistory', args: [chainId, blockCount, rewardPercentiles] });
          return {
            oldestBlock: '0x10',
            baseFeePerGas: ['0x64', '0x96', '0xc8'],
            gasUsedRatio: [0.5, 0.6],
            ...(includeEmptyReward ? { reward: [] } : {}),
          };
        },
      },
      recorded,
    );
    const first = await handle.client.callTool({
      name: 'get_gas_oracle',
      arguments: { chainId: 1 },
    });
    const body = payloadOf(first);
    expect(body).toMatchObject({
      blocksSampled: 2,
      rewardsAvailable: false,
      baseFeePerGasWei: '200',
      safe: { percentile: 10, maxPriorityFeePerGasWei: null, maxFeePerGasWei: null },
      proposed: { percentile: 50, maxPriorityFeePerGasWei: null, maxFeePerGasWei: null },
      fast: { percentile: 90, maxPriorityFeePerGasWei: null, maxFeePerGasWei: null },
    });
    expect(String(body.note)).toContain(
      'The node returned no reward percentiles, so priority fees are null.',
    );

    includeEmptyReward = true;
    const second = await handle.client.callTool({
      name: 'get_gas_oracle',
      arguments: { chainId: 1 },
    });
    expect(payloadOf(second)).toMatchObject({ rewardsAvailable: false, blocksSampled: 2 });
  });

  it('fails when baseFeePerGas is missing, empty, or the raw shape is malformed', async () => {
    const malformed: unknown[] = [
      { oldestBlock: '0x10', gasUsedRatio: [0.5] },
      { oldestBlock: '0x10', baseFeePerGas: [], gasUsedRatio: [0.5] },
      { oldestBlock: '0x10', baseFeePerGas: '0x64' },
      { oldestBlock: '0x10', baseFeePerGas: ['not-hex'] },
      { baseFeePerGas: ['0x64'] },
      'not an object',
    ];
    for (const raw of malformed) {
      const recorded: RecordedCall[] = [];
      const handle = await connect(
        {
          feeHistory: async (chainId, blockCount, rewardPercentiles) => {
            recorded.push({ method: 'feeHistory', args: [chainId, blockCount, rewardPercentiles] });
            return raw;
          },
        },
        recorded,
      );
      const result = await handle.client.callTool({
        name: 'get_gas_oracle',
        arguments: { chainId: 1 },
      });
      expect(result.isError, JSON.stringify(raw)).toBe(true);
      expect(textOf(result)).toContain('eth_feeHistory returned no baseFeePerGas');
      await restoreClose?.();
      restoreClose = null;
    }
  });

  it('rejects non-strictly-ascending percentiles before calling the RPC', async () => {
    for (const rewardPercentiles of [
      [50, 50],
      [10, 50, 40],
    ]) {
      const recorded: RecordedCall[] = [];
      const handle = await connect({}, recorded);
      const result = await handle.client.callTool({
        name: 'get_gas_oracle',
        arguments: { chainId: 1, rewardPercentiles },
      });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toBe(
        'rewardPercentiles must be strictly ascending numbers within 0..100',
      );
      expect(recorded).toEqual([]);
      await restoreClose?.();
      restoreClose = null;
    }
  });

  it('rejects an empty percentile list', async () => {
    const recorded: RecordedCall[] = [];
    const handle = await connect({}, recorded);
    const result = await handle.client.callTool({
      name: 'get_gas_oracle',
      arguments: { chainId: 1, rewardPercentiles: [] },
    });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('rewardPercentiles must contain');
    expect(recorded).toEqual([]);
  });
});

describe('resolve_ens_name', () => {
  const RESOLVED = '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045';

  it('resolves a name on mainnet by default', async () => {
    const recorded: RecordedCall[] = [];
    const handle = await connect(
      {
        getEnsAddress: async (chainId, name) => {
          recorded.push({ method: 'getEnsAddress', args: [chainId, name] });
          return RESOLVED;
        },
      },
      recorded,
    );
    const result = await handle.client.callTool({
      name: 'resolve_ens_name',
      arguments: { name: 'vitalik.eth' },
    });
    expect(result.isError).toBeFalsy();
    expect(recorded).toEqual([{ method: 'getEnsAddress', args: [1, 'vitalik.eth'] }]);
    const body = payloadOf(result);
    expect(body).toEqual({
      chain: { chainId: 1, name: 'Ethereum', symbol: 'ETH', rpcSource: 'viem-default' },
      name: 'vitalik.eth',
      address: RESOLVED,
      resolved: true,
      coverage: 'live',
      source: 'rpc:ENS universal resolver (viem getEnsAddress)',
    });
  });

  it('reports unresolved names with a null address and a note', async () => {
    const recorded: RecordedCall[] = [];
    const handle = await connect({}, recorded);
    const result = await handle.client.callTool({
      name: 'resolve_ens_name',
      arguments: { name: 'nobody.eth', chainId: 1 },
    });
    expect(result.isError).toBeFalsy();
    expect(payloadOf(result)).toMatchObject({
      name: 'nobody.eth',
      address: null,
      resolved: false,
      note: 'No address record: the name may be unregistered or have no address set.',
    });
  });

  it('rejects chains other than mainnet without calling RPC', async () => {
    const recorded: RecordedCall[] = [];
    const handle = await connect({}, recorded);
    const result = await handle.client.callTool({
      name: 'resolve_ens_name',
      arguments: { name: 'vitalik.eth', chainId: 137 },
    });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toBe(
      'ENS resolution is only supported on Ethereum mainnet (chainId 1) in this explorer.',
    );
    expect(recorded).toEqual([]);
  });

  it('redacts URLs when the ENS lookup fails', async () => {
    const handle = await connect({
      getEnsAddress: async () => {
        throw new Error('boom at https://secret.example/rpc?key=abc');
      },
    });
    const result = await handle.client.callTool({
      name: 'resolve_ens_name',
      arguments: { name: 'vitalik.eth' },
    });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('ENS lookup failed: boom at https://secret.example/…');
    expect(textOf(result)).not.toContain('key=abc');
  });

  it('trims the name and rejects whitespace-only names', async () => {
    const recorded: RecordedCall[] = [];
    const handle = await connect({}, recorded);
    const trimmed = await handle.client.callTool({
      name: 'resolve_ens_name',
      arguments: { name: '  vitalik.eth  ' },
    });
    expect(trimmed.isError).toBeFalsy();
    expect(recorded).toEqual([{ method: 'getEnsAddress', args: [1, 'vitalik.eth'] }]);
    expect(payloadOf(trimmed).name).toBe('vitalik.eth');

    const empty = await handle.client.callTool({
      name: 'resolve_ens_name',
      arguments: { name: '   ' },
    });
    expect(empty.isError).toBe(true);
    expect(textOf(empty)).toContain('must not be empty');
  });
});
