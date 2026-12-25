import type { ContractSourceMap } from '@/types/contractSource';
import { isRecord } from '@/util/isRecord';
import { buildContractSourceMap, parseCompilerSourceIds } from '@/util/sourceMap';

/** Extract Sourcify v2's `runtimeBytecode` / `creationBytecode` source maps. */
export function extractSourcifySourceMap(payload: unknown): ContractSourceMap | undefined {
  if (!isRecord(payload)) return undefined;
  const runtime = isRecord(payload.runtimeBytecode) ? payload.runtimeBytecode.sourceMap : undefined;
  const creation = isRecord(payload.creationBytecode)
    ? payload.creationBytecode.sourceMap
    : undefined;
  return buildContractSourceMap(runtime, creation, parseCompilerSourceIds(payload.sourceIds));
}

/** Extract one compiled contract's source maps from a solc Standard JSON output. */
export function extractCompiledSourceMap(
  contract: unknown,
  outputSources: unknown,
): ContractSourceMap | undefined {
  if (!isRecord(contract) || !isRecord(contract.evm)) return undefined;
  const deployed = isRecord(contract.evm.deployedBytecode)
    ? contract.evm.deployedBytecode
    : undefined;
  const creation = isRecord(contract.evm.bytecode) ? contract.evm.bytecode : undefined;
  return buildContractSourceMap(
    deployed?.sourceMap,
    creation?.sourceMap,
    parseCompilerSourceIds(outputSources),
  );
}
