import type { Abi } from 'viem';
import type { ContractFunction } from '@/types/contractInteraction';

export type FunctionSource = 'proxy' | 'impl';

export type EnhancedContractFunction = ContractFunction & {
  interactionType: 'read' | 'write';
  source: FunctionSource;
  // True when the ABI entry was inferred from bytecode (unverified contract),
  // not read from a verified or user-pasted ABI.
  guessed?: boolean;
};

export const isReadFunction = (func: Pick<ContractFunction, 'stateMutability'>): boolean =>
  func.stateMutability === 'view' || func.stateMutability === 'pure';

// ABI JSON → its function entries (absent names become ''). An unparseable ABI yields none.
export function parseAbiFunctions(abiJson: string | undefined): ContractFunction[] {
  if (!abiJson) {
    return [];
  }
  try {
    const parsed = JSON.parse(abiJson) as Abi;
    return parsed.flatMap(item => {
      if (item.type !== 'function') {
        return [];
      }
      return [
        {
          name: item.name,
          type: item.type,
          inputs: (item.inputs ?? []).map(input => ({ ...input, name: input.name ?? '' })),
          outputs: (item.outputs ?? []).map(output => ({ ...output, name: output.name ?? '' })),
          stateMutability: item.stateMutability,
        },
      ];
    });
  } catch (error) {
    console.error('Failed to parse ABI:', error);
    return [];
  }
}

export function functionSignature(func: {
  name: string;
  inputs?: readonly { type: string; name?: string }[];
}): string {
  return `${func.name}(${(func.inputs ?? []).map(i => i.type).join(',')})`;
}

const toEnhancedFunction = (
  func: ContractFunction,
  source: FunctionSource,
): EnhancedContractFunction => ({
  ...func,
  interactionType: isReadFunction(func) ? 'read' : 'write',
  source,
});

// Implementation functions first, then the proxy's own functions whose signature
// the implementation does not declare.
export function parseContractFunctionsUnified(
  proxyABI: string | undefined,
  implABI: string | undefined,
): EnhancedContractFunction[] {
  const functions = parseAbiFunctions(implABI ?? proxyABI).map(func =>
    toEnhancedFunction(func, 'impl'),
  );

  const implSignatures = new Set(functions.map(functionSignature));

  if (proxyABI && implABI && proxyABI !== implABI) {
    for (const func of parseAbiFunctions(proxyABI)) {
      if (!implSignatures.has(functionSignature(func))) {
        functions.push(toEnhancedFunction(func, 'proxy'));
      }
    }
  }

  return functions;
}
