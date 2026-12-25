import type { Abi } from 'viem';

import { ApiError } from '@/util/apiError';
import { HEX_ADDRESS_RE } from '@/util/address';
import { describeRevertData, extractRevertData } from '@/util/txDecode';
import { t } from '@/i18n';

export type ParamComponent = {
  name?: string;
  type: string;
  internalType?: string;
  components?: readonly ParamComponent[];
};

export type ParamDescriptor = ParamComponent & {
  name: string;
};

type ParsedArgs = {
  values: unknown[];
  fieldErrors: string[];
  isValid: boolean;
};

type ParseResult = { value?: unknown; error?: string };

export const ADDRESS_PATTERN = HEX_ADDRESS_RE;
const BOOL_PATTERN = /^(true|false)$/i;
const HEX_PATTERN = /^0x[0-9a-fA-F]*$/;
export const INT_TYPE_PATTERN = /^(u?)int(\d+)?$/;
export const ARRAY_SUFFIX_PATTERN = /^(.*)\[(\d*)\]$/;

function paramLabel(input: ParamDescriptor, index: number): string {
  return input.name !== '' ? input.name : t('contractInteract.arg.label', { index });
}

export function sameNameInputCounts(abi: Abi | undefined, name: string): number[] {
  if (abi === undefined) return [];
  const counts = new Set<number>();
  for (const raw of abi) {
    const item = raw as { name?: string; inputs?: readonly unknown[] };
    if (item.name !== name) continue;
    counts.add(item.inputs?.length ?? 0);
  }
  return [...counts];
}

export function parseFunctionArgs(
  inputs: readonly ParamDescriptor[],
  rawArgs: readonly string[],
  overloadInputCounts?: readonly number[],
): ParsedArgs {
  const trimmed = inputs.map((_, i) => (rawArgs[i] ?? '').trim());
  const lastFilled = trimmed.reduce((last, value, i) => (value !== '' ? i : last), -1);

  const omissionResolvable =
    overloadInputCounts === undefined || overloadInputCounts.includes(lastFilled + 1);

  const fieldErrors: string[] = inputs.map(() => '');
  const values: unknown[] = [];

  for (let i = 0; i < inputs.length; i++) {
    const label = paramLabel(inputs[i], i);
    if (trimmed[i] === '') {
      if (i <= lastFilled || (!omissionResolvable && i === lastFilled + 1)) {
        fieldErrors[i] = t('contractInteract.arg.required', { label });
      }
      continue;
    }
    const result = parseValue(inputs[i], trimmed[i], label);
    if (result.error === undefined) {
      values[i] = result.value;
    } else {
      fieldErrors[i] = result.error;
    }
  }

  return {
    values: values.slice(0, lastFilled + 1),
    fieldErrors,
    isValid: fieldErrors.every(err => err === ''),
  };
}

type ParsedFormArgs =
  | { ok: false; reason: string }
  | { ok: true; values: unknown[]; effectiveInputs: readonly ParamDescriptor[] };

export function parseFormArgsForBuild(
  func: { inputs: readonly ParamDescriptor[] },
  rawArgs: readonly (string | null | undefined)[],
  overloadInputCounts?: readonly number[],
): ParsedFormArgs {
  if (rawArgs.some(arg => arg == null)) {
    return { ok: false, reason: t('contractInteract.arg.missingValue') };
  }
  const args = rawArgs as readonly string[];

  const parsed = parseFunctionArgs(func.inputs, args, overloadInputCounts);
  if (!parsed.isValid) {
    return {
      ok: false,
      reason:
        parsed.fieldErrors.find(err => err !== '') ?? t('contractInteract.arg.invalidArguments'),
    };
  }

  return {
    ok: true,
    values: parsed.values,
    effectiveInputs: func.inputs.slice(0, parsed.values.length),
  };
}

function parseValue(desc: ParamComponent, raw: string, label: string): ParseResult {
  const arrayMatch = ARRAY_SUFFIX_PATTERN.exec(desc.type);
  if (arrayMatch) {
    const elementType = arrayMatch[1];
    if (elementType === '') {
      return {
        error: t('contractInteract.arg.unsupportedArrayType', { label, type: desc.type }),
      };
    }
    const fixedLength = arrayMatch[2] === '' ? undefined : Number(arrayMatch[2]);
    return parseArray(desc, elementType, fixedLength, raw, label);
  }
  if (desc.type === 'tuple') {
    return parseTuple(desc, raw, label);
  }
  const scalar = parseScalar(desc.type, raw);
  return scalar.error === undefined
    ? scalar
    : { error: t('contractInteract.arg.withLabel', { label, error: scalar.error }) };
}

function parseArray(
  desc: ParamComponent,
  elementType: string,
  fixedLength: number | undefined,
  raw: string,
  label: string,
): ParseResult {
  const split = splitList(raw);
  if ('error' in split) {
    return { error: t('contractInteract.arg.withLabel', { label, error: split.error }) };
  }
  if (fixedLength !== undefined && split.elements.length !== fixedLength) {
    return {
      error: t('contractInteract.arg.expectedItems', {
        label,
        count: fixedLength,
        got: split.elements.length,
      }),
    };
  }

  const elementDesc: ParamDescriptor = {
    name: '',
    type: elementType,
    components: desc.components,
  };

  const values: unknown[] = [];
  for (let i = 0; i < split.elements.length; i++) {
    const result = parseValue(elementDesc, split.elements[i], `${label}[${i}]`);
    if (result.error !== undefined) {
      return { error: result.error };
    }
    values.push(result.value);
  }
  return { value: values };
}

function parseTuple(desc: ParamComponent, raw: string, label: string): ParseResult {
  const components = desc.components ?? [];
  const split = splitList(raw);
  if ('error' in split) {
    return { error: t('contractInteract.arg.withLabel', { label, error: split.error }) };
  }
  if (split.elements.length !== components.length) {
    return {
      error: t('contractInteract.arg.expectedTupleValues', {
        label,
        count: components.length,
        got: split.elements.length,
      }),
    };
  }

  const values: unknown[] = [];
  for (let i = 0; i < components.length; i++) {
    const component = components[i];
    const componentLabel = component.name ? `${label}.${component.name}` : `${label}[${i}]`;
    const result = parseValue(component, split.elements[i], componentLabel);
    if (result.error !== undefined) {
      return { error: result.error };
    }
    values.push(result.value);
  }
  return { value: values };
}

function parseScalar(type: string, raw: string): ParseResult {
  if (type === 'address') {
    return ADDRESS_PATTERN.test(raw)
      ? { value: raw }
      : { error: t('contractInteract.form.invalidAddress') };
  }

  if (type === 'bool') {
    if (!BOOL_PATTERN.test(raw)) {
      return { error: t('contractInteract.arg.invalidBool') };
    }
    return { value: raw.toLowerCase() === 'true' };
  }

  if (type === 'string') {
    return { value: raw };
  }

  if (type === 'bytes' || /^bytes\d+$/.test(type)) {
    if (!HEX_PATTERN.test(raw)) {
      return { error: t('contractInteract.arg.invalidHex', { type }) };
    }
    const hex = raw.slice(2);
    if (type === 'bytes') {
      if (hex.length % 2 !== 0) {
        return { error: t('contractInteract.arg.invalidBytesOdd') };
      }
      return { value: raw };
    }
    const expected = Number(type.slice(5)) * 2;
    if (hex.length !== expected) {
      return {
        error: t('contractInteract.arg.invalidHexDigits', { type, expected }),
      };
    }
    return { value: raw };
  }

  const intMatch = INT_TYPE_PATTERN.exec(type);
  if (intMatch) {
    const signed = intMatch[1] !== 'u';
    const bits = intMatch[2] === undefined ? 256 : Number(intMatch[2]);
    let parsed: bigint;
    try {
      parsed = BigInt(raw);
    } catch {
      return { error: t('contractInteract.arg.invalidInteger', { type }) };
    }
    const limit = 1n << BigInt(bits - (signed ? 1 : 0));
    if (parsed >= limit || (signed ? parsed < -limit : parsed < 0n)) {
      return { error: t('contractInteract.arg.outOfRange', { type }) };
    }
    return { value: raw };
  }

  return { value: raw };
}

type SplitResult = { elements: string[] } | { error: string };

function splitList(raw: string): SplitResult {
  let text = raw.trim();
  const open = text[0];
  const close = text[text.length - 1];
  if (open === '[' && close === ']') {
    text = text.slice(1, -1);
  } else if (open === '(' && close === ')') {
    text = text.slice(1, -1);
  } else if (open === '[' || open === '(') {
    return { error: t('contractInteract.arg.malformedMissingClosing') };
  }

  if (text.trim() === '') {
    return { elements: [] };
  }

  const elements: string[] = [];
  let current = '';
  let depth = 0;
  let quote: string | null = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote !== null) {
      if (ch === '\\') {
        current += ch + (text[i + 1] ?? '');
        i++;
        continue;
      }
      if (ch === quote) {
        quote = null;
      }
      current += ch;
      continue;
    }
    if (ch === '"' || ch === '\'') {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '[' || ch === '(') {
      depth++;
    } else if (ch === ']' || ch === ')') {
      depth--;
    } else if (ch === ',' && depth === 0) {
      elements.push(unquote(current));
      current = '';
      continue;
    }
    current += ch;
  }
  if (quote !== null || depth !== 0) {
    return { error: t('contractInteract.arg.malformedUnbalanced') };
  }
  elements.push(unquote(current));
  return { elements };
}

function unquote(element: string): string {
  const trimmed = element.trim();
  if (trimmed.length >= 2) {
    const first = trimmed[0];
    const last = trimmed[trimmed.length - 1];
    if ((first === '"' && last === '"') || (first === '\'' && last === '\'')) {
      return trimmed.slice(1, -1).replace(/\\(['"\\])/g, '$1');
    }
  }
  return trimmed;
}

export function describeRevertedCall(error: unknown, abi?: Abi): string | null {
  if (abi === undefined || abi.length === 0) return null;
  const data = extractRevertData(error);
  if (data === null) return null;
  const description = describeRevertData(data, abi);
  if (description?.kind !== 'custom') return null;
  return t('errors.contractFunctionReverted', {
    name: description.name,
    args: description.argsText,
  });
}

export function describeCallError(error: unknown, abi?: Abi): string {
  const reverted = describeRevertedCall(error, abi);
  if (reverted !== null) return reverted;

  if (error instanceof ApiError) {
    return t('errors.apiError', { status: error.status, message: error.message });
  }
  if (error instanceof TypeError) {
    return t('errors.networkError', { message: error.message });
  }
  if (error instanceof Error) {
    if (/^HTTP request failed/i.test(error.message)) {
      return t('errors.networkError', { message: error.message });
    }
    return error.message;
  }
  if (typeof error === 'string' && error !== '') {
    return error;
  }
  return t('common.unknownError');
}
