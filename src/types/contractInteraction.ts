import type { AbiParameter } from 'viem';

export type ContractFunction = {
  name: string;
  type: string;
  inputs: readonly ContractFunctionInput[];
  outputs: readonly ContractFunctionOutput[];
  stateMutability: 'pure' | 'view' | 'nonpayable' | 'payable';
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
