declare module 'storage-layout-fetcher' {
  export interface Fetcher {
    explorers: Array<{
      type: string;
      client: unknown;
      key?: string;
    }>;
    solcDir: string;
    sources?: Array<{
      type: string;
      client: unknown;
    }>;
    chainId?: number;
  }

  export interface StorageLayout {
    storage: unknown[];
    types: unknown;
  }

  export function create(options?: Partial<Fetcher> & { etherscanApiKey?: string }): Fetcher;
  export function fetchStorageLayout(
    client: Fetcher,
    address: `0x${string}`,
  ): Promise<StorageLayout>;
  export function createDefaultSources(config?: {
    throttle?: unknown;
    retry?: number;
  }): Array<{ type: string; client: unknown }>;
  export function createSourcifyClient(config?: {
    baseUrl?: string;
    throttle?: unknown;
    retry?: number;
  }): { type: string; client: unknown };
  export function createBlockscanClient(config?: {
    baseUrl?: string;
    throttle?: unknown;
    retry?: number;
  }): { type: string; client: unknown };
  export function fetchContractFromSources(
    chainId: number,
    address: string,
    sources: Array<{ type: string; client: unknown }>,
  ): Promise<unknown>;
}

declare module 'evmole' {
  export type ContractInfoOptions = {
    storage?: boolean;
    selectors?: boolean;
    arguments?: boolean;
    stateMutability?: boolean;
  };

  export type ContractFunction = {
    /** 4-byte selector as hex without the 0x prefix, e.g. 'aabbccdd'. */
    selector: string;
    bytecodeOffset?: number;
    /** 'abi' when reached through the selector dispatch table, else 'fallback'. */
    dispatch?: string;
    /** Canonical comma-joined argument types, e.g. 'address,uint256'. */
    arguments?: string;
    stateMutability?: string;
  };

  export type StorageRecord = {
    slot: string;
    offset: number;
    type: string;
    reads?: string[];
    writes?: string[];
  };

  export type ContractInfo = {
    functions?: ContractFunction[];
    storage?: StorageRecord[];
    transientStorage?: StorageRecord[];
  };

  // evmole rejects a missing options object at runtime.
  export function contractInfo(bytecode: string, options: ContractInfoOptions): ContractInfo;
}
