import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { errorMessage } from '@/util/errorHandler';
import { isRetryableChunkError } from '@/util/providerErrors';
import { redactUrlsInText } from '@/util/redactUrlText';
import { parseQuantity } from '@/util/strictInteger';
import {
  decodeTokenTransfersFromLogs,
  TOKEN_TRANSFER_TOPIC0S,
  type DecodedTokenTransfer,
} from '@/util/tokenTransferDecode';
import {
  addressParam,
  chainBrief,
  chainIdParam,
  fail,
  ok,
  read_only,
  requireAddress,
  type McpDeps,
} from './common';

export const MAX_TOKEN_TRANSFER_WINDOW = 5_000;
export const MAX_TOKEN_TRANSFER_LIMIT = 1_000;
const DEFAULT_TOKEN_TRANSFER_LIMIT = 200;
const STARTING_CHUNK_BLOCKS = 1_000;
const MIN_CHUNK_BLOCKS = 10;

const DEFAULT_FEE_HISTORY_BLOCKS = 20;
const DEFAULT_REWARD_PERCENTILES: readonly number[] = [10, 50, 90];

const FEE_HISTORY_MISSING_BASE_FEE =
  'eth_feeHistory returned no baseFeePerGas — the chain may be pre-EIP-1559 or the RPC does not support fee history';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Raw quantity (hex string, number or bigint) → safe JS integer, else null. */
const quantityToNumber = (raw: unknown): number | null => {
  const parsed = parseQuantity(raw);
  if (parsed === null) return null;
  const asNumber = Number(parsed);
  return Number.isSafeInteger(asNumber) ? asNumber : null;
};

type TransferRow = {
  blockNumber: number | null;
  transactionHash: string | null;
  logIndex: number | null;
} & DecodedTokenTransfer;

type TransferScan = {
  rows: TransferRow[];
  undecodable: number;
  removed: number;
};

const scanRawLogs = (rawLogs: unknown, scan: TransferScan): void => {
  if (!Array.isArray(rawLogs)) {
    throw new Error('eth_getLogs returned a non-array result');
  }
  for (const raw of rawLogs) {
    if (!isRecord(raw)) {
      scan.undecodable += 1;
      continue;
    }
    if (raw.removed === true) {
      scan.removed += 1;
      continue;
    }
    const address = raw.address;
    const topics = raw.topics;
    const data = raw.data;
    if (
      typeof address !== 'string' ||
      !Array.isArray(topics) ||
      !topics.every((topic): topic is string => typeof topic === 'string') ||
      typeof data !== 'string'
    ) {
      scan.undecodable += 1;
      continue;
    }
    const [decoded] = decodeTokenTransfersFromLogs([{ address, topics, data }]);
    if (decoded === undefined) {
      scan.undecodable += 1;
      continue;
    }
    scan.rows.push({
      blockNumber: quantityToNumber(raw.blockNumber),
      transactionHash: typeof raw.transactionHash === 'string' ? raw.transactionHash : null,
      logIndex: quantityToNumber(raw.logIndex),
      ...decoded,
    });
  }
};

/** Ascending by (blockNumber, logIndex) when both present; stable otherwise. */
const compareTransferRows = (a: TransferRow, b: TransferRow): number => {
  if (a.blockNumber !== null && b.blockNumber !== null && a.blockNumber !== b.blockNumber) {
    return a.blockNumber - b.blockNumber;
  }
  if (a.logIndex !== null && b.logIndex !== null && a.logIndex !== b.logIndex) {
    return a.logIndex - b.logIndex;
  }
  return 0;
};

type ParsedFeeHistory = {
  oldestBlock: number;
  baseFees: bigint[];
  gasUsedRatio: unknown[];
  /** Reward rows when the node returned at least one, else null. */
  rewardRows: unknown[] | null;
};

const parseFeeHistory = (raw: unknown): ParsedFeeHistory | null => {
  if (!isRecord(raw)) return null;
  const baseFeeRaw = raw.baseFeePerGas;
  if (!Array.isArray(baseFeeRaw) || baseFeeRaw.length === 0) return null;
  const baseFees: bigint[] = [];
  for (const item of baseFeeRaw) {
    const fee = parseQuantity(item);
    if (fee === null) return null;
    baseFees.push(fee);
  }
  const oldestBlock = quantityToNumber(raw.oldestBlock);
  if (oldestBlock === null) return null;
  const rewardRows = Array.isArray(raw.reward) && raw.reward.length > 0 ? raw.reward : null;
  return {
    oldestBlock,
    baseFees,
    gasUsedRatio: Array.isArray(raw.gasUsedRatio) ? raw.gasUsedRatio : [],
    rewardRows,
  };
};

/**
 * Registers the chain-data tools: `get_token_transfers`, `get_gas_oracle`,
 * `resolve_ens_name`. All read-only (MCP policy); see docs/MCP.md.
 */
export function registerChainTools(server: McpServer, deps: McpDeps): void {
  const { rpc } = deps;

  server.registerTool(
    'get_token_transfers',
    {
      description:
        'Decode ERC-20 / ERC-721 / ERC-1155 token transfers (Transfer, TransferSingle, TransferBatch logs) from eth_getLogs over a bounded block window (max 5000 blocks). Covers only the requested window — not a complete address history. Reports partial/truncated coverage honestly.',
      inputSchema: {
        chainId: chainIdParam,
        fromBlock: z.number().int().nonnegative(),
        toBlock: z.number().int().nonnegative().optional(),
        token: addressParam.optional(),
        limit: z.number().int().min(1).max(MAX_TOKEN_TRANSFER_LIMIT).optional(),
      },
      annotations: read_only,
    },
    async ({ chainId, fromBlock, toBlock: toBlockInput, token, limit: limitInput }) => {
      const tokenFilter = token === undefined ? undefined : requireAddress(token);
      const limit = limitInput ?? DEFAULT_TOKEN_TRANSFER_LIMIT;
      const meta = await rpc.chainMeta(chainId);
      const toBlock = toBlockInput ?? (await rpc.getBlockNumber(chainId));
      if (toBlock < fromBlock) {
        return fail(`toBlock (${toBlock}) must be >= fromBlock (${fromBlock}).`);
      }
      const span = toBlock - fromBlock + 1;
      if (span > MAX_TOKEN_TRANSFER_WINDOW) {
        return fail(
          `Block window too large: ${span} blocks requested; the limit is ${MAX_TOKEN_TRANSFER_WINDOW} blocks per call. Narrow the fromBlock..toBlock range and call again.`,
        );
      }

      const scan: TransferScan = { rows: [], undecodable: 0, removed: 0 };
      let cursor = fromBlock;
      let chunk = Math.min(STARTING_CHUNK_BLOCKS, span);
      let requests = 0;
      let chunksScanned = 0;
      let partial = false;
      let truncated = false;
      let failedRange: { fromBlock: number; toBlock: number } | null = null;
      let failureText: string | null = null;

      while (cursor <= toBlock) {
        const end = Math.min(cursor + chunk - 1, toBlock);
        let rawLogs: unknown;
        requests += 1;
        try {
          rawLogs = await rpc.ethGetLogs(chainId, {
            ...(tokenFilter !== undefined ? { address: tokenFilter } : {}),
            fromBlock: cursor,
            toBlock: end,
            topic0s: TOKEN_TRANSFER_TOPIC0S,
          });
        } catch (error) {
          if (!isRetryableChunkError(error)) throw error;
          if (chunk > MIN_CHUNK_BLOCKS) {
            chunk = Math.max(MIN_CHUNK_BLOCKS, Math.floor(chunk / 2));
            continue;
          }
          partial = true;
          failedRange = { fromBlock: cursor, toBlock: end };
          failureText = redactUrlsInText(errorMessage(error));
          break;
        }
        scanRawLogs(rawLogs, scan);
        chunksScanned += 1;
        cursor = end + 1;
        if (scan.rows.length > limit) {
          truncated = true;
          break;
        }
      }

      const sorted = [...scan.rows].sort(compareTransferRows);
      const rows = truncated ? sorted.slice(0, limit) : sorted;
      const lastIncluded = rows.length > 0 ? rows[rows.length - 1] : undefined;
      const resumeFromBlock = lastIncluded?.blockNumber ?? null;
      const resumeNote =
        resumeFromBlock === null
          ? 'Transfer limit reached — more transfers exist beyond these rows. Resume from a later fromBlock; some logs may repeat.'
          : `Transfer limit reached — more transfers exist at or after block ${resumeFromBlock}. Resume with fromBlock = ${resumeFromBlock}; transfers later in that same block are returned again, so deduplicate on (transactionHash, logIndex).`;
      const coverage = partial ? 'partial' : truncated ? 'sampled' : 'live';

      return ok({
        chain: chainBrief(meta),
        window: { fromBlock, toBlock },
        token: token ?? null,
        coverage,
        source: 'rpc:eth_getLogs',
        transfers: rows,
        totalReturned: rows.length,
        truncated,
        partial,
        ...(partial && failedRange !== null ? { failedRange, error: failureText } : {}),
        ...(truncated ? { resumeFromBlock, resumeNote } : {}),
        chunksScanned,
        requests,
        undecodableLogs: scan.undecodable,
        removedLogs: scan.removed,
        note: 'Token transfers from ERC-20 / ERC-721 / ERC-1155 Transfer, TransferSingle and TransferBatch logs within the requested window only — not a complete address history.',
      });
    },
  );

  server.registerTool(
    'get_gas_oracle',
    {
      description:
        'EIP-1559 fee suggestions from eth_feeHistory: next block base fee plus safe / proposed / fast priority-fee tiers averaged over recent blocks. Estimates only.',
      inputSchema: {
        chainId: chainIdParam,
        blockCount: z.number().int().min(1).max(100).optional(),
        rewardPercentiles: z.array(z.number().min(0).max(100)).max(10).optional(),
      },
      annotations: read_only,
    },
    async ({ chainId, blockCount: blockCountInput, rewardPercentiles: percentilesInput }) => {
      const blockCount = blockCountInput ?? DEFAULT_FEE_HISTORY_BLOCKS;
      const percentiles = percentilesInput ?? [...DEFAULT_REWARD_PERCENTILES];
      if (percentiles.length === 0) {
        return fail('rewardPercentiles must contain between 1 and 10 values.');
      }
      let previous: number | null = null;
      for (const percentile of percentiles) {
        if (previous !== null && percentile <= previous) {
          return fail('rewardPercentiles must be strictly ascending numbers within 0..100');
        }
        previous = percentile;
      }

      const meta = await rpc.chainMeta(chainId);
      const raw = await rpc.feeHistory(chainId, blockCount, percentiles);
      const parsed = parseFeeHistory(raw);
      if (parsed === null) return fail(FEE_HISTORY_MISSING_BASE_FEE);

      const { oldestBlock, baseFees, gasUsedRatio, rewardRows } = parsed;
      const nextBaseFee = baseFees[baseFees.length - 1] ?? 0n;
      const blocksSampled = rewardRows !== null ? rewardRows.length : gasUsedRatio.length;
      const newestBlock = baseFees.length >= 2 ? oldestBlock + baseFees.length - 2 : null;

      const priorityFor = (index: number): bigint | null => {
        if (rewardRows === null) return null;
        let sum = 0n;
        let count = 0;
        for (const row of rewardRows) {
          if (!Array.isArray(row)) continue;
          const fee = parseQuantity(row[index]);
          if (fee === null) continue;
          sum += fee;
          count += 1;
        }
        return count === 0 ? null : sum / BigInt(count);
      };
      const tierAt = (index: number) => {
        const priority = priorityFor(index);
        return {
          percentile: percentiles[index] ?? null,
          maxPriorityFeePerGasWei: priority,
          maxFeePerGasWei: priority === null ? null : nextBaseFee + priority,
        };
      };
      const safe = tierAt(0);
      const proposed = tierAt(Math.floor(percentiles.length / 2));
      const fast = tierAt(percentiles.length - 1);
      const rewardsAvailable = rewardRows !== null;
      const noteBase =
        'Approximate EIP-1559 fee suggestions from eth_feeHistory: safe / proposed / fast use the lowest / middle / highest reward percentile averaged over the sampled blocks; maxFeePerGas = next block base fee + priority fee. Estimates only.';

      return ok({
        chain: chainBrief(meta),
        coverage: 'live',
        source: 'rpc:eth_feeHistory',
        blockCount,
        blocksSampled,
        oldestBlock,
        newestBlock,
        rewardPercentiles: percentiles,
        baseFeePerGasWei: nextBaseFee,
        rewardsAvailable,
        safe,
        proposed,
        fast,
        note: rewardsAvailable
          ? noteBase
          : `${noteBase} The node returned no reward percentiles, so priority fees are null.`,
      });
    },
  );

  server.registerTool(
    'resolve_ens_name',
    {
      description: 'Resolve an ENS name to an address on Ethereum mainnet (chainId 1 only).',
      inputSchema: {
        name: z.string().min(1).describe('ENS name, e.g. vitalik.eth'),
        chainId: chainIdParam.optional(),
      },
      annotations: read_only,
    },
    async ({ name, chainId: chainIdInput }) => {
      const chainId = chainIdInput ?? 1;
      if (chainId !== 1) {
        return fail(
          'ENS resolution is only supported on Ethereum mainnet (chainId 1) in this explorer.',
        );
      }
      const trimmed = name.trim();
      if (trimmed === '') {
        return fail('ENS name must not be empty.');
      }
      const meta = await rpc.chainMeta(chainId);
      let address: string | null;
      try {
        address = await rpc.getEnsAddress(chainId, trimmed);
      } catch (error) {
        return fail(`ENS lookup failed: ${redactUrlsInText(errorMessage(error))}`);
      }
      return ok({
        chain: chainBrief(meta),
        name: trimmed,
        address,
        resolved: address !== null,
        coverage: 'live',
        source: 'rpc:ENS universal resolver (viem getEnsAddress)',
        ...(address === null
          ? { note: 'No address record: the name may be unregistered or have no address set.' }
          : {}),
      });
    },
  );
}
