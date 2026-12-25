// Batch-read every zero-argument read function of a contract in one Multicall3
// aggregate3 eth_call, falling back to individual calls when Multicall3 is not
// available on the chain (e.g. a fresh Anvil).

import {
  decodeErrorResult,
  decodeFunctionResult,
  encodeFunctionData,
  parseAbi,
  type Abi,
  type Address,
  type Hex,
  type PublicClient,
} from 'viem';
import { type EnhancedContractFunction, functionSignature } from './contractAbi';
import { formatContractResult } from './contractResult';
import { MULTICALL3_ADDRESS } from './multicall';
import { describeRevertedCall } from './paramParsing';
import { createRpcClient } from './realTimeData';
import { t } from '@/i18n';

export type GetterReadOutcome =
  { status: 'success'; value: unknown } | { status: 'failure'; reason: string };

export type GetterReadItem = {
  func: EnhancedContractFunction;
  outcome: GetterReadOutcome;
};

export type ReadAllGettersResult = {
  mode: 'multicall' | 'individual';
  items: GetterReadItem[];
  /** RPC eth_call requests actually made for this batch (1 for a successful aggregate3). */
  requestCount: number;
};

const AGGREGATE3_ABI = parseAbi([
  'function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[] returnData)',
]);
const STANDARD_ERRORS_ABI = parseAbi(['error Error(string)', 'error Panic(uint256)']);

const SELECTOR_PATTERN = /^0x[0-9a-fA-F]{8}$/;
const INDIVIDUAL_CONCURRENCY = 4;
const MAX_REASON_HEX_LENGTH = 74;

type AggregateResult = { success: boolean; returnData: Hex };
type BlockParams = { blockNumber?: bigint };
type SendableGetter = { func: EnhancedContractFunction; index: number; callData: Hex };

const success = (value: unknown): GetterReadOutcome => ({ status: 'success', value });
const failure = (reason: string): GetterReadOutcome => ({ status: 'failure', reason });

/** Zero-argument read functions, deduped by signature. */
export function pickZeroArgGetters(
  functions: readonly EnhancedContractFunction[],
): EnhancedContractFunction[] {
  const seen = new Set<string>();
  return functions.filter(func => {
    if (func.interactionType !== 'read' || func.inputs.length !== 0) {
      return false;
    }
    const signature = functionSignature(func);
    if (seen.has(signature)) {
      return false;
    }
    seen.add(signature);
    return true;
  });
}

const collapse = (text: string): string => text.replace(/\s+/g, ' ').trim();
const firstLine = (text: string): string => collapse(text.split('\n').at(0) ?? '');

/** Single-line reason for a thrown error, preferring an ABI-decoded custom revert. */
function describeThrownError(error: unknown, abi: Abi): string {
  const reverted = describeRevertedCall(error, abi);
  if (reverted !== null) {
    return reverted;
  }
  if (typeof error === 'object' && error !== null) {
    const { shortMessage, message } = error as { shortMessage?: unknown; message?: unknown };
    if (typeof shortMessage === 'string' && shortMessage.trim() !== '') {
      return collapse(shortMessage);
    }
    if (typeof message === 'string' && message.trim() !== '') {
      return firstLine(message);
    }
  }
  if (typeof error === 'string' && error.trim() !== '') {
    return firstLine(error);
  }
  const text = String(error);
  return text.trim() === '' || text === '[object Object]'
    ? t('contractInteract.unknownError')
    : firstLine(text);
}

const formatErrorArg = (value: unknown): string => {
  const formatted = formatContractResult(value);
  return typeof formatted === 'object' && formatted !== null
    ? JSON.stringify(formatted)
    : String(formatted);
};

const truncateHex = (hex: Hex): string =>
  hex.length <= MAX_REASON_HEX_LENGTH ? hex : `${hex.slice(0, MAX_REASON_HEX_LENGTH - 3)}...`;

/** Reason for a failed aggregate3 sub-call, decoded from its raw revert data. */
function describeAggregateRevert(returnData: Hex, abi: Abi): string {
  try {
    const { errorName, args } = decodeErrorResult({
      abi: [...abi, ...STANDARD_ERRORS_ABI],
      data: returnData,
    });
    if (errorName === 'Error') {
      const [reason] = (args ?? []) as [string];
      return reason !== '' ? reason : t('contractInteract.readAll.reason.errorNoReason');
    }
    if (errorName === 'Panic') {
      const code = args?.[0] as bigint;
      return `Panic(0x${code.toString(16).padStart(2, '0')})`;
    }
    const formatted = (args ?? []).map(formatErrorArg);
    return formatted.length === 0 ? errorName : `${errorName}(${formatted.join(', ')})`;
  } catch {
    return returnData === '0x'
      ? t('contractInteract.readAll.reason.revertedNoReason')
      : t('contractInteract.readAll.reason.revertedHex', { hex: truncateHex(returnData) });
  }
}

function decodeGetterResult(
  func: EnhancedContractFunction,
  result: AggregateResult,
  abi: Abi,
): GetterReadOutcome {
  if (!result.success) {
    return failure(describeAggregateRevert(result.returnData, abi));
  }
  // Guessed getters and getters without declared outputs keep their raw return data.
  if (func.guessed || func.outputs.length === 0) {
    return success(result.returnData);
  }
  try {
    return success(
      formatContractResult(
        decodeFunctionResult({ abi, functionName: func.name, args: [], data: result.returnData }),
      ),
    );
  } catch (error) {
    return failure(
      t('contractInteract.readAll.reason.cannotDecode', {
        message: describeThrownError(error, abi),
      }),
    );
  }
}

/** Calldata per picked getter; getters that cannot be encoded fail inline and are not sent. */
function prepareGetters(
  getters: readonly EnhancedContractFunction[],
  abi: Abi,
): { outcomes: (GetterReadOutcome | undefined)[]; sendable: SendableGetter[] } {
  const outcomes = Array.from<GetterReadOutcome | undefined>({ length: getters.length });
  const sendable: SendableGetter[] = [];
  getters.forEach((func, index) => {
    let callData: Hex;
    if (func.selector !== undefined) {
      if (!SELECTOR_PATTERN.test(func.selector)) {
        outcomes[index] = failure(
          t('contractInteract.readAll.reason.invalidSelector', { selector: func.selector }),
        );
        return;
      }
      callData = func.selector.toLowerCase() as Hex;
    } else {
      try {
        callData = encodeFunctionData({ abi, functionName: func.name, args: [] });
      } catch (error) {
        outcomes[index] = failure(
          t('contractInteract.readAll.reason.cannotEncode', {
            message: describeThrownError(error, abi),
          }),
        );
        return;
      }
    }
    sendable.push({ func, index, callData });
  });
  return { outcomes, sendable };
}

/** One aggregate3 eth_call; null means Multicall3 did not answer usably. */
async function requestAggregate(
  client: PublicClient,
  contractAddress: string,
  sendable: readonly SendableGetter[],
  block: BlockParams,
): Promise<readonly AggregateResult[] | null> {
  try {
    const data = encodeFunctionData({
      abi: AGGREGATE3_ABI,
      functionName: 'aggregate3',
      args: [
        [
          ...sendable.map(({ callData }) => ({
            target: contractAddress as Address,
            allowFailure: true,
            callData,
          })),
        ],
      ],
    });
    const { data: returnData } = await client.call({
      to: MULTICALL3_ADDRESS,
      data,
      ...block,
    });
    if (!returnData || returnData === '0x') {
      return null;
    }
    const decoded = decodeFunctionResult({
      abi: AGGREGATE3_ABI,
      functionName: 'aggregate3',
      data: returnData,
    });
    return decoded.length === sendable.length ? decoded : null;
  } catch {
    return null;
  }
}

async function readSingleGetter(
  client: PublicClient,
  contractAddress: string,
  func: EnhancedContractFunction,
  callData: Hex,
  abi: Abi,
  block: BlockParams,
): Promise<GetterReadOutcome> {
  try {
    if (func.selector !== undefined) {
      const result = await client.call({
        to: contractAddress as Address,
        data: callData,
        ...block,
      });
      return success(result?.data ?? '0x');
    }
    const value = await client.readContract({
      address: contractAddress as Address,
      abi,
      functionName: func.name,
      args: [],
      ...block,
    });
    return success(formatContractResult(value));
  } catch (error) {
    return failure(describeThrownError(error, abi));
  }
}

async function readIndividually(
  client: PublicClient,
  contractAddress: string,
  sendable: readonly SendableGetter[],
  abi: Abi,
  block: BlockParams,
): Promise<{ outcomes: GetterReadOutcome[]; requestCount: number }> {
  const outcomes = Array.from({ length: sendable.length }, () =>
    failure(t('contractInteract.unknownError')),
  );
  let cursor = 0;
  let requestCount = 0;
  const worker = async (): Promise<void> => {
    while (cursor < sendable.length) {
      const position = cursor++;
      requestCount += 1;
      const { func, callData } = sendable[position];
      outcomes[position] = await readSingleGetter(
        client,
        contractAddress,
        func,
        callData,
        abi,
        block,
      );
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(INDIVIDUAL_CONCURRENCY, sendable.length) }, () => worker()),
  );
  return { outcomes, requestCount };
}

const toItems = (
  getters: readonly EnhancedContractFunction[],
  outcomes: readonly (GetterReadOutcome | undefined)[],
): GetterReadItem[] =>
  getters.map((func, index) => ({
    func,
    outcome: outcomes[index] ?? failure(t('contractInteract.unknownError')),
  }));

export async function readAllZeroArgGetters(params: {
  chainId: number;
  contractAddress: string;
  functions: readonly EnhancedContractFunction[];
  abi: Abi;
  blockNumber?: bigint;
}): Promise<ReadAllGettersResult> {
  const { chainId, contractAddress, functions, abi, blockNumber } = params;
  const getters = pickZeroArgGetters(functions);
  if (getters.length === 0) {
    return { mode: 'multicall', items: [], requestCount: 0 };
  }

  const { outcomes, sendable } = prepareGetters(getters, abi);
  if (sendable.length === 0) {
    return { mode: 'multicall', items: toItems(getters, outcomes), requestCount: 0 };
  }

  let client: PublicClient;
  try {
    client = await createRpcClient(chainId);
  } catch (error) {
    const reason = describeThrownError(error, abi);
    return {
      mode: 'multicall',
      items: getters.map((func, index) => ({ func, outcome: outcomes[index] ?? failure(reason) })),
      requestCount: 0,
    };
  }

  const block: BlockParams = blockNumber !== undefined ? { blockNumber } : {};
  const aggregated = await requestAggregate(client, contractAddress, sendable, block);
  if (aggregated !== null) {
    sendable.forEach(({ func, index }, position) => {
      outcomes[index] = decodeGetterResult(func, aggregated[position], abi);
    });
    return { mode: 'multicall', items: toItems(getters, outcomes), requestCount: 1 };
  }

  const individual = await readIndividually(client, contractAddress, sendable, abi, block);
  sendable.forEach(({ index }, position) => {
    outcomes[index] = individual.outcomes[position];
  });
  return {
    mode: 'individual',
    items: toItems(getters, outcomes),
    requestCount: individual.requestCount,
  };
}
