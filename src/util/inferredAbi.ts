// Browser-side ABI inference for unverified contracts (evmole WASM) and the
// pure merge with public signature-lookup results. evmole is imported lazily
// so verified contracts never load the WASM module.

import type { Abi, AbiFunction } from 'viem';
import type { SignatureOutcome } from '@/services/signatures';
import { type EnhancedContractFunction, type FunctionSource, isReadFunction } from './contractAbi';

export type InferredFunction = {
  /** 0x-prefixed lowercase 4-byte selector, e.g. '0x70a08231'. */
  selector: `0x${string}`;
  /** Canonical top-level argument types from evmole (may be empty). */
  inputTypes: readonly string[];
  stateMutability: 'pure' | 'view' | 'nonpayable' | 'payable';
};

export type InferredAbiBundle = {
  functions: EnhancedContractFunction[];
  abi: Abi;
  abiJson: string;
  resolvedSelectors: number;
  totalSelectors: number;
};

type ParsedSignature = { name: string; inputTypes: string[] };

type AbiInput = { name: string; type: string; components?: AbiInput[] };

const FUNCTION_NAME = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const SCALAR_TYPE = /^[a-z][a-z0-9]*$/;
const SELECTOR_HEX = /^[0-9a-f]{8}$/;
// Captures every trailing `[N]` / `[]` dimension of a canonical type.
const ARRAY_SUFFIX = /^(.*?)((?:\[\d*\])*)$/;

/** Split evmole's comma-joined canonical argument list at top-level commas. */
export function parseCanonicalTypes(argumentsText: string): string[] {
  const types: string[] = [];
  let current = '';
  let depth = 0;
  for (const char of argumentsText) {
    if (char === '(' || char === '[') depth += 1;
    else if (char === ')' || char === ']') depth -= 1;
    if (char === ',' && depth === 0) {
      types.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  types.push(current.trim());
  return types.filter(type => type !== '');
}

/** Parse a canonical signature like `transfer(address,uint256)` or `f((uint256,address)[])`. */
export function parseCanonicalSignature(
  signature: string,
): { name: string; inputTypes: string[] } | null {
  const text = signature.trim();
  const open = text.indexOf('(');
  if (open < 1 || !text.endsWith(')')) return null;
  const name = text.slice(0, open);
  if (!FUNCTION_NAME.test(name)) return null;
  const inner = text.slice(open + 1, -1);
  let depth = 0;
  for (const char of inner) {
    if (char === '(') depth += 1;
    else if (char === ')') {
      depth -= 1;
      if (depth < 0) return null;
    }
  }
  return depth === 0 ? { name, inputTypes: parseCanonicalTypes(inner) } : null;
}

// evmole reports selectors without the 0x prefix; normalize to `0x` + 8 lowercase hex.
function toSelector(selector: string): `0x${string}` | null {
  const hex = selector.replace(/^0x/, '').toLowerCase();
  return SELECTOR_HEX.test(hex) ? `0x${hex}` : null;
}

function normalizeStateMutability(value: string | undefined): InferredFunction['stateMutability'] {
  switch (value) {
    case 'pure':
    case 'view':
    case 'payable':
      return value;
    default:
      return 'nonpayable';
  }
}

/** Run evmole on runtime bytecode and return normalized inferred functions. */
export async function inferAbiFromBytecode(code: string): Promise<InferredFunction[]> {
  if (!code || code === '0x') return [];
  const { contractInfo } = await import('evmole');
  const info = contractInfo(code, { selectors: true, arguments: true, stateMutability: true });
  const functions: InferredFunction[] = [];
  const seen = new Set<`0x${string}`>();
  for (const entry of info.functions ?? []) {
    if (entry.dispatch !== 'abi') continue;
    const selector = toSelector(entry.selector);
    if (!selector || seen.has(selector)) continue;
    seen.add(selector);
    functions.push({
      selector,
      inputTypes: parseCanonicalTypes(entry.arguments ?? ''),
      stateMutability: normalizeStateMutability(entry.stateMutability),
    });
  }
  return functions;
}

function pickResolvedSignature(
  fn: InferredFunction,
  outcome: SignatureOutcome | undefined,
): ParsedSignature | null {
  if (!outcome || 'unavailable' in outcome || outcome.kind === 'event') return null;
  const candidates: ParsedSignature[] = [];
  for (const signature of outcome.signatures) {
    const parsed = parseCanonicalSignature(signature);
    if (parsed) candidates.push(parsed);
  }
  if (candidates.length === 0) return null;
  const evmoleTypes = fn.inputTypes.join(',');
  return (
    candidates.find(candidate => candidate.inputTypes.join(',') === evmoleTypes) ??
    candidates.find(candidate => candidate.inputTypes.length === fn.inputTypes.length) ??
    candidates[0]
  );
}

function toAbiInputs(types: readonly string[]): AbiInput[] | null {
  const inputs: AbiInput[] = [];
  for (const [index, canonical] of types.entries()) {
    const input = toAbiInput(canonical, `arg${index}`);
    if (!input) return null;
    inputs.push(input);
  }
  return inputs;
}

function toAbiInput(canonical: string, name: string): AbiInput | null {
  const match = ARRAY_SUFFIX.exec(canonical);
  if (match === null) return null;
  const [, base, suffix] = match;
  if (base.startsWith('(')) {
    if (!base.endsWith(')')) return null;
    const components = toAbiInputs(parseCanonicalTypes(base.slice(1, -1)));
    if (!components || components.length === 0) return null;
    return { name, type: `tuple${suffix}`, components };
  }
  return SCALAR_TYPE.test(base) ? { name, type: canonical } : null;
}

/**
 * Merge evmole output with signature-lookup outcomes into guessed ABI entries
 * (outputs are always unknown). Resolved signatures provide names and exact
 * input types; unresolved selectors keep the selector hex as the name.
 */
export function buildInferredAbi(
  functions: readonly InferredFunction[],
  outcomes: Record<string, SignatureOutcome>,
  source: FunctionSource,
): InferredAbiBundle {
  const abi: AbiFunction[] = [];
  const enhanced: EnhancedContractFunction[] = [];
  let resolvedSelectors = 0;
  for (const fn of functions) {
    const resolved = pickResolvedSignature(fn, outcomes[fn.selector]);
    // Resolved types win; when they cannot be expressed as ABI, fall back to evmole's.
    const inputs =
      toAbiInputs((resolved ?? fn).inputTypes) ?? (resolved ? toAbiInputs(fn.inputTypes) : null);
    if (!inputs) continue;
    const name = resolved?.name ?? fn.selector;
    if (resolved) resolvedSelectors += 1;
    abi.push({ type: 'function', name, inputs, outputs: [], stateMutability: fn.stateMutability });
    enhanced.push({
      name,
      type: 'function',
      inputs,
      outputs: [],
      stateMutability: fn.stateMutability,
      interactionType: isReadFunction(fn) ? 'read' : 'write',
      source,
      guessed: true,
      selector: fn.selector,
    });
  }
  return {
    functions: enhanced,
    abi,
    abiJson: JSON.stringify(abi),
    resolvedSelectors,
    totalSelectors: functions.length,
  };
}
