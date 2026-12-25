// Raw calldata calls for guessed (bytecode-inferred) ABI functions. Guessed
// entries carry the real 4-byte selector but placeholder/guessed names, so
// encoding never hashes the function name.

import type { Address, StateOverride as ViemStateOverride } from 'viem';
import type { ContractFunctionInput } from '@/types/contractInteraction';
import { encodeSelectorCalldata } from './castCommand';
import { formatContractCallError } from './contractResult';
import { errorMessage, withRetry } from './errorHandler';
import { normalizeFunctionSelector } from './functionSelector';
import { createRpcClient } from './realTimeData';
import { t } from '@/i18n';

export type RawCallResult = {
  success: boolean;
  result?: string;
  error?: string;
  gasUsed?: bigint;
};

const retryRpc = <R>(operation: () => Promise<R>): Promise<R> => withRetry(operation)();

/** selector + ABI-encoded arguments (no name hashing). Zero inputs → selector alone. */
export function encodeGuessedCalldata(
  selector: string | undefined,
  inputs: readonly ContractFunctionInput[],
  args: readonly unknown[],
): { ok: true; data: `0x${string}` } | { ok: false; reason: string } {
  const normalized = selector === undefined ? null : normalizeFunctionSelector(selector);
  if (normalized === null) {
    return { ok: false, reason: t('contractInteract.arg.invalidSelector') };
  }
  try {
    return { ok: true, data: encodeSelectorCalldata(normalized, inputs, args) };
  } catch (error) {
    return {
      ok: false,
      reason: t('contractInteract.arg.cannotEncodeCalldata', { message: errorMessage(error) }),
    };
  }
}

/** eth_call with raw calldata; returns raw hex return data. */
export async function readRawContract(params: {
  chainId: number;
  contractAddress: string;
  data: `0x${string}`;
  blockNumber?: bigint;
}): Promise<RawCallResult> {
  try {
    const client = await createRpcClient(params.chainId);
    const res = await retryRpc(() =>
      client.call({
        to: params.contractAddress as Address,
        data: params.data,
        ...(params.blockNumber !== undefined ? { blockNumber: params.blockNumber } : {}),
      }),
    );
    return { success: true, result: res.data ?? '0x' };
  } catch (error) {
    return { success: false, error: formatContractCallError(error) };
  }
}

/** Simulate a raw call (eth_call + eth_estimateGas) with optional value/from/state override. */
export async function simulateRawContract(params: {
  chainId: number;
  contractAddress: string;
  data: `0x${string}`;
  value?: bigint;
  from?: string;
  stateOverride?: ViemStateOverride;
}): Promise<RawCallResult> {
  try {
    const client = await createRpcClient(params.chainId);
    const request = {
      to: params.contractAddress as Address,
      data: params.data,
      ...(params.from ? { account: params.from as Address } : {}),
      ...(params.value !== undefined ? { value: params.value } : {}),
      ...(params.stateOverride !== undefined ? { stateOverride: params.stateOverride } : {}),
    };
    const call = await retryRpc(() => client.call(request));
    const gasUsed = await retryRpc(() => client.estimateGas(request));
    return { success: true, result: call.data ?? '0x', gasUsed };
  } catch (error) {
    return { success: false, error: formatContractCallError(error) };
  }
}
