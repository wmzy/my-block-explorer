import { z } from 'zod';
import type { CallToolResult, ToolAnnotations } from '@modelcontextprotocol/sdk/types.js';
import type { Address } from 'viem';
import { bigintJsonReplacer } from '@/util/jsonReplacer';
import { addressVerdict } from '@/util/address';
import { redactUrlsInText } from '@/util/redactUrlText';
import type { BlockRef, BlockTag, ChainMeta, RpcReader } from './rpc';
import type { ExplorerApi } from './rest';

export type McpDeps = {
  api: ExplorerApi;
  rpc: RpcReader;
};

export const read_only: ToolAnnotations = { readOnlyHint: true };

export function jsonText(value: unknown): string {
  return JSON.stringify(value, bigintJsonReplacer, 2) ?? 'null';
}

export function jsonSafe(value: unknown): unknown {
  return JSON.parse(jsonText(value)) as unknown;
}

export function ok(payload: unknown): CallToolResult {
  const safe = jsonSafe(payload);
  return {
    content: [{ type: 'text', text: jsonText(payload) }],
    ...(safe !== null && typeof safe === 'object' && !Array.isArray(safe)
      ? { structuredContent: safe as Record<string, unknown> }
      : {}),
  };
}

export function fail(message: string): CallToolResult {
  return { content: [{ type: 'text', text: redactUrlsInText(message) }], isError: true };
}

export const chainIdParam = z
  .number()
  .int()
  .describe('EVM chain id (e.g. 1 Ethereum, 137 Polygon) — call list_chains for known ids');
export const addressParam = z.string().describe('Contract or account address (0x-hex)');

export function requireAddress(input: string): Address {
  const verdict = addressVerdict(input);
  if (verdict.tier === 'invalid-shape') {
    throw new Error(`Invalid address: ${input} (expected 0x followed by 40 hex characters)`);
  }
  if (verdict.tier === 'invalid-checksum') {
    throw new Error(
      `Invalid address: ${input} (fails the EIP-55 checksum — use the checksummed form ${verdict.checksummed})`,
    );
  }
  return verdict.checksummed;
}

export function refFrom(params: { blockNumber?: number; blockTag?: BlockTag }): BlockRef {
  if (params.blockNumber !== undefined) return { blockNumber: params.blockNumber };
  if (params.blockTag !== undefined) return { blockTag: params.blockTag };
  return { blockTag: 'latest' };
}

export function chainBrief(meta: ChainMeta): {
  chainId: number;
  name: string;
  symbol: string;
  rpcSource: ChainMeta['rpcSource'];
} {
  return { chainId: meta.chainId, name: meta.name, symbol: meta.symbol, rpcSource: meta.rpcSource };
}
