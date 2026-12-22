import type { Address } from 'viem';
import type { ContractSourceBase } from '@/types/contractSource';

export type ContractSource = ContractSourceBase<Address, Date> & {
  creationTxHash?: string;
  creationBlockNumber?: number;
  creator?: string;
};

export type ContractCreationInfo = {
  txHash: string;
  blockNumber: number;
  creator: string;
  timestamp: number;
  gasUsed: bigint;
  gasPrice: bigint;
};
