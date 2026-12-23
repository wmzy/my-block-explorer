import {
  decodeAbiParameters,
  toFunctionSelector,
  type Abi,
  type AbiFunction,
  type AbiParameter,
  type Hex,
} from 'viem';
import type { CallTraceNode } from './traceFormat';
import { describeRevertData, formatArgValue, formatRevertDescription } from './txDecode';

export type TraceAbiKind = 'verified' | 'implementation' | 'custom';

export type TraceAbiCandidate = { abi: Abi; kind: TraceAbiKind; label: string };

export type TraceAbiLookup = (
  addressLower: string,
) => readonly TraceAbiCandidate[] | null | undefined;

/** `address` is lowercase; `selectors` are unique lowercase `0x` + 8 hex. */
export type TraceAbiTarget = { address: string; selectors: string[] };

export type DecodedArgLeaf = {
  path: string;
  type: string;
  value: string;
  childIndex: number | null;
};

export type DecodedFrameCall = {
  abiKind: TraceAbiKind;
  abiLabel: string;
  functionName: string;
  args: DecodedArgLeaf[];
  outputs: DecodedArgLeaf[] | null;
};

export type DecodedRevert = { abiLabel: string | null; text: string };

export type DecodedTraceNode = {
  frame: CallTraceNode;
  calls: DecodedFrameCall[];
  revert: DecodedRevert | null;
  children: DecodedTraceNode[];
};

/** Frames that carry code, not a function call: never decoded, never paired. */
export const TRACE_CREATE_TYPES: ReadonlySet<string> = new Set([
  'CREATE',
  'CREATE2',
  'SELFDESTRUCT',
]);

const SELECTOR_RE = /^0x[0-9a-f]{8}$/;
const ZERO_ADDRESS_RE = /^0x0{40}$/i;
const HEX_RE = /^0x[0-9a-fA-F]*$/;
const ARRAY_SUFFIX_RE = /\[\d*\]$/;
const TRACE_ABI_KINDS: ReadonlySet<string> = new Set<TraceAbiKind>([
  'verified',
  'implementation',
  'custom',
]);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const validFunctions = (abi: unknown): AbiFunction[] => {
  if (!Array.isArray(abi)) return [];
  const items: unknown[] = abi;
  return items.filter(
    (item): item is AbiFunction =>
      isRecord(item) && item.type === 'function' && Array.isArray(item.inputs),
  );
};

const isCandidate = (value: unknown): value is TraceAbiCandidate =>
  isRecord(value) &&
  Array.isArray(value.abi) &&
  typeof value.label === 'string' &&
  typeof value.kind === 'string' &&
  TRACE_ABI_KINDS.has(value.kind);

const itemSelector = (item: AbiFunction): string | null => {
  try {
    return toFunctionSelector(item).toLowerCase();
  } catch {
    return null;
  }
};

export function abiHasFunctionSelector(abi: Abi, selector: string): boolean {
  const wanted = selector.toLowerCase();
  return validFunctions(abi).some(item => itemSelector(item) === wanted);
}

export function collectTraceAbiTargets(root: CallTraceNode): TraceAbiTarget[] {
  const targets: TraceAbiTarget[] = [];
  const byAddress = new Map<string, TraceAbiTarget>();
  const visit = (node: CallTraceNode): void => {
    const selector = node.selector === null ? null : node.selector.toLowerCase();
    if (
      node.to !== null &&
      selector !== null &&
      SELECTOR_RE.test(selector) &&
      !TRACE_CREATE_TYPES.has(node.type) &&
      !ZERO_ADDRESS_RE.test(node.to)
    ) {
      const addressLower = node.to.toLowerCase();
      let target = byAddress.get(addressLower);
      if (target === undefined) {
        target = { address: addressLower, selectors: [] };
        byAddress.set(addressLower, target);
        targets.push(target);
      }
      if (!target.selectors.includes(selector)) target.selectors.push(selector);
    }
    node.calls.forEach(visit);
  };
  visit(root);
  return targets;
}

export function decodeTrace(root: CallTraceNode, lookup: TraceAbiLookup): DecodedTraceNode {
  const candidatesOf = (node: CallTraceNode): readonly TraceAbiCandidate[] => {
    if (node.to === null || TRACE_CREATE_TYPES.has(node.type)) return [];
    try {
      const found: unknown = lookup(node.to.toLowerCase());
      return Array.isArray(found) ? found.filter(isCandidate) : [];
    } catch {
      return [];
    }
  };
  const decodeNode = (node: CallTraceNode): DecodedTraceNode => {
    const candidates = candidatesOf(node);
    return {
      frame: node,
      calls: decodeCalls(node, candidates),
      revert: decodeRevert(node, candidates),
      children: node.calls.map(decodeNode),
    };
  };
  return decodeNode(root);
}

const argSignature = (args: readonly DecodedArgLeaf[]): string =>
  JSON.stringify(args.map(arg => [arg.path, arg.value]));

const decodeCalls = (
  node: CallTraceNode,
  candidates: readonly TraceAbiCandidate[],
): DecodedFrameCall[] => {
  if (node.selector === null || typeof node.input !== 'string' || node.input.length < 10) {
    return [];
  }
  const selector = node.selector.toLowerCase();
  const kept: DecodedFrameCall[] = [];
  for (const candidate of candidates) {
    for (const item of validFunctions(candidate.abi)) {
      if (itemSelector(item) !== selector) continue;
      const call = decodeFrameCall(node, candidate, item);
      if (call === null) continue;
      // Two candidates reading this frame identically are one reading; anything
      // else (a selector collision, renamed params) stays visible side by side.
      const duplicate = kept.some(
        existing =>
          existing.functionName === call.functionName &&
          argSignature(existing.args) === argSignature(call.args),
      );
      if (!duplicate) kept.push(call);
    }
  }
  return kept;
};

const decodeFrameCall = (
  node: CallTraceNode,
  candidate: TraceAbiCandidate,
  item: AbiFunction,
): DecodedFrameCall | null => {
  try {
    // viem's hexToBytes always drops the first two characters, so the payload
    // must keep its `0x` prefix (same convention as describeRevertData).
    const data: Hex = `0x${node.input?.slice(10) ?? ''}`;
    const values = decodeAbiParameters(item.inputs, data);
    const args = pairNestedCalls(
      flattenParams(item.inputs, values, argPaths(item.inputs)),
      node.calls,
    );
    return {
      abiKind: candidate.kind,
      abiLabel: candidate.label,
      functionName: item.name,
      args,
      outputs: decodeOutputs(node, item),
    };
  } catch {
    return null;
  }
};

const nonEmptyName = (name: string | undefined): string | undefined =>
  name === undefined || name === '' ? undefined : name;

const argPaths = (params: readonly AbiParameter[]): string[] =>
  params.map((param, index) => nonEmptyName(param.name) ?? `arg${index}`);

const outputPaths = (outputs: readonly AbiParameter[]): string[] =>
  outputs.map(
    (output, index) =>
      nonEmptyName(output.name) ?? (outputs.length === 1 ? 'return' : `return[${index}]`),
  );

/**
 * Flattens decoded values into one leaf per terminal parameter. Arrays become
 * `parent[i]`, tuple components `parent.<name || index>`; `paths[i]` names the
 * top-level parameter `i`.
 */
const flattenParams = (
  params: readonly AbiParameter[],
  values: readonly unknown[],
  paths: readonly string[],
): DecodedArgLeaf[] => {
  const leaves: DecodedArgLeaf[] = [];
  params.forEach((param, index) => flattenParam(param, values[index], paths[index] ?? '', leaves));
  return leaves;
};

const componentValue = (tuple: unknown, component: AbiParameter): unknown =>
  isRecord(tuple) ? tuple[component.name ?? ''] : undefined;

const flattenParam = (
  param: AbiParameter,
  value: unknown,
  path: string,
  leaves: DecodedArgLeaf[],
): void => {
  const tupleParam = param as AbiParameter & { components?: readonly AbiParameter[] };
  const components: readonly AbiParameter[] = Array.isArray(tupleParam.components)
    ? tupleParam.components
    : [];
  if (ARRAY_SUFFIX_RE.test(param.type)) {
    if (!Array.isArray(value)) throw new TypeError(`expected array at ${path}`);
    const elementType = param.type.replace(ARRAY_SUFFIX_RE, '');
    value.forEach((entry, index) =>
      flattenParam({ ...param, type: elementType }, entry, `${path}[${index}]`, leaves),
    );
    return;
  }
  if (components.length > 0) {
    // viem returns named tuples as objects and tuples with unnamed members as arrays.
    components.forEach((component, index) => {
      const entry = Array.isArray(value) ? value[index] : componentValue(value, component);
      if (entry === undefined) return;
      flattenParam(component, entry, `${path}.${component.name ?? index}`, leaves);
    });
    return;
  }
  leaves.push({ path, type: param.type, value: formatArgValue(value), childIndex: null });
};

/**
 * One level of nesting: a `bytes` argument equal to a direct child frame's
 * calldata points at that child (`→ call #k`). Identical child inputs are
 * consumed in order.
 */
const pairNestedCalls = (
  leaves: readonly DecodedArgLeaf[],
  calls: readonly CallTraceNode[],
): DecodedArgLeaf[] => {
  const used = new Set<number>();
  return leaves.map(leaf => {
    if (leaf.type !== 'bytes' || leaf.value === '0x' || !HEX_RE.test(leaf.value)) return leaf;
    const wanted = leaf.value.toLowerCase();
    const childIndex = calls.findIndex(
      (child, index) =>
        !used.has(index) &&
        !TRACE_CREATE_TYPES.has(child.type) &&
        child.input !== null &&
        child.input !== '0x' &&
        child.input.toLowerCase() === wanted,
    );
    if (childIndex < 0) return leaf;
    used.add(childIndex);
    return { ...leaf, childIndex };
  });
};

const decodeOutputs = (node: CallTraceNode, item: AbiFunction): DecodedArgLeaf[] | null => {
  const output = node.output;
  if (node.error !== null || node.revertReason !== null) return null;
  if (typeof output !== 'string' || output === '0x' || !HEX_RE.test(output)) return null;
  const outputs = item.outputs;
  if (!Array.isArray(outputs) || outputs.length === 0) return null;
  try {
    const values = decodeAbiParameters(outputs, output as Hex);
    return flattenParams(outputs, values, outputPaths(outputs));
  } catch {
    return null;
  }
};

const decodeRevert = (
  node: CallTraceNode,
  candidates: readonly TraceAbiCandidate[],
): DecodedRevert | null => {
  const output = node.output;
  if (typeof output !== 'string' || output.length < 10 || !HEX_RE.test(output)) return null;
  if (node.error === null && node.revertReason === null) return null;
  for (const candidate of candidates) {
    try {
      const description = describeRevertData(output, candidate.abi);
      if (description !== null && description.kind !== 'unknown') {
        return { abiLabel: candidate.label, text: formatRevertDescription(description) };
      }
    } catch {
      // Malformed ABI — the next candidate (or the built-in decoders) gets a turn.
    }
  }
  const builtin = describeRevertData(output);
  if (builtin !== null && (builtin.kind === 'string' || builtin.kind === 'panic')) {
    return { abiLabel: null, text: formatRevertDescription(builtin) };
  }
  return null;
};
