import { parseAbiItem, type AbiFunction, type AbiParameter } from 'viem';
import { errorMessage } from '@/util/errorHandler';
import { HEX_ADDRESS_RE } from '@/util/address';
import { ARRAY_SUFFIX_PATTERN } from '@/util/paramParsing';

export class McpArgError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'McpArgError';
  }
}

export function parseFunctionFragment(signature: string): AbiFunction {
  let parsed: unknown;
  try {
    parsed = parseAbiItem(signature.trim());
  } catch (error) {
    throw new McpArgError(
      `Could not parse function signature: ${errorMessage(error)}. ` +
      `Expected human-readable Solidity syntax, e.g. "function balanceOf(address account) view returns (uint256)".`,
    );
  }
  if (
    typeof parsed === 'object' &&
    parsed !== null &&
    'type' in parsed &&
    (parsed as { type: string }).type === 'function' &&
    'inputs' in parsed
  ) {
    return parsed as AbiFunction;
  }
  throw new McpArgError(
    `Signature did not parse to a function fragment (got "${signature}"). ` +
    `Use "function name(type arg, ...) [view] [returns (...)]".`,
  );
}

export function coerceArgs(args: readonly unknown[], fragment: AbiFunction): unknown[] {
  if (args.length !== fragment.inputs.length) {
    throw new McpArgError(
      `${fragment.name} takes ${fragment.inputs.length} argument(s), got ${args.length}.`,
    );
  }
  return args.map((value, index) => coerceArg(value, fragment.inputs[index], `args[${index}]`));
}

function coerceArg(value: unknown, input: AbiParameter, path: string): unknown {
  const type = input.type;
  const arrayMatch = ARRAY_SUFFIX_PATTERN.exec(type);
  if (arrayMatch !== null) {
    const elementType = arrayMatch[1];
    if (!Array.isArray(value)) {
      throw new McpArgError(`${path}: expected a JSON array for type ${type}`);
    }
    if (arrayMatch[2] !== '' && value.length !== Number(arrayMatch[2])) {
      throw new McpArgError(`${path}: type ${type} requires exactly ${arrayMatch[2]} elements, got ${value.length}`);
    }
    return value.map((element, index) =>
      coerceArg(element, { ...input, type: elementType }, `${path}[${index}]`),
    );
  }
  if (elementTypeIsTuple(type)) {
    if (!Array.isArray(value)) {
      throw new McpArgError(`${path}: expected a JSON array (tuple) for type ${type}`);
    }
    const components = (input as { components?: readonly AbiParameter[] }).components ?? [];
    if (components.length !== value.length) {
      throw new McpArgError(
        `${path}: tuple expects ${components.length} components, got ${value.length}`,
      );
    }
    return value.map((component, index) => coerceArg(component, components[index], `${path}[${index}]`));
  }
  return coerceScalar(value, type, path);
}

function elementTypeIsTuple(type: string): boolean {
  return type === 'tuple' || type.startsWith('tuple ');
}

function coerceScalar(value: unknown, type: string, path: string): unknown {
  if (type === 'address') {
    if (typeof value !== 'string' || !HEX_ADDRESS_RE.test(value)) {
      throw new McpArgError(`${path}: expected a 20-byte hex address, got ${preview(value)}`);
    }
    return value;
  }
  if (type === 'bool') {
    if (typeof value === 'boolean') return value;
    if (value === 'true') return true;
    if (value === 'false') return false;
    throw new McpArgError(`${path}: expected true/false, got ${preview(value)}`);
  }
  if (type === 'string') {
    if (typeof value !== 'string') {
      throw new McpArgError(`${path}: expected a string, got ${preview(value)}`);
    }
    return value;
  }
  if (type.startsWith('uint') || type.startsWith('int')) {
    if (typeof value === 'bigint') return value;
    if (typeof value === 'number') {
      if (!Number.isInteger(value)) {
        throw new McpArgError(`${path}: ${value} is not an integer — pass big values as decimal strings to keep precision`);
      }
      if (!Number.isSafeInteger(value)) {
        throw new McpArgError(
          `${path}: ${value} exceeds the exact integer range — pass it as a decimal string to keep precision`,
        );
      }
      return BigInt(value);
    }
    if (typeof value === 'string' && /^(0x[0-9a-fA-F]+|-?\d+)$/.test(value)) {
      return BigInt(value);
    }
    throw new McpArgError(
      `${path}: expected an integer (number, decimal string, or 0x-hex string) for ${type}, got ${preview(value)}`,
    );
  }
  if (type.startsWith('bytes') || type === 'function') {
    if (typeof value !== 'string' || !value.startsWith('0x')) {
      throw new McpArgError(`${path}: expected a 0x-prefixed hex string for ${type}, got ${preview(value)}`);
    }
    return value;
  }
  return value;
}

function preview(value: unknown): string {
  const text = typeof value === 'string' ? `"${value}"` : String(value);
  return text.length > 60 ? `${text.slice(0, 57)}...` : text;
}
