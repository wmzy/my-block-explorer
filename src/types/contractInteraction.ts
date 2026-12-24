import type { AbiParameter } from 'viem';

export type ContractFunction = {
  name: string;
  type: string;
  inputs: readonly ContractFunctionInput[];
  outputs: readonly ContractFunctionOutput[];
  stateMutability: 'pure' | 'view' | 'nonpayable' | 'payable';
  // Real 4-byte selector for guessed (bytecode-inferred) functions, whose
  // placeholder names do not hash to the selector.
  selector?: `0x${string}`;
};

export type ContractFunctionInput = {
  name: string;
  type: string;
  internalType?: string;
  components?: readonly AbiParameter[];
};

export type ContractFunctionOutput = {
  name: string;
  type: string;
  internalType?: string;
};

export type ContractCallResult = {
  success: boolean;
  result?: unknown;
  error?: string;
  gasUsed?: bigint;
  gasLimit?: bigint;
};
