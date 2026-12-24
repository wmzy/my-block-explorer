import { toFunctionSelector } from 'viem';

import type { ContractFunction } from '@/types/contractInteraction';

const SELECTOR_PATTERN = /^0x[0-9a-fA-F]{8}$/;

/** Lowercased `0x`-prefixed 4-byte selector, or null when `selector` is not one. */
export function normalizeFunctionSelector(selector: string): `0x${string}` | null {
  return SELECTOR_PATTERN.test(selector) ? `0x${selector.slice(2).toLowerCase()}` : null;
}

export function getFunctionSelector(func: ContractFunction): `0x${string}` | null {
  // A guessed (bytecode-inferred) function carries its real selector; its
  // placeholder name must never be hashed.
  if (func.selector !== undefined) {
    return normalizeFunctionSelector(func.selector);
  }
  try {
    if (!func.name) {
      return null;
    }
    const signature = buildFunctionSignature(func);
    return toFunctionSelector(signature);
  } catch {
    return null;
  }
}

function buildFunctionSignature(func: Pick<ContractFunction, 'name' | 'inputs'>): string {
  const paramTypes = func.inputs.map(input => input.type).join(',');
  return `functionName(${paramTypes})`.replace('functionName', func.name);
}
