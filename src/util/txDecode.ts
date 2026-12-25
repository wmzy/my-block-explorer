import {
  decodeAbiParameters,
  decodeErrorResult,
  decodeFunctionData,
  getAddress,
  type Abi,
  type AbiParameter,
  type Hex,
} from 'viem';
import { HEX_ADDRESS_RE } from './address';
import { bigintJsonReplacer } from './jsonReplacer';
import { t } from '@/i18n';

type DecodedFunctionCall = {
  functionName: string;
  args: readonly unknown[];
};

const ERROR_STRING_SELECTOR = '0x08c379a0';
const PANIC_SELECTOR = '0x4e487b71';

const PANIC_KEYS: Record<
  string,
  | 'errors.panic.generic'
  | 'errors.panic.assertFailed'
  | 'errors.panic.overflow'
  | 'errors.panic.divideByZero'
  | 'errors.panic.invalidEnum'
  | 'errors.panic.corruptStorage'
  | 'errors.panic.popEmpty'
  | 'errors.panic.indexOutOfRange'
  | 'errors.panic.memoryOverflow'
  | 'errors.panic.uninitializedPointer'
> = {
  '0x00': 'errors.panic.generic',
  '0x01': 'errors.panic.assertFailed',
  '0x11': 'errors.panic.overflow',
  '0x12': 'errors.panic.divideByZero',
  '0x21': 'errors.panic.invalidEnum',
  '0x22': 'errors.panic.corruptStorage',
  '0x31': 'errors.panic.popEmpty',
  '0x32': 'errors.panic.indexOutOfRange',
  '0x41': 'errors.panic.memoryOverflow',
  '0x51': 'errors.panic.uninitializedPointer',
};

export function selectorOf(inputData: string | undefined): Hex | null {
  if (typeof inputData !== 'string' || inputData.length < 10) return null;
  const selector = inputData.slice(0, 10).toLowerCase();
  return /^0x[0-9a-f]{8}$/.test(selector) ? (selector as Hex) : null;
}

export function decodeFunctionCall(inputData: string, abi: Abi): DecodedFunctionCall | null {
  try {
    const { functionName, args } = decodeFunctionData({ abi, data: inputData as Hex });
    return { functionName, args: args ?? [] };
  } catch {
    return null;
  }
}

export type RevertDescription =
  | { kind: 'string'; message: string }
  | { kind: 'panic'; code: bigint; description: string }
  | { kind: 'custom'; name: string; argsText: string }
  | { kind: 'unknown'; selector: string; data: string };

export function describeRevertData(data: string, abi?: Abi): RevertDescription | null {
  if (typeof data !== 'string' || !data.startsWith('0x') || data.length < 10) return null;
  const selector = data.slice(0, 10).toLowerCase();

  if (selector === ERROR_STRING_SELECTOR) {
    try {
      const [message] = decodeAbiParameters(
        [{ type: 'string' }] as readonly AbiParameter[],
        `0x${data.slice(10)}`,
      );
      if (typeof message === 'string') return { kind: 'string', message };
    } catch {
      // Truncated/corrupt Error(string) payload — fall through to unknown.
    }
  } else if (selector === PANIC_SELECTOR) {
    try {
      const [code] = decodeAbiParameters(
        [{ type: 'uint256' }] as readonly AbiParameter[],
        `0x${data.slice(10)}`,
      );
      if (typeof code === 'bigint')
        return { kind: 'panic', code, description: panicDescription(code) };
    } catch {
      // Truncated/corrupt Panic(uint256) payload — fall through to unknown.
    }
  } else if (abi !== undefined && abi.length > 0) {
    try {
      const { errorName, args } = decodeErrorResult({ abi, data: data as Hex });
      return { kind: 'custom', name: errorName, argsText: formatErrorArgs(args) };
    } catch {
      // Selector matches no error in the ABI (or the payload is truncated)
      // — fall through to unknown.
    }
  }

  return { kind: 'unknown', selector, data };
}

function panicDescription(code: bigint): string {
  const codeHex = `0x${code.toString(16).padStart(2, '0')}`;
  const key = PANIC_KEYS[codeHex];
  return key === undefined ? t('errors.panic.unknown') : t(key);
}

export function formatRevertDescription(description: RevertDescription): string {
  switch (description.kind) {
    case 'string':
      return description.message;
    case 'panic': {
      const codeHex = `0x${description.code.toString(16).padStart(2, '0')}`;
      return `Panic ${codeHex}: ${description.description}`;
    }
    case 'custom':
      return description.argsText !== ''
        ? `${description.name}(${description.argsText})`
        : description.name;
    case 'unknown':
      return description.data;
  }
}

const THIN_SPACE = '\u2009';
const groupDecimal = (value: bigint): string =>
  value.toString().replace(/\B(?=(\d{3})+(?!\d))/g, THIN_SPACE);

const MAX_RAW_HEX_DISPLAY = 20;
const truncateHex = (value: string): string =>
  value.length <= MAX_RAW_HEX_DISPLAY ? value : `${value.slice(0, 10)}…${value.slice(-8)}`;

function formatErrorArg(value: unknown): string {
  if (typeof value === 'bigint') return groupDecimal(value);
  if (typeof value === 'boolean' || typeof value === 'number') return String(value);
  if (typeof value === 'string') {
    if (HEX_ADDRESS_RE.test(value)) {
      try {
        return getAddress(value);
      } catch {
        return value;
      }
    }
    if (/^0x[0-9a-fA-F]+$/.test(value)) return truncateHex(value);
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(formatErrorArg).join(', ')}]`;
  if (typeof value === 'object' && value !== null) {
    return `{${Object.entries(value)
      .map(([key, entry]) => `${JSON.stringify(key)}:${formatErrorArg(entry)}`)
      .join(',')}}`;
  }
  return String(value);
}

function formatErrorArgs(args: unknown): string {
  if (args === null || args === undefined) return '';
  if (Array.isArray(args)) return args.map(formatErrorArg).join(', ');
  if (typeof args === 'object') {
    return Object.values(args as Record<string, unknown>)
      .map(formatErrorArg)
      .join(', ');
  }
  return formatErrorArg(args);
}

export function extractRevertData(error: unknown): string | null {
  let current: unknown = error;
  for (let depth = 0; typeof current === 'object' && current !== null && depth < 6; depth++) {
    const data = (current as { data?: unknown }).data;
    if (typeof data === 'string' && data.startsWith('0x') && data.length >= 10) return data;
    current = (current as { cause?: unknown }).cause;
  }
  return null;
}

export function formatArgValue(value: unknown): string {
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'string') {
    return /^0x[0-9a-fA-F]*$/.test(value) ? value : JSON.stringify(value);
  }
  if (typeof value === 'object' && value !== null) {
    try {
      return JSON.stringify(value, bigintJsonReplacer);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

export function formatCallArgs(args: readonly unknown[]): string {
  return args.map(formatArgValue).join(', ');
}
