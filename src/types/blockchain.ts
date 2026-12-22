import type { Block as ViemBlock, Transaction as ViemTransaction, Address } from 'viem';

export type BaseEntity = {
  chainId: number;
};

export type Block = ViemBlock &
  BaseEntity & {
    network: string;
    transactionCount: number;
  };

export type Transaction = ViemTransaction &
  BaseEntity & {
    gasUsed?: bigint;
    status?: number;
    timestamp: bigint;
    network: string;
  };

// Wire shape of a block on the SSE block stream and the browser's live-chain feed.
export type LiveBlockPayload = {
  number: string;
  hash: string;
  parentHash: string;
  timestamp: string;
  miner: string;
  transactionCount: number;
  gasUsed: string;
  gasLimit: string;
  baseFeePerGas?: string;
  sizeBytes?: number;
};

export type SearchAddressResult = BaseEntity & {
  address: Address;
  balance: string;
  transactionCount: number;
  isContract: boolean;
  network: string;
  label?: string;
  firstSeenBlock?: number;
  lastSeenBlock?: number;
  totalReceived?: string;
  totalSent?: string;
  updatedAt?: string;
};
