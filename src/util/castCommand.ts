import { encodeFunctionData } from 'viem';
import type { AbiFunction, AbiParameter } from 'viem';
import { errorMessage } from './errorHandler';
import {
  ARRAY_SUFFIX_PATTERN,
  INT_TYPE_PATTERN,
  parseFormArgsForBuild,
  type ParamComponent,
  type ParamDescriptor,
} from './paramParsing';

export type CastableFunction = {
  name: string;
  inputs: readonly ParamDescriptor[];
  stateMutability: 'pure' | 'view' | 'nonpayable' | 'payable';
};

type CastCommand =
  | {
    ok: true;
    mode: 'call' | 'send';
    form: 'signature' | 'calldata';
    command: string;
    calldata: string;
  }
  | {
    ok: false;
    reason: string;
  };

export function buildCastCommand({
  func,
  rawArgs,
  contractAddress,
  rpcUrl,
  valueWei,
  overloadInputCounts,
}: {
  func: CastableFunction;
  rawArgs: readonly (string | null | undefined)[];
  contractAddress: string;
  rpcUrl: string;
  valueWei?: string;
  overloadInputCounts?: readonly number[];
}): CastCommand {
  const parsed = parseFormArgsForBuild(func, rawArgs, overloadInputCounts);
  if (!parsed.ok) return { ok: false, reason: parsed.reason };
  const { values, effectiveInputs } = parsed;

  let calldata: string;
  try {
    calldata = encodeFunctionData({
      abi: [toAbiFunction(func, effectiveInputs)],
      functionName: func.name,
      args: values,
    });
  } catch (error) {
    return { ok: false, reason: `cannot encode calldata: ${errorMessage(error)}` };
  }

  const mode = func.stateMutability === 'view' || func.stateMutability === 'pure' ? 'call' : 'send';
  const useCalldataForm = effectiveInputs.some(input => isCompositeType(input.type));

  const parts = [`cast ${mode}`, contractAddress];
  if (useCalldataForm) {
    parts.push(calldata);
  } else {
    parts.push(`"${canonicalSignature(func.name, effectiveInputs)}"`);
    effectiveInputs.forEach((input, index) => {
      parts.push(formatCastArg(input.type, values[index]));
    });
  }
  if (valueWei !== undefined) {
    parts.push(`--value ${valueWei}`);
  }
  parts.push(`--rpc-url ${rpcUrl}`);
  if (mode === 'send') {
    parts.push('--private-key <ENTER_YOUR_KEY>');
  }

  return {
    ok: true,
    mode,
    form: useCalldataForm ? 'calldata' : 'signature',
    command: parts.join(' '),
    calldata,
  };
}

function isCompositeType(type: string): boolean {
  return type === 'tuple' || ARRAY_SUFFIX_PATTERN.test(type);
}

function canonicalSignature(name: string, inputs: readonly ParamDescriptor[]): string {
  return `${name}(${inputs.map(input => input.type).join(',')})`;
}

function formatCastArg(type: string, value: unknown): string {
  if (type === 'bool') {
    return value === true ? 'true' : 'false';
  }
  if (type === 'address' || INT_TYPE_PATTERN.test(type)) {
    return String(value);
  }
  return shellQuote(String(value));
}

function shellQuote(text: string): string {
  return `'${text.replaceAll('\'', '\'\\\'\'')}'`;
}

export function toAbiFunction(
  func: CastableFunction,
  inputs: readonly ParamDescriptor[],
): AbiFunction {
  return {
    type: 'function',
    name: func.name,
    stateMutability: func.stateMutability,
    inputs: inputs.map(toAbiParameter),
    outputs: [],
  };
}

function toAbiParameter(input: ParamComponent): AbiParameter {
  return input.components === undefined
    ? { name: input.name ?? '', type: input.type }
    : {
        name: input.name ?? '',
        type: input.type,
        components: input.components.map(toAbiParameter),
      };
}
