import { getDefaultRpcUrl } from '@/config/chains';
import type { Hex } from 'viem';

import { VIEM_CHAIN_EXPORTS } from '@/util/viemChainExports';

export type SlotExpr = string;

export function exprAdd(base: SlotExpr, delta: number | bigint, comment?: string): SlotExpr {
  const n = BigInt(delta);
  if (n === 0n) return base;
  return comment === undefined ? `(${n}n + ${base})` : `(/* ${comment}< */${n}n/* >*/ + ${base})`;
}

export function exprPad(base: SlotExpr): SlotExpr {
  return `pad(${base}, { size: 32 })`;
}

export function exprKeccakConcat(left: SlotExpr, right: SlotExpr): SlotExpr {
  return `keccak256(concat([${left}, ${right}]))`;
}

const EXPR_HELPER_IDENTIFIERS = ['concat', 'keccak256', 'pad', 'toHex'] as const;

function exprHelperImports(expr: string): readonly string[] {
  return EXPR_HELPER_IDENTIFIERS.filter(name => new RegExp(`\\b${name}\\(`).test(expr));
}

export function buildViemReadSnippet(opts: {
  chainId: number;
  address: string;
  slotExpr: SlotExpr;
}): string {
  const chainExport = VIEM_CHAIN_EXPORTS.get(opts.chainId);
  const chainName = chainExport ?? 'mainnet';
  const chainLine =
    chainExport === undefined
      ? `  chain: mainnet, // TODO: chainId ${opts.chainId} — import the right chain from 'viem/chains'`
      : `  chain: ${chainName},`;
  const imports = ['createPublicClient', 'http', 'toHex', ...exprHelperImports(opts.slotExpr)]
    .filter((name, index, all) => all.indexOf(name) === index)
    .sort()
    .join(', ');

  return `// Reads one raw storage slot with viem (chain default RPC).
import { ${imports} } from 'viem';
import { ${chainName} } from 'viem/chains';

const client = createPublicClient({
${chainLine}
  transport: http(),
});

const slot = ${opts.slotExpr};
const value = await client.getStorageAt({
  address: '${opts.address}',
  slot: typeof slot === 'bigint' ? toHex(slot) : slot,
});
console.log(value);
`;
}

export function buildCastStorageCommand(opts: {
  address: string;
  slot: Hex;
  chainId: number;
}): string {
  const rpcUrl = getDefaultRpcUrl(opts.chainId);
  return `cast storage ${opts.address} ${opts.slot} --rpc-url ${rpcUrl === '' ? '<RPC_URL>' : rpcUrl}`;
}
