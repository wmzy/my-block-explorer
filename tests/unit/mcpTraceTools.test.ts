import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { encodeAbiParameters, encodeEventTopics, encodeFunctionData, parseAbi } from 'viem';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createExplorerMcpServer } from '@/mcp/server';
import { ExplorerApi } from '@/mcp/rest';
import type { ChainMeta, RpcReader } from '@/mcp/rpc';
import {
  flattenDecodedFrames,
  flattenInternalTransfers,
  readReceiptLogs,
  trimTraceFrames,
} from '@/mcp/traceHelpers';
import { decodeTrace } from '@/util/traceDecode';
import { normalizeCallTrace } from '@/util/traceFormat';

const CHAIN: ChainMeta = {
  chainId: 1,
  name: 'Ethereum',
  symbol: 'ETH',
  rpcUrl: 'http://rpc.test',
  rpcSource: 'viem-default',
};

function stubRpc(overrides: Partial<RpcReader> = {}): RpcReader {
  return {
    chainMeta: async () => CHAIN,
    getBlock: async () => ({ number: 19000000n }),
    getTransactionWithReceipt: async () => ({ transaction: { hash: '0xabc' }, receipt: null }),
    getAddressState: async () => ({ chain: CHAIN, balance: 0n, nonce: 0, code: '0x' }),
    getStorageAt: async () => '0x00',
    callReadonly: async () => 0n,
    getBlockNumber: async () => 19_000_000,
    debugTrace: async () => ({}),
    traceReplay: async () => ({}),
    feeHistory: async () => ({}),
    ethGetLogs: async () => [],
    getEnsAddress: async () => null,
    ...overrides,
  };
}

type FetchCall = { url: string };

function stubFetch(handler: (url: string) => { status: number; body: unknown } | null) {
  const calls: FetchCall[] = [];
  const impl = async (url: string, _init: unknown): Promise<Response> => {
    calls.push({ url });
    const answer = handler(url);
    if (answer === null) throw new TypeError('fetch failed');
    return new Response(
      typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body),
      { status: answer.status, headers: { 'content-type': 'application/json' } },
    );
  };
  vi.stubGlobal('fetch', impl);
  return calls;
}

const SOURCE_URL = /\/api\/chains\/1\/contracts\/(0x[0-9a-fA-F]+)\/source$/;

function stubSources(
  byAddress: Record<string, { status: number; body: unknown } | null>,
): FetchCall[] {
  return stubFetch(url => {
    const match = SOURCE_URL.exec(url);
    if (match === null) {
      return { status: 404, body: { error: 'not_found', message: 'no such route' } };
    }
    const key = match[1].toLowerCase();
    return (
      byAddress[key] ?? {
        status: 404,
        body: {
          error: 'not_a_contract',
          code: 'not_a_contract',
          message: `Address ${match[1]} is not a contract on chain 1`,
        },
      }
    );
  });
}

async function connect(rpc: RpcReader) {
  const api = new ExplorerApi('http://127.0.0.1:8201/');
  const server = createExplorerMcpServer({ api, rpc });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test-client', version: '0.0.0' });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  const close = async () => {
    await client.close();
    await server.close();
  };
  return { client, server, close };
}

let restoreClose: (() => Promise<void>) | null = null;

beforeEach(() => {
  restoreClose = null;
});

afterEach(async () => {
  await restoreClose?.();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

type ToolResult = {
  isError?: boolean;
  content?: unknown;
  structuredContent?: Record<string, unknown>;
};

function textOf(result: unknown): string {
  const content = (result as { content?: unknown }).content;
  if (!Array.isArray(content)) return '';
  const first = content[0] as { text?: unknown } | undefined;
  return typeof first?.text === 'string' ? first.text : '';
}

function payloadOf(result: unknown): Record<string, unknown> {
  const record = result as ToolResult;
  expect(record.isError).toBeFalsy();
  const payload = record.structuredContent;
  expect(payload).toBeDefined();
  return payload ?? {};
}

function errorTextOf(result: unknown): string {
  const record = result as ToolResult;
  expect(record.isError).toBe(true);
  return textOf(result);
}

type Handle = Awaited<ReturnType<typeof connect>>;

async function callTool(handle: Handle, name: string, args: Record<string, unknown>) {
  return handle.client.callTool({ name, arguments: args });
}

// --- fixtures ---------------------------------------------------------------

const hexAddress = (pair: string): `0x${string}` => `0x${pair.repeat(20)}`;
const ALICE = hexAddress('33');
const ROUTER = hexAddress('22');
const TOKEN = hexAddress('11');
const BOB = hexAddress('44');
const NO_CONTRACT = hexAddress('55');
const NO_ABI = hexAddress('66');
const DOWN_ONE = hexAddress('77');
const DOWN_TWO = hexAddress('88');
const TX_HASH = `0x${'ab'.repeat(32)}`;

const TOKEN_ABI = parseAbi([
  'function transfer(address to, uint256 amount) returns (bool)',
  'event Transfer(address indexed from, address indexed to, uint256 value)',
]);
const TOKEN_ABI_JSON = JSON.stringify(TOKEN_ABI);

const transferCalldata = encodeFunctionData({
  abi: TOKEN_ABI,
  functionName: 'transfer',
  args: [BOB, 1000n],
});
const transferReturn = `0x${'0'.repeat(63)}1`;

const contractSourceBody = (address: string, abi: string | null, name = 'Token') => ({
  chainId: 1,
  chainName: 'Ethereum',
  address,
  contractSource: { name, abi, verificationStatus: 'verified' },
});

const revertedGrandchild = {
  type: 'DELEGATECALL',
  from: ROUTER,
  to: TOKEN,
  value: '0x0',
  gas: '0x1000',
  gasUsed: '0x100',
  input: '0x18160ddd',
  output: '0x',
};

const failedChildRaw = {
  type: 'STATICCALL',
  from: TOKEN,
  to: ROUTER,
  value: '0x0',
  gas: '0x5208',
  gasUsed: '0x1000',
  input: '0x12345678',
  output: '0x',
  error: 'execution reverted',
  revertReason: 'oracle unavailable',
  calls: [revertedGrandchild],
};

const transferTraceRaw = (children: unknown[]): Record<string, unknown> => ({
  type: 'CALL',
  from: ALICE,
  to: TOKEN,
  value: '0x0',
  gas: '0x186a0',
  gasUsed: '0x5208',
  input: transferCalldata,
  output: transferReturn,
  calls: children,
});

function mustNormalize(raw: unknown) {
  const node = normalizeCallTrace(raw);
  if (node === null) throw new Error('fixture did not normalize');
  return node;
}

// --- pure helpers -----------------------------------------------------------

describe('trace helpers', () => {
  it('flattens decoded frames in preorder with parent links, byte lengths and raw-data gating', () => {
    const decoded = decodeTrace(mustNormalize(transferTraceRaw([failedChildRaw])), () => []);
    const flat = flattenDecodedFrames(decoded, false);
    expect(flat.map(frame => [frame.index, frame.parentIndex, frame.depth, frame.type])).toEqual([
      [0, null, 0, 'CALL'],
      [1, 0, 1, 'STATICCALL'],
      [2, 1, 2, 'DELEGATECALL'],
    ]);
    expect(flat[0].inputBytes).toBe((transferCalldata.length - 2) / 2);
    expect(flat[0].outputBytes).toBe(32);
    expect(flat[0].input).toBeNull();
    expect(flat[0].output).toBeNull();
    expect(flat[0].value).toBe(0n);
    expect(flat[0].gasUsed).toBe(0x5208n);
    expect(flat[1].error).toBe('execution reverted');
    expect(flat[1].revertReason).toBe('oracle unavailable');
    expect(flat[1].revert).toBeNull();
    expect(flat[1].decodedCalls).toEqual([]);
    expect(flat[2].outputBytes).toBe(0);

    const withRaw = flattenDecodedFrames(decoded, true);
    expect(withRaw[0].input).toBe(transferCalldata);
    expect(withRaw[0].output).toBe(transferReturn);
    expect(withRaw[2].output).toBe('0x');

    const trimmed = trimTraceFrames(flat, 2);
    expect(trimmed.frames).toHaveLength(2);
    expect(trimmed.totalFrames).toBe(3);
    expect(trimmed.truncated).toBe(true);
    expect(trimTraceFrames(flat, 3).truncated).toBe(false);
  });

  it('lists internal transfers excluding the root and keeps original indices when filtering zero value', () => {
    const root = mustNormalize({
      type: 'CALL',
      from: ALICE,
      to: ROUTER,
      value: '0xde0b6b3a7640000',
      gas: '0x30d40',
      gasUsed: '0x20000',
      input: '0xdeadbeef',
      output: '0x',
      calls: [
        { type: 'CALL', from: ROUTER, to: TOKEN, value: '0x0', input: '0xa9059cbb', output: '0x' },
        {
          type: 'CALL',
          from: ROUTER,
          to: BOB,
          value: '0xde0b6b3a7640000',
          input: '0x',
          output: '0x',
          calls: [
            {
              type: 'CALL',
              from: ROUTER,
              to: TOKEN,
              value: '0x1',
              input: '0x12345678',
              output: '0x',
              error: 'execution reverted',
              revertReason: 'inner failed',
              calls: [
                {
                  type: 'STATICCALL',
                  from: TOKEN,
                  to: BOB,
                  value: '0x0',
                  input: '0x18160ddd',
                  output: '0x',
                },
              ],
            },
          ],
        },
        { type: 'DELEGATECALL', from: ROUTER, to: TOKEN, value: '0x0', input: '0x70a08231', output: '0x' },
      ],
    });
    const withValue = flattenInternalTransfers(root, false);
    expect(
      withValue.frames.map(frame => [frame.index, frame.depth, frame.type, frame.value]),
    ).toEqual([
      [1, 1, 'CALL', 1000000000000000000n],
      [2, 2, 'CALL', 1n],
    ]);
    expect(withValue.totalChildFrames).toBe(5);
    expect(withValue.valueChildFrames).toBe(2);
    expect(withValue.omittedZeroValue).toBe(3);
    expect(withValue.frames[1].error).toBe('execution reverted');
    expect(withValue.frames[1].revertReason).toBe('inner failed');

    const all = flattenInternalTransfers(root, true);
    expect(all.frames.map(frame => [frame.index, frame.depth])).toEqual([
      [0, 1],
      [1, 1],
      [2, 2],
      [3, 3],
      [4, 1],
    ]);
    expect(all.omittedZeroValue).toBe(0);
    expect(all.frames.some(frame => frame.value === 1n)).toBe(true);
  });

  it('reads receipt logs tolerating bigint/number/hex logIndex and skipping malformed entries', () => {
    const topics = encodeEventTopics({
      abi: TOKEN_ABI,
      eventName: 'Transfer',
      args: { from: ALICE, to: BOB },
    });
    const logs = readReceiptLogs({
      logs: [
        { address: TOKEN, topics, data: '0x1234', logIndex: 7n, removed: false },
        { address: TOKEN, topics: [1, topics[0]], data: '0x', logIndex: '0x10', removed: true },
        { address: NO_ABI, topics: [], data: '0x', logIndex: null },
        { address: TOKEN, topics, data: '0x', logIndex: 3 },
        { address: 123, topics, data: '0x' },
        { address: TOKEN, topics, data: 'not-hex' },
        'garbage',
      ],
    });
    expect(logs).toEqual([
      { address: TOKEN, topics, data: '0x1234', logIndex: 7, removed: false },
      { address: TOKEN, topics: [topics[0]], data: '0x', logIndex: 16, removed: true },
      { address: NO_ABI, topics: [], data: '0x', logIndex: null, removed: false },
      { address: TOKEN, topics, data: '0x', logIndex: 3, removed: false },
    ]);
    expect(readReceiptLogs({})).toBeNull();
    expect(readReceiptLogs({ logs: 'nope' })).toBeNull();
    expect(readReceiptLogs(null)).toBeNull();
    expect(readReceiptLogs([])).toBeNull();
  });
});

// --- trace_transaction --------------------------------------------------------

describe('trace_transaction', () => {
  it('decodes args/outputs through the verified ABI from the explorer backend', async () => {
    stubSources({ [TOKEN]: { status: 200, body: contractSourceBody(TOKEN, TOKEN_ABI_JSON) } });
    const handle = await connect(stubRpc({ debugTrace: async () => transferTraceRaw([failedChildRaw]) }));
    restoreClose = handle.close;
    const payload = payloadOf(
      await callTool(handle, 'trace_transaction', { chainId: 1, hash: TX_HASH }),
    );

    expect(payload.coverage).toBe('live');
    expect(payload.source).toBe('rpc:debug_traceTransaction(callTracer)');
    expect(payload.decoded).toBe(true);
    expect(payload.stats).toEqual({ frames: 3, maxDepth: 2, failedCalls: 1 });
    expect(payload.totalFrames).toBe(3);
    expect(payload.truncated).toBe(false);
    expect(payload.maxFrames).toBe(500);
    expect(payload.abiResolution).toMatchObject({ addressesWithAbi: 1, errors: [] });
    expect(payload.note).toContain('frames stay selector-only');

    const frames = payload.frames as Array<Record<string, unknown>>;
    expect(frames.map(frame => [frame.index, frame.parentIndex, frame.depth])).toEqual([
      [0, null, 0],
      [1, 0, 1],
      [2, 1, 2],
    ]);
    expect(frames[0].selector).toBe('0xa9059cbb');
    expect(frames[0].from).toBe(ALICE);
    expect(frames[0].to).toBe(TOKEN);
    expect(frames[0].inputBytes).toBe((transferCalldata.length - 2) / 2);
    expect(frames[0].outputBytes).toBe(32);
    expect(frames[0].input).toBeNull();
    const decodedCalls = frames[0].decodedCalls as Array<Record<string, unknown>>;
    expect(decodedCalls).toHaveLength(1);
    expect(decodedCalls[0].abiKind).toBe('verified');
    expect(decodedCalls[0].functionName).toBe('transfer');
    const args = decodedCalls[0].args as Array<Record<string, unknown>>;
    expect(args.map(arg => [arg.path, arg.type, arg.value])).toEqual([
      ['to', 'address', BOB],
      ['amount', 'uint256', '1000'],
    ]);
    const outputs = decodedCalls[0].outputs as Array<Record<string, unknown>>;
    expect(outputs.map(output => [output.path, output.type, output.value])).toEqual([
      ['return', 'bool', 'true'],
    ]);
    expect(frames[1].selector).toBe('0x12345678');
    expect(frames[1].error).toBe('execution reverted');
    expect(frames[1].revertReason).toBe('oracle unavailable');
    expect(frames[1].revert).toBeNull();
    expect(frames[1].decodedCalls).toEqual([]);
    expect(frames[2].selector).toBe('0x18160ddd');
  });

  it('decode false skips the explorer backend and leaves frames selector-only', async () => {
    const calls = stubSources({
      [TOKEN]: { status: 200, body: contractSourceBody(TOKEN, TOKEN_ABI_JSON) },
    });
    const handle = await connect(stubRpc({ debugTrace: async () => transferTraceRaw([]) }));
    restoreClose = handle.close;
    const payload = payloadOf(
      await callTool(handle, 'trace_transaction', { chainId: 1, hash: TX_HASH, decode: false }),
    );
    expect(payload.decoded).toBe(false);
    expect(payload.abiResolution).toBeNull();
    expect(calls).toEqual([]);
    const frames = payload.frames as Array<Record<string, unknown>>;
    expect(frames).toHaveLength(1);
    expect(frames[0].selector).toBe('0xa9059cbb');
    expect(frames[0].decodedCalls).toEqual([]);
  });

  it('includeRawData true adds input/output hex while the default only carries byte lengths', async () => {
    const handle = await connect(stubRpc({ debugTrace: async () => transferTraceRaw([failedChildRaw]) }));
    restoreClose = handle.close;
    const plain = payloadOf(
      await callTool(handle, 'trace_transaction', {
        chainId: 1,
        hash: TX_HASH,
        decode: false,
      }),
    );
    const plainFrames = plain.frames as Array<Record<string, unknown>>;
    expect(plainFrames[0].input).toBeNull();
    expect(plainFrames[0].output).toBeNull();
    expect(plainFrames[0].inputBytes).toBe((transferCalldata.length - 2) / 2);

    const raw = payloadOf(
      await callTool(handle, 'trace_transaction', {
        chainId: 1,
        hash: TX_HASH,
        decode: false,
        includeRawData: true,
      }),
    );
    const rawFrames = raw.frames as Array<Record<string, unknown>>;
    expect(rawFrames[0].input).toBe(transferCalldata);
    expect(rawFrames[0].output).toBe(transferReturn);
    expect(rawFrames[2].output).toBe('0x');
    expect(rawFrames[2].outputBytes).toBe(0);
  });

  it('truncates at maxFrames and defaults to 500', async () => {
    const children = Array.from({ length: 520 }, () => ({
      type: 'CALL',
      from: TOKEN,
      to: ROUTER,
      value: '0x0',
      gas: '0x5208',
      gasUsed: '0x100',
      input: '0x12345678',
      output: '0x',
    }));
    const handle = await connect(stubRpc({ debugTrace: async () => transferTraceRaw(children) }));
    restoreClose = handle.close;
    const byDefault = payloadOf(
      await callTool(handle, 'trace_transaction', {
        chainId: 1,
        hash: TX_HASH,
        decode: false,
      }),
    );
    expect(byDefault.totalFrames).toBe(521);
    expect(byDefault.maxFrames).toBe(500);
    expect(byDefault.truncated).toBe(true);
    expect(byDefault.frames as unknown[]).toHaveLength(500);

    const cut = payloadOf(
      await callTool(handle, 'trace_transaction', {
        chainId: 1,
        hash: TX_HASH,
        decode: false,
        maxFrames: 10,
      }),
    );
    expect(cut.totalFrames).toBe(521);
    expect(cut.maxFrames).toBe(10);
    expect(cut.truncated).toBe(true);
    expect(cut.frames as unknown[]).toHaveLength(10);
  });

  it('reports an unsupported callTracer as an error', async () => {
    const handle = await connect(
      stubRpc({
        debugTrace: async () => {
          throw Object.assign(new Error('Method not found'), { code: -32601 });
        },
      }),
    );
    restoreClose = handle.close;
    const text = errorTextOf(
      await callTool(handle, 'trace_transaction', { chainId: 1, hash: TX_HASH }),
    );
    expect(text).toBe(
      'Call tracing is not supported by this RPC — debug_traceTransaction with the callTracer is unavailable.',
    );
  });

  it('rejects a non-callTree result', async () => {
    const handle = await connect(stubRpc({ debugTrace: async () => ({ result: 'nope' }) }));
    restoreClose = handle.close;
    const text = errorTextOf(
      await callTool(handle, 'trace_transaction', { chainId: 1, hash: TX_HASH }),
    );
    expect(text).toBe('Unexpected callTracer result: the node returned no call tree.');
  });
});

// --- get_transaction_logs -----------------------------------------------------

describe('get_transaction_logs', () => {
  const transferTopics = encodeEventTopics({
    abi: TOKEN_ABI,
    eventName: 'Transfer',
    args: { from: ALICE, to: BOB },
  });
  const transferLogData = encodeAbiParameters([{ type: 'uint256' }], [1000n]);

  const receiptLog = (overrides: Record<string, unknown> = {}) => ({
    address: TOKEN,
    topics: transferTopics,
    data: transferLogData,
    logIndex: 0,
    removed: false,
    ...overrides,
  });

  it('returns coverage unavailable with receiptPending when the receipt is missing', async () => {
    const handle = await connect(
      stubRpc({ getTransactionWithReceipt: async () => ({ transaction: { hash: TX_HASH }, receipt: null }) }),
    );
    restoreClose = handle.close;
    const payload = payloadOf(
      await callTool(handle, 'get_transaction_logs', { chainId: 1, hash: TX_HASH }),
    );
    expect(payload).toMatchObject({
      coverage: 'unavailable',
      source: 'rpc:eth_getTransactionReceipt',
      receiptPending: true,
      totalLogs: null,
      logs: [],
    });
    expect(payload.note).toContain('No receipt yet');
  });

  it('fails when the transaction is unknown', async () => {
    const handle = await connect(
      stubRpc({ getTransactionWithReceipt: async () => ({ transaction: null, receipt: null }) }),
    );
    restoreClose = handle.close;
    const text = errorTextOf(
      await callTool(handle, 'get_transaction_logs', { chainId: 1, hash: TX_HASH }),
    );
    expect(text).toContain(`Transaction ${TX_HASH} not found on Ethereum (1).`);
  });

  it('decodes events with the emitter ABI, keeping raw fields and the removed flag', async () => {
    stubSources({ [TOKEN]: { status: 200, body: contractSourceBody(TOKEN, TOKEN_ABI_JSON) } });
    const handle = await connect(
      stubRpc({
        getTransactionWithReceipt: async () => ({
          transaction: { hash: TX_HASH },
          receipt: {
            logs: [receiptLog({ logIndex: '0x5' }), receiptLog({ logIndex: 2, removed: true })],
          },
        }),
      }),
    );
    restoreClose = handle.close;
    const payload = payloadOf(
      await callTool(handle, 'get_transaction_logs', { chainId: 1, hash: TX_HASH }),
    );
    expect(payload).toMatchObject({
      coverage: 'live',
      source: 'rpc:eth_getTransactionReceipt',
      totalLogs: 2,
      returned: 2,
      truncated: false,
      decoded: true,
      decodingErrors: [],
      undecodedLogs: 0,
    });
    const logs = payload.logs as Array<Record<string, unknown>>;
    expect(logs[0]).toEqual({
      logIndex: 5,
      address: TOKEN,
      topics: transferTopics,
      data: transferLogData,
      removed: false,
      decoded: { eventName: 'Transfer', args: { from: ALICE, to: BOB, value: '1000' } },
    });
    expect(logs[1].logIndex).toBe(2);
    expect(logs[1].removed).toBe(true);
    expect(logs[1].decoded).toEqual({
      eventName: 'Transfer',
      args: { from: ALICE, to: BOB, value: '1000' },
    });
  });

  it('leaves logs undecoded when the backend has no contract or no ABI', async () => {
    stubSources({ [NO_ABI]: { status: 200, body: contractSourceBody(NO_ABI, null, 'NoAbi') } });
    const handle = await connect(
      stubRpc({
        getTransactionWithReceipt: async () => ({
          transaction: { hash: TX_HASH },
          receipt: {
            logs: [receiptLog({ address: NO_CONTRACT, logIndex: 0 }), receiptLog({ address: NO_ABI, logIndex: 1 })],
          },
        }),
      }),
    );
    restoreClose = handle.close;
    const payload = payloadOf(
      await callTool(handle, 'get_transaction_logs', { chainId: 1, hash: TX_HASH }),
    );
    expect(payload.decodingErrors).toEqual([]);
    expect(payload.undecodedLogs).toBe(2);
    expect(payload.decoded).toBe(true);
    const logs = payload.logs as Array<Record<string, unknown>>;
    expect(logs[0].decoded).toBeNull();
    expect(logs[1].decoded).toBeNull();
    expect(logs[1].data).toBe(transferLogData);
  });

  it('decode false skips ABI lookups', async () => {
    const calls = stubSources({
      [TOKEN]: { status: 200, body: contractSourceBody(TOKEN, TOKEN_ABI_JSON) },
    });
    const handle = await connect(
      stubRpc({
        getTransactionWithReceipt: async () => ({
          transaction: { hash: TX_HASH },
          receipt: { logs: [receiptLog()] },
        }),
      }),
    );
    restoreClose = handle.close;
    const payload = payloadOf(
      await callTool(handle, 'get_transaction_logs', {
        chainId: 1,
        hash: TX_HASH,
        decode: false,
      }),
    );
    expect(calls).toEqual([]);
    expect(payload.decoded).toBe(false);
    expect(payload.undecodedLogs).toBe(1);
    const logs = payload.logs as Array<Record<string, unknown>>;
    expect(logs[0].decoded).toBeNull();
    expect(logs[0].topics).toEqual(transferTopics);
  });

  it('keeps raw logs and reports decodingErrors when the backend is down', async () => {
    const calls = stubFetch(() => null);
    const handle = await connect(
      stubRpc({
        getTransactionWithReceipt: async () => ({
          transaction: { hash: TX_HASH },
          receipt: {
            logs: [receiptLog({ address: DOWN_ONE, logIndex: 0 }), receiptLog({ address: DOWN_TWO, logIndex: 1 })],
          },
        }),
      }),
    );
    restoreClose = handle.close;
    const payload = payloadOf(
      await callTool(handle, 'get_transaction_logs', { chainId: 1, hash: TX_HASH }),
    );
    expect(calls).toHaveLength(1);
    const decodingErrors = payload.decodingErrors as string[];
    expect(decodingErrors).toHaveLength(1);
    expect(decodingErrors[0].length).toBeGreaterThan(0);
    expect(payload.undecodedLogs).toBe(2);
    expect(payload.returned).toBe(2);
    const logs = payload.logs as Array<Record<string, unknown>>;
    expect(logs.map(log => log.decoded)).toEqual([null, null]);
    expect(logs[0].address).toBe(DOWN_ONE);
    expect(logs[0].topics).toEqual(transferTopics);
    expect(logs[0].data).toBe(transferLogData);
  });

  it('applies limit and reports truncation', async () => {
    const handle = await connect(
      stubRpc({
        getTransactionWithReceipt: async () => ({
          transaction: { hash: TX_HASH },
          receipt: {
            logs: [
              receiptLog({ logIndex: 0 }),
              receiptLog({ logIndex: 1 }),
              receiptLog({ logIndex: 2 }),
            ],
          },
        }),
      }),
    );
    restoreClose = handle.close;
    const payload = payloadOf(
      await callTool(handle, 'get_transaction_logs', {
        chainId: 1,
        hash: TX_HASH,
        decode: false,
        limit: 2,
      }),
    );
    expect(payload.totalLogs).toBe(3);
    expect(payload.returned).toBe(2);
    expect(payload.truncated).toBe(true);
    const logs = payload.logs as Array<Record<string, unknown>>;
    expect(logs.map(log => log.logIndex)).toEqual([0, 1]);
  });

  it('rejects a receipt without a logs array', async () => {
    const handle = await connect(
      stubRpc({
        getTransactionWithReceipt: async () => ({
          transaction: { hash: TX_HASH },
          receipt: { status: 'success' },
        }),
      }),
    );
    restoreClose = handle.close;
    const text = errorTextOf(
      await callTool(handle, 'get_transaction_logs', { chainId: 1, hash: TX_HASH }),
    );
    expect(text).toBe('Unexpected receipt: the node returned no logs array.');
  });
});

// --- get_state_changes --------------------------------------------------------

describe('get_state_changes', () => {
  const ZERO_WORD = `0x${'0'.repeat(64)}`;
  const SLOT = `0x${'0'.repeat(63)}5`;
  const NEW_WORD = `0x${'0'.repeat(62)}2a`;
  const prestateRaw = {
    pre: {
      [ALICE]: { balance: '0xde0b6b3a7640000', nonce: '0x1' },
      [TOKEN]: { storage: { [SLOT]: ZERO_WORD } },
    },
    post: {
      [ALICE]: { balance: '0xde0b6b3a763ffff', nonce: '0x2' },
      [TOKEN]: { storage: { [SLOT]: NEW_WORD } },
    },
  };
  const replayRaw = {
    stateDiff: {
      [ALICE]: { balance: { '*': { from: '0xde0b6b3a7640000', to: '0xde0b6b3a763ffff' } } },
    },
  };

  it('uses the prestate tracer diff and reports balance, nonce and storage changes', async () => {
    const debugCalls: Array<Record<string, unknown> | undefined> = [];
    const handle = await connect(
      stubRpc({
        debugTrace: async (_chainId, _hash, config) => {
          debugCalls.push(config);
          return prestateRaw;
        },
        traceReplay: async () => {
          throw new Error('replay must not be called');
        },
      }),
    );
    restoreClose = handle.close;
    const payload = payloadOf(
      await callTool(handle, 'get_state_changes', { chainId: 1, hash: TX_HASH }),
    );
    expect(debugCalls).toEqual([{ tracer: 'prestateTracer', tracerConfig: { diffMode: true } }]);
    expect(payload).toMatchObject({
      coverage: 'live',
      source: 'rpc:debug_traceTransaction(prestateTracer diffMode)',
      summary: { accounts: 2, storageChanges: 1 },
    });
    const stateDiff = payload.stateDiff as Record<string, unknown>;
    expect(stateDiff.source).toBe('prestate');
    const accounts = stateDiff.accounts as Array<Record<string, unknown>>;
    expect(accounts[0]).toEqual({
      address: ALICE,
      created: false,
      deleted: false,
      balance: { from: '1000000000000000000', to: '999999999999999999' },
      nonce: { from: 1, to: 2 },
      code: null,
      storage: [],
    });
    expect(accounts[1]).toEqual({
      address: TOKEN,
      created: false,
      deleted: false,
      balance: null,
      nonce: null,
      code: null,
      storage: [{ slot: SLOT, slotNumber: '5', from: ZERO_WORD, to: NEW_WORD }],
    });
  });

  it('falls back to trace_replayTransaction when the prestate tracer throws', async () => {
    const replayCalls: Array<readonly string[]> = [];
    const handle = await connect(
      stubRpc({
        debugTrace: async () => {
          throw new Error('prestate failed');
        },
        traceReplay: async (_chainId, _hash, traceTypes) => {
          replayCalls.push(traceTypes);
          return replayRaw;
        },
      }),
    );
    restoreClose = handle.close;
    const payload = payloadOf(
      await callTool(handle, 'get_state_changes', { chainId: 1, hash: TX_HASH }),
    );
    expect(replayCalls).toEqual([['stateDiff']]);
    expect(payload).toMatchObject({
      coverage: 'live',
      source: 'rpc:trace_replayTransaction(stateDiff)',
      summary: { accounts: 1, storageChanges: 0 },
    });
    const stateDiff = payload.stateDiff as Record<string, unknown>;
    expect(stateDiff.source).toBe('replay');
    const accounts = stateDiff.accounts as Array<Record<string, unknown>>;
    expect(accounts[0].balance).toEqual({
      from: '1000000000000000000',
      to: '999999999999999999',
    });
  });

  it('falls back to replay when the prestate result carries no pre/post maps', async () => {
    const handle = await connect(
      stubRpc({
        debugTrace: async () => ({ structLogs: [] }),
        traceReplay: async () => replayRaw,
      }),
    );
    restoreClose = handle.close;
    const payload = payloadOf(
      await callTool(handle, 'get_state_changes', { chainId: 1, hash: TX_HASH }),
    );
    expect(payload.source).toBe('rpc:trace_replayTransaction(stateDiff)');
  });

  it('fails naming both methods when neither tracer is supported', async () => {
    const unsupported = () => {
      throw Object.assign(new Error('Method not found'), { code: -32601 });
    };
    const handle = await connect(
      stubRpc({ debugTrace: async () => unsupported(), traceReplay: async () => unsupported() }),
    );
    restoreClose = handle.close;
    const text = errorTextOf(
      await callTool(handle, 'get_state_changes', { chainId: 1, hash: TX_HASH }),
    );
    expect(text).toBe(
      'State changes unavailable: this RPC supports neither debug_traceTransaction (prestateTracer, diffMode) nor trace_replayTransaction (stateDiff).',
    );
  });

  it('treats tracer-name errors as unsupported on both paths', async () => {
    const handle = await connect(
      stubRpc({
        debugTrace: async () => {
          throw new Error('unknown tracer prestateTracer');
        },
        traceReplay: async () => {
          throw new Error('tracer not found: stateDiff');
        },
      }),
    );
    restoreClose = handle.close;
    const text = errorTextOf(
      await callTool(handle, 'get_state_changes', { chainId: 1, hash: TX_HASH }),
    );
    expect(text).toContain('supports neither debug_traceTransaction');
  });

  it('rethrows the replay error when the failure is not an unsupported-tracer error', async () => {
    const handle = await connect(
      stubRpc({
        debugTrace: async () => {
          throw new Error('node exploded');
        },
        traceReplay: async () => {
          throw new Error('replay exploded');
        },
      }),
    );
    restoreClose = handle.close;
    const text = errorTextOf(
      await callTool(handle, 'get_state_changes', { chainId: 1, hash: TX_HASH }),
    );
    expect(text).toBe('replay exploded');
  });
});

// --- find_failures ------------------------------------------------------------

describe('find_failures', () => {
  const STRUCT_OPTIONS = { disableStack: true, disableMemory: true, disableStorage: true };
  const childFailedStruct = {
    failed: false,
    gas: '0x5208',
    returnValue: '0x',
    structLogs: [
      { pc: 0, op: 'PUSH1', gas: 100000, gasCost: 3, depth: 1 },
      { pc: 2, op: 'PUSH1', gas: 99997, gasCost: 3, depth: 1 },
      { pc: 4, op: 'STATICCALL', gas: 99994, gasCost: 25584, depth: 1 },
      { pc: 0, op: 'PUSH1', gas: 25484, gasCost: 3, depth: 2 },
      { pc: 240, op: 'REVERT', gas: 25481, gasCost: 0, depth: 2 },
      { pc: 5, op: 'STOP', gas: 74410, gasCost: 0, depth: 1 },
    ],
  };
  const failingCallTree = {
    type: 'CALL',
    from: ALICE,
    to: ROUTER,
    value: '0x0',
    gas: '0x186a0',
    gasUsed: '0x5208',
    input: '0xaabbccdd',
    output: '0x',
    calls: [
      {
        type: 'STATICCALL',
        from: ROUTER,
        to: TOKEN,
        value: '0x0',
        gas: '0x5208',
        gasUsed: '0x1000',
        input: `0x70a08231000000000000000000000000${'44'.repeat(20)}`,
        output: '0x',
        error: 'execution reverted',
        revertReason: 'oracle unavailable',
      },
    ],
  };
  const rootFailedStruct = {
    failed: true,
    gas: '0x5208',
    returnValue: '0x',
    structLogs: [
      { pc: 0, op: 'PUSH1', gas: 100000, gasCost: 3, depth: 1 },
      { pc: 240, op: 'REVERT', gas: 99997, gasCost: 0, depth: 1 },
    ],
  };
  const revertedRootTrace = {
    type: 'CALL',
    from: ALICE,
    to: TOKEN,
    value: '0x0',
    gas: '0x5208',
    gasUsed: '0x5000',
    input: '0xa9059cbb',
    output: '0x',
    error: 'execution reverted',
    revertReason: 'nope',
    calls: [],
  };

  it('locates a failed child frame with its REVERT pc through struct logs and callTracer', async () => {
    const handle = await connect(
      stubRpc({
        debugTrace: async (_chainId, _hash, config) =>
          config?.tracer === 'callTracer' ? failingCallTree : childFailedStruct,
      }),
    );
    restoreClose = handle.close;
    const payload = payloadOf(
      await callTool(handle, 'find_failures', { chainId: 1, hash: TX_HASH }),
    );
    expect(payload).toMatchObject({
      coverage: 'live',
      source: 'rpc:debug_traceTransaction(default struct logger + callTracer)',
      failed: false,
      totalSteps: 6,
      analyzedSteps: 6,
      partial: false,
      framesWithSteps: 2,
      callTracerAvailable: true,
    });
    expect(payload.note).toContain('last REVERT / INVALID step');
    const failedFrames = payload.failedFrames as Array<Record<string, unknown>>;
    expect(failedFrames).toHaveLength(1);
    expect(failedFrames[0]).toMatchObject({
      frameIndex: 1,
      error: 'execution reverted',
      revertReason: 'oracle unavailable',
      pc: 240,
      op: 'REVERT',
      stepIndex: 4,
      fromLastStep: false,
    });
    expect(String(failedFrames[0].frameLabel)).toContain('STATICCALL');
  });

  it('marks the root frame failed when the trace itself failed', async () => {
    const handle = await connect(
      stubRpc({
        debugTrace: async (_chainId, _hash, config) =>
          config?.tracer === 'callTracer' ? revertedRootTrace : rootFailedStruct,
      }),
    );
    restoreClose = handle.close;
    const payload = payloadOf(
      await callTool(handle, 'find_failures', { chainId: 1, hash: TX_HASH }),
    );
    expect(payload.failed).toBe(true);
    expect(payload.framesWithSteps).toBe(1);
    const failedFrames = payload.failedFrames as Array<Record<string, unknown>>;
    expect(failedFrames).toHaveLength(1);
    expect(failedFrames[0]).toMatchObject({
      frameIndex: 0,
      error: 'execution reverted',
      revertReason: 'nope',
      pc: 240,
      op: 'REVERT',
      stepIndex: 1,
      fromLastStep: false,
    });
  });

  it('retries without tracer options when the node rejects them with -32602', async () => {
    const configs: Array<Record<string, unknown> | undefined> = [];
    const handle = await connect(
      stubRpc({
        debugTrace: async (_chainId, _hash, config) => {
          configs.push(config);
          if (config?.tracer === 'callTracer') return failingCallTree;
          if (config !== undefined) {
            throw Object.assign(new Error('invalid params: unknown field disableStack'), {
              code: -32602,
            });
          }
          return childFailedStruct;
        },
      }),
    );
    restoreClose = handle.close;
    const payload = payloadOf(
      await callTool(handle, 'find_failures', { chainId: 1, hash: TX_HASH }),
    );
    expect(configs[0]).toEqual(STRUCT_OPTIONS);
    expect(configs.filter(config => config?.tracer === 'callTracer')).toHaveLength(1);
    expect(configs[configs.length - 1]).toBeUndefined();
    expect(payload.totalSteps).toBe(6);
    const failedFrames = payload.failedFrames as Array<Record<string, unknown>>;
    expect(failedFrames[0]).toMatchObject({ frameIndex: 1, pc: 240, op: 'REVERT' });
  });

  it('falls back to the callTracer alone when opcode tracing is unsupported', async () => {
    const handle = await connect(
      stubRpc({
        debugTrace: async (_chainId, _hash, config) => {
          if (config?.tracer === 'callTracer') return failingCallTree;
          throw Object.assign(new Error('Method not found'), { code: -32601 });
        },
      }),
    );
    restoreClose = handle.close;
    const payload = payloadOf(
      await callTool(handle, 'find_failures', { chainId: 1, hash: TX_HASH }),
    );
    expect(payload).toMatchObject({
      coverage: 'partial',
      failed: false,
      totalSteps: 0,
      analyzedSteps: 0,
      partial: false,
      framesWithSteps: 0,
      callTracerAvailable: true,
    });
    expect(payload.note).toContain('carry no pc');
    const failedFrames = payload.failedFrames as Array<Record<string, unknown>>;
    expect(failedFrames).toHaveLength(1);
    expect(failedFrames[0]).toMatchObject({
      frameIndex: 1,
      error: 'execution reverted',
      revertReason: 'oracle unavailable',
      pc: null,
      op: null,
      stepIndex: null,
      fromLastStep: false,
    });
  });

  it('fails when debug_traceTransaction is unsupported altogether', async () => {
    const handle = await connect(
      stubRpc({
        debugTrace: async () => {
          throw Object.assign(new Error('Method not found'), { code: -32601 });
        },
      }),
    );
    restoreClose = handle.close;
    const text = errorTextOf(
      await callTool(handle, 'find_failures', { chainId: 1, hash: TX_HASH }),
    );
    expect(text).toBe(
      'Opcode-level tracing is not supported by this RPC — debug_traceTransaction is unavailable.',
    );
  });

  it('infers frames from depth when the callTracer fails', async () => {
    const handle = await connect(
      stubRpc({
        debugTrace: async (_chainId, _hash, config) => {
          if (config?.tracer === 'callTracer') throw new Error('callTracer disabled');
          return childFailedStruct;
        },
      }),
    );
    restoreClose = handle.close;
    const payload = payloadOf(
      await callTool(handle, 'find_failures', { chainId: 1, hash: TX_HASH }),
    );
    expect(payload).toMatchObject({
      coverage: 'live',
      callTracerAvailable: false,
      totalSteps: 6,
      framesWithSteps: 2,
    });
    const failedFrames = payload.failedFrames as Array<Record<string, unknown>>;
    expect(failedFrames).toHaveLength(1);
    expect(failedFrames[0]).toMatchObject({
      frameIndex: 1,
      error: null,
      revertReason: null,
      pc: 240,
      op: 'REVERT',
      stepIndex: 4,
      fromLastStep: false,
    });
  });

  it('rejects a struct logger result without structLogs', async () => {
    const handle = await connect(
      stubRpc({
        debugTrace: async (_chainId, _hash, config) =>
          config?.tracer === 'callTracer' ? failingCallTree : {},
      }),
    );
    restoreClose = handle.close;
    const text = errorTextOf(
      await callTool(handle, 'find_failures', { chainId: 1, hash: TX_HASH }),
    );
    expect(text).toBe('Unexpected opcode trace result: the node returned no structLogs array.');
  });
});

// --- get_internal_transactions -----------------------------------------------

describe('get_internal_transactions', () => {
  const internalTrace = {
    type: 'CALL',
    from: ALICE,
    to: ROUTER,
    value: '0xde0b6b3a7640000',
    gas: '0x30d40',
    gasUsed: '0x20000',
    input: '0xdeadbeef',
    output: '0x',
    calls: [
      {
        type: 'CALL',
        from: ROUTER,
        to: TOKEN,
        value: '0x0',
        gas: '0x10000',
        gasUsed: '0x8000',
        input: '0xa9059cbb',
        output: '0x',
      },
      {
        type: 'CALL',
        from: ROUTER,
        to: BOB,
        value: '0xde0b6b3a7640000',
        gas: '0x5208',
        gasUsed: '0x5208',
        input: '0x',
        output: '0x',
        calls: [
          {
            type: 'CALL',
            from: ROUTER,
            to: TOKEN,
            value: '0x1',
            gas: '0x5208',
            gasUsed: '0x100',
            input: '0x12345678',
            output: '0x',
            error: 'execution reverted',
            revertReason: 'inner failed',
            calls: [
              {
                type: 'STATICCALL',
                from: TOKEN,
                to: BOB,
                value: '0x0',
                gas: '0x1000',
                gasUsed: '0x100',
                input: '0x18160ddd',
                output: '0x',
              },
            ],
          },
        ],
      },
      {
        type: 'DELEGATECALL',
        from: ROUTER,
        to: TOKEN,
        value: '0x0',
        gas: '0x1000',
        gasUsed: '0x100',
        input: '0x70a08231',
        output: '0x',
      },
    ],
  };

  it('lists value-bearing child calls in preorder and omits zero-value calls with counts', async () => {
    const handle = await connect(stubRpc({ debugTrace: async () => internalTrace }));
    restoreClose = handle.close;
    const payload = payloadOf(
      await callTool(handle, 'get_internal_transactions', { chainId: 1, hash: TX_HASH }),
    );
    expect(payload).toMatchObject({
      coverage: 'live',
      source: 'rpc:debug_traceTransaction(callTracer)',
      includeZeroValue: false,
      rootValueWei: '1000000000000000000',
      totalChildFrames: 5,
      valueChildFrames: 2,
      omittedZeroValueFrames: 3,
    });
    expect(payload.note).toContain('only value-bearing child calls are listed');
    const frames = payload.frames as Array<Record<string, unknown>>;
    expect(frames).toHaveLength(2);
    expect(frames.map(frame => [frame.index, frame.depth, frame.type, frame.value])).toEqual([
      [1, 1, 'CALL', '1000000000000000000'],
      [2, 2, 'CALL', '1'],
    ]);
    expect(frames[0].to).toBe(BOB);
    expect(frames[0].from).toBe(ROUTER);
    expect(frames[1].error).toBe('execution reverted');
    expect(frames[1].revertReason).toBe('inner failed');
    expect(frames[1].to).toBe(TOKEN);
    expect(frames.every(frame => Number(frame.depth) >= 1)).toBe(true);
    expect(frames.some(frame => frame.index === 0)).toBe(false);
  });

  it('includeZeroValue true returns every child call keeping original indices and depth', async () => {
    const handle = await connect(stubRpc({ debugTrace: async () => internalTrace }));
    restoreClose = handle.close;
    const payload = payloadOf(
      await callTool(handle, 'get_internal_transactions', {
        chainId: 1,
        hash: TX_HASH,
        includeZeroValue: true,
      }),
    );
    expect(payload).toMatchObject({
      includeZeroValue: true,
      totalChildFrames: 5,
      valueChildFrames: 2,
      omittedZeroValueFrames: 0,
    });
    const frames = payload.frames as Array<Record<string, unknown>>;
    expect(frames.map(frame => [frame.index, frame.depth, frame.type])).toEqual([
      [0, 1, 'CALL'],
      [1, 1, 'CALL'],
      [2, 2, 'CALL'],
      [3, 3, 'STATICCALL'],
      [4, 1, 'DELEGATECALL'],
    ]);
    expect(frames[0].value).toBe('0');
    expect(frames[3].value).toBe('0');
    expect(frames[4].selector).toBe('0x70a08231');
  });

  it('returns empty frames for a transaction without child calls', async () => {
    const handle = await connect(
      stubRpc({
        debugTrace: async () => ({
          type: 'CALL',
          from: ALICE,
          to: TOKEN,
          input: '0xa9059cbb',
          calls: [],
        }),
      }),
    );
    restoreClose = handle.close;
    const payload = payloadOf(
      await callTool(handle, 'get_internal_transactions', { chainId: 1, hash: TX_HASH }),
    );
    expect(payload).toMatchObject({
      rootValueWei: null,
      totalChildFrames: 0,
      valueChildFrames: 0,
      omittedZeroValueFrames: 0,
      frames: [],
    });
  });

  it('reports an unsupported callTracer as an error', async () => {
    const handle = await connect(
      stubRpc({
        debugTrace: async () => {
          throw Object.assign(new Error('Method not found'), { code: -32601 });
        },
      }),
    );
    restoreClose = handle.close;
    const text = errorTextOf(
      await callTool(handle, 'get_internal_transactions', { chainId: 1, hash: TX_HASH }),
    );
    expect(text).toBe(
      'Call tracing is not supported by this RPC — debug_traceTransaction with the callTracer is unavailable.',
    );
  });

  it('rejects a non-callTree result', async () => {
    const handle = await connect(stubRpc({ debugTrace: async () => [] }));
    restoreClose = handle.close;
    const text = errorTextOf(
      await callTool(handle, 'get_internal_transactions', { chainId: 1, hash: TX_HASH }),
    );
    expect(text).toBe('Unexpected callTracer result: the node returned no call tree.');
  });
});
