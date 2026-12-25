import { encodeAbiParameters, encodeFunctionData } from 'viem';
import type { AbiFunction, AbiParameter } from 'viem';
import { errorMessage } from './errorHandler';
import { t } from '@/i18n';
import { normalizeFunctionSelector } from './functionSelector';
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
  // Real 4-byte selector of a guessed (bytecode-inferred) function, whose
  // placeholder name does not hash to it.
  selector?: string;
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

type GuessedSelector = { ok: true; selector: `0x${string}` } | { ok: false; reason: string };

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
  const guessed = resolveGuessedSelector(func);
  if (guessed !== undefined && !guessed.ok) return guessed;
  const parsed = parseFormArgsForBuild(func, rawArgs, overloadInputCounts);
  if (!parsed.ok) return { ok: false, reason: parsed.reason };
  const { values, effectiveInputs } = parsed;

  let calldata: string;
  try {
    calldata =
      guessed === undefined
        ? encodeFunctionData({
            abi: [toAbiFunction(func, effectiveInputs)],
            functionName: func.name,
            args: values,
          })
        : encodeSelectorCalldata(guessed.selector, effectiveInputs, values);
  } catch (error) {
    return {
      ok: false,
      reason: t('contractInteract.arg.cannotEncodeCalldata', { message: errorMessage(error) }),
    };
  }

  const mode = func.stateMutability === 'view' || func.stateMutability === 'pure' ? 'call' : 'send';
  const useCalldataForm =
    guessed !== undefined || effectiveInputs.some(input => isCompositeType(input.type));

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

/**
 * Selector of a selector-carrying (guessed) function: undefined when the
 * function is encoded by signature, `ok: false` when the selector is malformed.
 */
export function resolveGuessedSelector(func: Pick<CastableFunction, 'selector'>):
  | GuessedSelector
  | undefined {
  if (func.selector === undefined) return undefined;
  const selector = normalizeFunctionSelector(func.selector);
  return selector === null
    ? { ok: false, reason: t('contractInteract.arg.invalidSelector') }
    : { ok: true, selector };
}

/** Validated selector + ABI-encoded args. Throws when the args cannot be encoded. */
export function encodeSelectorCalldata(
  selector: `0x${string}`,
  inputs: readonly ParamComponent[],
  args: readonly unknown[],
): `0x${string}` {
  return `${selector}${encodeAbiParameters(inputs.map(toAbiParameter), args).slice(2)}`;
}
