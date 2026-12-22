import { rpcManager } from './RpcManager';
import { createRetryableRpcCall } from '../util/errorHandler';
import { formatContractCallError, formatContractResult } from '../util/contractResult';
import { isReadFunction, parseAbiFunctions } from '../util/contractAbi';
import { ContractSourceService } from './ContractSourceService';
import { createLogger } from '../server/logger';
import type {
  Abi,
  Address,
  StateMapping as ViemStateMapping,
  StateOverride as ViemStateOverride,
} from 'viem';
import type { StateOverride } from '../util/stateOverride';

const logger = createLogger('contract-interaction-service');

import type { ContractCallResult, ContractFunction } from '@/types/contractInteraction';

type ContractCallParams = {
  chainId: number;
  contractAddress: Address;
  functionName: string;
  args: unknown[];
  value?: bigint;
  from?: string;
};

const toViemStateMapping = (map: Record<`0x${string}`, `0x${string}`>): ViemStateMapping =>
  Object.entries(map).map(([slot, slotValue]) => ({
    slot: slot as `0x${string}`,
    value: slotValue,
  }));

const toViemStateOverride = (
  override: StateOverride | undefined,
): ViemStateOverride | undefined => {
  if (!override) return undefined;
  return Object.entries(override).map(([address, entry]) => ({
    address: address as Address,
    balance: entry.balance !== undefined ? BigInt(entry.balance) : undefined,
    nonce: entry.nonce !== undefined ? Number(BigInt(entry.nonce)) : undefined,
    code: entry.code,
    state: entry.state !== undefined ? toViemStateMapping(entry.state) : undefined,
    stateDiff: entry.stateDiff !== undefined ? toViemStateMapping(entry.stateDiff) : undefined,
  })) as ViemStateOverride;
};

export class ContractInteractionService {
  private contractSourceService: ContractSourceService;

  constructor() {
    this.contractSourceService = new ContractSourceService();
  }

  async getContractFunctions(
    chainId: number,
    contractAddress: Address,
    customABI?: string,
  ): Promise<{
    readFunctions: ContractFunction[];
    writeFunctions: ContractFunction[];
  }> {
    try {
      let abi: Abi;

      if (customABI) {
        abi = JSON.parse(customABI);
      } else {
        const contractSource = await this.contractSourceService.getContractSource(
          chainId,
          contractAddress,
        );

        if (!contractSource?.abi) {
          return { readFunctions: [], writeFunctions: [] };
        }

        abi = JSON.parse(contractSource.abi);
      }

      const functions = parseAbiFunctions(JSON.stringify(abi));

      const readFunctions = functions.filter(isReadFunction);
      const writeFunctions = functions.filter(func => !isReadFunction(func));

      return { readFunctions, writeFunctions };
    } catch (error) {
      logger.error({ err: error }, 'Failed to get contract functions');
      throw error;
    }
  }

  // Client + parsed ABI (+ state override) shared by the three call methods; null when the
  // caller supplied no ABI.
  private async prepareCall(
    params: ContractCallParams & { abi: string; stateOverride?: StateOverride },
  ): Promise<{
    client: Awaited<ReturnType<typeof rpcManager.getClient>>;
    abi: Abi;
    stateOverride: ViemStateOverride | undefined;
  } | null> {
    const client = await rpcManager.getClient(params.chainId);
    if (!params.abi) return null;
    return {
      client,
      abi: JSON.parse(params.abi) as Abi,
      stateOverride: toViemStateOverride(params.stateOverride),
    };
  }

  async readContractWithABI(
    params: ContractCallParams & { abi: string },
  ): Promise<ContractCallResult> {
    try {
      const prepared = await this.prepareCall(params);
      if (!prepared) {
        return {
          success: false,
          error: 'Contract ABI not provided',
        };
      }
      const { client, abi } = prepared;

      const readCall = createRetryableRpcCall(async () => {
        return await client.readContract({
          address: params.contractAddress,
          abi,
          functionName: params.functionName,
          args: params.args,
        });
      }, params.chainId);

      const result = await readCall();

      return {
        success: true,
        result: formatContractResult(result),
      };
    } catch (error: unknown) {
      logger.error({ err: error }, 'Read contract failed');
      return {
        success: false,
        error: formatContractCallError(error),
      };
    }
  }

  async simulateContractWithABI(
    params: ContractCallParams & { abi: string; stateOverride?: StateOverride },
  ): Promise<ContractCallResult> {
    try {
      const prepared = await this.prepareCall(params);
      if (!prepared) {
        return {
          success: false,
          error: 'Contract ABI not provided',
        };
      }
      const { client, abi, stateOverride } = prepared;

      const simulateCall = createRetryableRpcCall(async () => {
        return await client.simulateContract({
          address: params.contractAddress,
          abi,
          functionName: params.functionName,
          args: params.args,
          value: params.value,
          account: params.from as `0x${string}` | undefined,
          stateOverride,
        });
      }, params.chainId);

      const simulation = await simulateCall();

      return {
        success: true,
        result: formatContractResult(simulation.result),
        gasUsed: simulation.request.gas,
      };
    } catch (error: unknown) {
      logger.error({ err: error }, 'Simulate contract failed');
      return {
        success: false,
        error: formatContractCallError(error),
      };
    }
  }

  async estimateContractGasWithABI(
    params: ContractCallParams & { abi: string; stateOverride?: StateOverride },
  ): Promise<{
    gasLimit: bigint;
    gasPrice?: bigint;
    maxFeePerGas?: bigint;
    maxPriorityFeePerGas?: bigint;
  } | null> {
    try {
      const prepared = await this.prepareCall(params);
      if (!prepared) return null;
      const { client, abi, stateOverride } = prepared;

      const estimateGas = createRetryableRpcCall(async () => {
        return await client.estimateContractGas({
          address: params.contractAddress,
          abi,
          functionName: params.functionName,
          args: params.args,
          value: params.value,
          account: params.from as `0x${string}` | undefined,
          stateOverride,
        });
      }, params.chainId);

      const gasLimit = await estimateGas();

      const [gasPrice, feeData] = await Promise.all([
        client.getGasPrice().catch(() => null),
        client.estimateFeesPerGas().catch(() => null),
      ]);

      return {
        gasLimit,
        gasPrice: gasPrice ?? undefined,
        maxFeePerGas: feeData?.maxFeePerGas ?? undefined,
        maxPriorityFeePerGas: feeData?.maxPriorityFeePerGas ?? undefined,
      };
    } catch (error) {
      logger.error({ err: error }, 'Gas estimation failed');
      return null;
    }
  }
}

export const contractInteractionService = new ContractInteractionService();
