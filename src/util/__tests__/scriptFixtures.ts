import type { EnhancedContractFunction } from '@/util/contractAbi';
import type { ContractFunctionInput } from '@/types/contractInteraction';

export type TestFunction = EnhancedContractFunction;

// A contract function fixture for the script builders (cast command / viem script).
export const makeFunc = (
  inputs: ContractFunctionInput[],
  name: string,
  stateMutability: TestFunction['stateMutability'] = 'view',
): TestFunction => ({
  name,
  type: 'function',
  inputs,
  outputs: [],
  stateMutability,
  interactionType: stateMutability === 'view' || stateMutability === 'pure' ? 'read' : 'write',
  source: 'impl',
});
