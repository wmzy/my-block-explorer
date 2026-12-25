import { createRpcClient } from './realTimeData';
import { withRetry } from './errorHandler';
import { formatContractCallError, formatContractResult } from './contractResult';
import { get } from '@/util/http';
import { t } from '@/i18n';
import type { Abi, Address, StateOverride } from 'viem';
import type { ContractCallResult } from '@/types/contractInteraction';
import type { EnhancedContractFunction } from './contractAbi';

const retryRpc = <R>(operation: () => Promise<R>): Promise<R> => withRetry(operation)();

type ContractCallParams = {
  chainId: number;
  contractAddress: string;
  functionName: string;
  args: unknown[];
  value?: bigint;
  from?: string;
  blockNumber?: bigint;
};

const abiUnavailable = (): ContractCallResult => ({
  success: false,
  error: t('contractInteract.abiUnavailable'),
});

// The call's ABI: the caller's, else the stored contract source's. Null when neither has one.
async function resolveCallAbi(params: ContractCallParams & { abi?: string }): Promise<Abi | null> {
  if (params.abi) {
    return JSON.parse(params.abi) as Abi;
  }
  const contractSource = await fetchContractSource(params.chainId, params.contractAddress);
  return contractSource?.abi ? (JSON.parse(contractSource.abi) as Abi) : null;
}

export async function readContract(
  params: ContractCallParams & { abi?: string },
): Promise<ContractCallResult> {
  try {
    const abi = await resolveCallAbi(params);
    if (!abi) {
      return abiUnavailable();
    }

    const client = await createRpcClient(params.chainId);

    const result = await retryRpc(async () => {
      return await client.readContract({
        address: params.contractAddress as Address,
        abi,
        functionName: params.functionName,
        args: params.args,
        blockNumber: params.blockNumber,
      });
    });

    return {
      success: true,
      result: formatContractResult(result),
    };
  } catch (error: unknown) {
    console.error('Read contract failed:', error);
    return {
      success: false,
      error: formatContractCallError(error),
    };
  }
}

export async function simulateContract(
  params: ContractCallParams & { abi?: string; stateOverride?: StateOverride },
): Promise<ContractCallResult> {
  try {
    const abi = await resolveCallAbi(params);
    if (!abi) {
      return abiUnavailable();
    }

    const client = await createRpcClient(params.chainId);

    const simulation = await retryRpc(async () => {
      return await client.simulateContract({
        address: params.contractAddress as Address,
        abi,
        functionName: params.functionName,
        args: params.args,
        value: params.value,
        account: params.from as Address | undefined,
        ...(params.stateOverride !== undefined ? { stateOverride: params.stateOverride } : {}),
      });
    });

    return {
      success: true,
      result: formatContractResult(simulation.result),
      gasUsed: simulation.request.gas,
    };
  } catch (error: unknown) {
    console.error('Simulate contract failed:', error);
    return {
      success: false,
      error: formatContractCallError(error),
    };
  }
}

async function fetchContractSource(
  chainId: number,
  contractAddress: string,
): Promise<{
  abi: string;
  isProxy?: boolean;
  implementationContract?: { abi: string };
} | null> {
  try {
    const data = await get<{
      contractSource?: {
        abi: string;
        isProxy?: boolean;
        implementationContract?: { abi: string };
      };
    }>(`/api/chains/${chainId}/contracts/${contractAddress}/source`);

    return data.contractSource ?? null;
  } catch (error) {
    console.error('Failed to fetch contract source:', error);
    return null;
  }
}

export type ReadWriteFilter = 'all' | 'read' | 'write';
export type SourceFilter = 'all' | 'proxy' | 'impl';

export type FilterState = {
  readWrite: ReadWriteFilter;
  source: SourceFilter;
  name: string;
};

export function filterFunctions(
  functions: EnhancedContractFunction[],
  filters: FilterState,
): EnhancedContractFunction[] {
  return functions.filter(func => {
    if (filters.readWrite !== 'all' && func.interactionType !== filters.readWrite) {
      return false;
    }

    if (filters.source !== 'all' && func.source !== filters.source) {
      return false;
    }

    if (filters.name) {
      const nameLower = func.name.toLowerCase();
      const searchLower = filters.name.toLowerCase();
      if (!nameLower.includes(searchLower)) {
        return false;
      }
    }

    return true;
  });
}
