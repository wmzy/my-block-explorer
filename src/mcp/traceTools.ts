import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { decodeEventLog, type Abi, type Hex } from 'viem';
import { z } from 'zod';
import { analyzeOpcodeTrace } from '@/util/opcodeTrace';
import {
  countStorageChanges,
  normalizePrestateDiff,
  normalizeReplayStateDiff,
  type StateDiff,
} from '@/util/stateDiffFormat';
import { decodeTrace, type DecodedTraceNode } from '@/util/traceDecode';
import {
  countFailedCalls,
  countNodes,
  errorChainText,
  isTraceUnsupportedError,
  maxDepth,
  normalizeCallTrace,
  type CallTraceNode,
} from '@/util/traceFormat';
import { chainBrief, chainIdParam, fail, ok, read_only, type McpDeps } from './common';
import type { RpcReader } from './rpc';
import {
  fetchExplorerAbi,
  MAX_TRACE_ABI_ADDRESSES,
  resolveTraceAbiLookup,
  type TraceAbiSummary,
} from './traceAbiRest';
import {
  flattenDecodedFrames,
  flattenInternalTransfers,
  readReceiptLogs,
  trimTraceFrames,
  type ReceiptLog,
} from './traceHelpers';

const hashParam = z.string().startsWith('0x').describe('Transaction hash');

const CALL_TRACER_CONFIG: Record<string, unknown> = { tracer: 'callTracer' };
const CALL_TRACER_SOURCE = 'rpc:debug_traceTransaction(callTracer)';
const CALL_TRACER_UNSUPPORTED =
  'Call tracing is not supported by this RPC — debug_traceTransaction with the callTracer is unavailable.';
const STRUCT_LOG_OPTIONS: Record<string, unknown> = {
  disableStack: true,
  disableMemory: true,
  disableStorage: true,
};
const REJECTED_OPTION = /invalid|unknown field|expected|-32602/i;
const STATE_DIFF_UNSUPPORTED = /tracer not found|unknown tracer|invalid tracer/i;

type CallTreeResult = { root: CallTraceNode } | { failure: CallToolResult };

const fetchCallTree = async (
  rpc: RpcReader,
  chainId: number,
  hash: `0x${string}`,
): Promise<CallTreeResult> => {
  let raw: unknown;
  try {
    raw = await rpc.debugTrace(chainId, hash, CALL_TRACER_CONFIG);
  } catch (error) {
    if (isTraceUnsupportedError(error)) return { failure: fail(CALL_TRACER_UNSUPPORTED) };
    throw error;
  }
  const root = normalizeCallTrace(raw);
  return root === null
    ? { failure: fail('Unexpected callTracer result: the node returned no call tree.') }
    : { root };
};

type StructFetch = { raw: unknown } | { error: unknown };

const fetchStructLogTrace = async (
  rpc: RpcReader,
  chainId: number,
  hash: `0x${string}`,
): Promise<unknown> => {
  try {
    return await rpc.debugTrace(chainId, hash, STRUCT_LOG_OPTIONS);
  } catch (error) {
    if (!REJECTED_OPTION.test(errorChainText(error))) throw error;
    return rpc.debugTrace(chainId, hash);
  }
};

const isStateDiffUnsupported = (error: unknown): boolean =>
  isTraceUnsupportedError(error) || STATE_DIFF_UNSUPPORTED.test(errorChainText(error));

type PrestateDiffResult = { diff: StateDiff } | { error: unknown };

const readPrestateDiff = async (
  rpc: RpcReader,
  chainId: number,
  hash: `0x${string}`,
): Promise<PrestateDiffResult> => {
  try {
    const raw = await rpc.debugTrace(chainId, hash, {
      tracer: 'prestateTracer',
      tracerConfig: { diffMode: true },
    });
    const diff = normalizePrestateDiff(raw);
    return diff === null
      ? { error: new Error('Unexpected prestateTracer result: no pre/post maps') }
      : { diff };
  } catch (error) {
    return { error };
  }
};

type DecodedLog = { eventName: string | undefined; args: readonly unknown[] | undefined };

const decodeReceiptLog = (abi: Abi | undefined, log: ReceiptLog): DecodedLog | null => {
  if (abi === undefined || log.topics.length === 0) return null;
  try {
    const event = decodeEventLog({
      abi,
      topics: log.topics as [Hex, ...Hex[]],
      data: log.data as Hex,
      strict: false,
    });
    return { eventName: event.eventName, args: event.args };
  } catch {
    return null;
  }
};

/**
 * Registers the transaction-tracing tools: `trace_transaction`,
 * `get_transaction_logs`, `get_state_changes`, `find_failures`,
 * `get_internal_transactions`. All read-only (MCP policy); see docs/MCP.md.
 */
export function registerTraceTools(server: McpServer, deps: McpDeps): void {
  const { api, rpc } = deps;

  server.registerTool(
    'trace_transaction',
    {
      description:
        'Decoded call tree of a transaction from the node callTracer (debug_traceTransaction): frames in preorder with index/parentIndex, selector, gas and error info. Function names, args, outputs and revert text decode only where the explorer backend has a verified ABI (or a proxy implementation ABI); otherwise frames stay selector-only. Raw input/output hex is omitted unless includeRawData is true; frames past maxFrames are cut.',
      inputSchema: {
        chainId: chainIdParam,
        hash: hashParam,
        decode: z.boolean().describe('Decode calls with verified ABIs (default true)').optional(),
        includeRawData: z
          .boolean()
          .describe('Include raw input/output hex per frame (default false)')
          .optional(),
        maxFrames: z
          .number()
          .int()
          .min(1)
          .max(2000)
          .describe('Maximum frames returned (default 500, max 2000)')
          .optional(),
      },
      annotations: read_only,
    },
    async ({ chainId, hash, decode, includeRawData, maxFrames }) => {
      const meta = await rpc.chainMeta(chainId);
      const tree = await fetchCallTree(rpc, chainId, hash as `0x${string}`);
      if ('failure' in tree) return tree.failure;
      const { root } = tree;
      const wantDecode = decode !== false;
      let decodedRoot: DecodedTraceNode;
      let abiResolution: TraceAbiSummary | null = null;
      if (wantDecode) {
        const resolution = await resolveTraceAbiLookup(api, chainId, root);
        decodedRoot = decodeTrace(root, resolution.lookup);
        abiResolution = resolution.summary;
      } else {
        decodedRoot = decodeTrace(root, () => []);
      }
      const limit = maxFrames ?? 500;
      const trimmed = trimTraceFrames(
        flattenDecodedFrames(decodedRoot, includeRawData ?? false),
        limit,
      );
      return ok({
        chain: chainBrief(meta),
        hash,
        coverage: 'live',
        source: CALL_TRACER_SOURCE,
        stats: {
          frames: countNodes(root),
          maxDepth: maxDepth(root),
          failedCalls: countFailedCalls(root),
        },
        decoded: wantDecode,
        abiResolution,
        totalFrames: trimmed.totalFrames,
        truncated: trimmed.truncated,
        maxFrames: limit,
        frames: trimmed.frames,
        note: 'Call tree from the node callTracer. Function names, args, outputs and revert text decode only where a verified ABI was found in the explorer backend for the frame target or its proxy implementation; otherwise frames stay selector-only.',
      });
    },
  );

  server.registerTool(
    'get_transaction_logs',
    {
      description:
        'Event logs from a transaction receipt in node order (raw topics/data/removed travel verbatim). Events decode to eventName + args where the emitter\'s verified ABI is cached in the explorer backend; undecodable logs keep decoded: null. A pending or unmined transaction returns coverage unavailable with receiptPending: true.',
      inputSchema: {
        chainId: chainIdParam,
        hash: hashParam,
        decode: z.boolean().describe('Decode events with verified ABIs (default true)').optional(),
        limit: z
          .number()
          .int()
          .min(1)
          .max(1000)
          .describe('Maximum logs returned (default 200, max 1000)')
          .optional(),
      },
      annotations: read_only,
    },
    async ({ chainId, hash, decode, limit }) => {
      const meta = await rpc.chainMeta(chainId);
      const { transaction, receipt } = await rpc.getTransactionWithReceipt(
        chainId,
        hash as `0x${string}`,
      );
      if (transaction === null) {
        return fail(
          `Transaction ${hash} not found on ${meta.name} (${chainId}). It may be pending, on another chain, or reorged out.`,
        );
      }
      if (receipt === null) {
        return ok({
          chain: chainBrief(meta),
          hash,
          coverage: 'unavailable',
          source: 'rpc:eth_getTransactionReceipt',
          receiptPending: true,
          totalLogs: null,
          logs: [],
          note: 'No receipt yet (transaction pending or not mined); logs are unavailable.',
        });
      }
      const logs = readReceiptLogs(receipt);
      if (logs === null) return fail('Unexpected receipt: the node returned no logs array.');
      const wantDecode = decode !== false;
      const abis = new Map<string, Abi>();
      const decodingErrors: string[] = [];
      if (wantDecode) {
        const queried = new Set<string>();
        for (const log of logs) {
          const key = log.address.toLowerCase();
          if (queried.has(key)) continue;
          if (queried.size >= MAX_TRACE_ABI_ADDRESSES) break;
          queried.add(key);
          const result = await fetchExplorerAbi(api, chainId, log.address);
          if (result.kind === 'found' && result.abi !== null) abis.set(key, result.abi);
          if (result.kind === 'error') {
            if (decodingErrors.length < 5) decodingErrors.push(result.message);
            break;
          }
        }
      }
      const cap = limit ?? 200;
      let undecodedLogs = 0;
      const rows = logs.slice(0, cap).map(log => {
        const decoded = decodeReceiptLog(abis.get(log.address.toLowerCase()), log);
        if (decoded === null) undecodedLogs += 1;
        return {
          logIndex: log.logIndex,
          address: log.address,
          topics: log.topics,
          data: log.data,
          removed: log.removed,
          decoded,
        };
      });
      return ok({
        chain: chainBrief(meta),
        hash,
        coverage: 'live',
        source: 'rpc:eth_getTransactionReceipt',
        totalLogs: logs.length,
        returned: rows.length,
        truncated: logs.length > cap,
        decoded: wantDecode,
        decodingErrors,
        undecodedLogs,
        logs: rows,
        note: 'Logs from the transaction receipt in node order; events decode only where the emitter\'s verified ABI is cached in the explorer backend. Raw topics/data/removed travel verbatim.',
      });
    },
  );

  server.registerTool(
    'get_state_changes',
    {
      description:
        'Account balance/nonce/code/storage diff of a transaction. Tries debug_traceTransaction (prestateTracer, diffMode) first and falls back to trace_replayTransaction (stateDiff) when the node lacks the tracer. Integers are decimal strings.',
      inputSchema: { chainId: chainIdParam, hash: hashParam },
      annotations: read_only,
    },
    async ({ chainId, hash }) => {
      const meta = await rpc.chainMeta(chainId);
      const txHash = hash as `0x${string}`;
      const prestate = await readPrestateDiff(rpc, chainId, txHash);
      if ('diff' in prestate) {
        const diff = prestate.diff;
        return ok({
          chain: chainBrief(meta),
          hash,
          coverage: 'live',
          source: 'rpc:debug_traceTransaction(prestateTracer diffMode)',
          summary: { accounts: diff.accounts.length, storageChanges: countStorageChanges(diff) },
          stateDiff: diff,
        });
      }
      try {
        const raw = await rpc.traceReplay(chainId, txHash, ['stateDiff']);
        const diff = normalizeReplayStateDiff(raw);
        if (diff === null) {
          throw new Error('Unexpected trace_replayTransaction result: no stateDiff map');
        }
        return ok({
          chain: chainBrief(meta),
          hash,
          coverage: 'live',
          source: 'rpc:trace_replayTransaction(stateDiff)',
          summary: { accounts: diff.accounts.length, storageChanges: countStorageChanges(diff) },
          stateDiff: diff,
        });
      } catch (secondError) {
        if (isStateDiffUnsupported(prestate.error) && isStateDiffUnsupported(secondError)) {
          return fail(
            'State changes unavailable: this RPC supports neither debug_traceTransaction (prestateTracer, diffMode) nor trace_replayTransaction (stateDiff).',
          );
        }
        throw secondError;
      }
    },
  );

  server.registerTool(
    'find_failures',
    {
      description:
        'Locate the failing frames of a transaction: aligns the node struct logger (debug_traceTransaction) with the callTracer and reports each failed frame with its last REVERT / INVALID pc (or the last executed step for out-of-gas failures). Works with callTracer alone when opcode tracing is unavailable.',
      inputSchema: { chainId: chainIdParam, hash: hashParam },
      annotations: read_only,
    },
    async ({ chainId, hash }) => {
      const meta = await rpc.chainMeta(chainId);
      const txHash = hash as `0x${string}`;
      const [structResult, callTree] = await Promise.all([
        fetchStructLogTrace(rpc, chainId, txHash).then(
          (raw): StructFetch => ({ raw }),
          (error: unknown): StructFetch => ({ error }),
        ),
        rpc.debugTrace(chainId, txHash, CALL_TRACER_CONFIG).then(
          raw => normalizeCallTrace(raw),
          () => null,
        ),
      ]);
      let structRaw: unknown;
      let structUnsupported = false;
      if ('error' in structResult) {
        if (!isTraceUnsupportedError(structResult.error)) throw structResult.error;
        if (callTree === null) {
          return fail(
            'Opcode-level tracing is not supported by this RPC — debug_traceTransaction is unavailable.',
          );
        }
        structRaw = { structLogs: [] };
        structUnsupported = true;
      } else {
        structRaw = structResult.raw;
      }
      const analysis = analyzeOpcodeTrace(structRaw, callTree);
      if (analysis === null) {
        return fail('Unexpected opcode trace result: the node returned no structLogs array.');
      }
      const noStepsNote = structUnsupported
        ? 'Opcode-level tracing is not supported by this RPC — failed frames come from the call tracer only and carry no pc.'
        : 'The node returned no opcode steps (plain transfer, or Anvil needs --steps-tracing); failed frames come from the call tracer only and carry no pc.';
      return ok({
        chain: chainBrief(meta),
        hash,
        coverage: analysis.totalSteps > 0 ? 'live' : 'partial',
        source: 'rpc:debug_traceTransaction(default struct logger + callTracer)',
        failed: analysis.failed,
        failedFrames: analysis.failedFrames,
        totalSteps: analysis.totalSteps,
        analyzedSteps: analysis.analyzedSteps,
        partial: analysis.partial,
        framesWithSteps: analysis.frames.filter(frame => frame.stepCount > 0).length,
        callTracerAvailable: analysis.callTracerAvailable,
        note:
          analysis.totalSteps === 0
            ? noStepsNote
            : 'Failed frames align with the call tracer; pc is the last REVERT / INVALID step of the frame, or the last executed step for out-of-gas failures (fromLastStep).',
      });
    },
  );

  server.registerTool(
    'get_internal_transactions',
    {
      description:
        'Internal calls (child frames) of a transaction from the node callTracer in execution order. By default only value-bearing child calls are listed; includeZeroValue: true returns every internal call. Use trace_transaction for the full decoded tree.',
      inputSchema: {
        chainId: chainIdParam,
        hash: hashParam,
        includeZeroValue: z
          .boolean()
          .describe('Include child calls that transfer no value (default false)')
          .optional(),
      },
      annotations: read_only,
    },
    async ({ chainId, hash, includeZeroValue }) => {
      const meta = await rpc.chainMeta(chainId);
      const tree = await fetchCallTree(rpc, chainId, hash as `0x${string}`);
      if ('failure' in tree) return tree.failure;
      const { root } = tree;
      const wantZero = includeZeroValue ?? false;
      const transfers = flattenInternalTransfers(root, wantZero);
      return ok({
        chain: chainBrief(meta),
        hash,
        coverage: 'live',
        source: CALL_TRACER_SOURCE,
        includeZeroValue: wantZero,
        rootValueWei: root.value,
        totalChildFrames: transfers.totalChildFrames,
        valueChildFrames: transfers.valueChildFrames,
        omittedZeroValueFrames: transfers.omittedZeroValue,
        frames: transfers.frames,
        note: 'Internal calls are the callTracer\'s child frames of the top-level transaction call in execution order. With includeZeroValue false only value-bearing child calls are listed; pass includeZeroValue: true for all internal calls or use trace_transaction for the full decoded tree.',
      });
    },
  );
}
