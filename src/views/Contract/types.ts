import type { AbiParameter } from 'viem';
import type { ContractSourceBase } from '@/types/contractSource';
import type { ContractFunction } from '@/types/contractInteraction';

export type ContractSource = ContractSourceBase<string, string>;

export type ContractCreationInfo = {
  txHash: string;
  blockNumber: number;
  creator: string;
  timestamp: number;
  gasUsed: string;
  gasPrice: string;
};

export type ContractEvent = {
  name: string;
  inputs: AbiParameter[];
  signature: string;
};

export type ContractABI = {
  abi: string;
  functions: ContractFunction[];
  events: ContractEvent[];
  errors: AbiParameter[];
  verificationStatus: string;
};

export function argsKey(rawArgs: readonly string[]): string {
  return JSON.stringify(rawArgs.map(arg => arg.trim()));
}
