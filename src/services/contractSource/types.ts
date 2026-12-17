import type { Address } from 'viem';

// Record types shared by the contract-source modules and the service
// (re-exported from services/ContractSourceService.ts).

export type ProxyType =
  | 'transparent'
  | 'uups'
  | 'beacon'
  | 'minimal'
  | 'zeppelinos'
  | 'gnosis-safe'
  | 'diamond'
  | 'eip1167'
  | 'unknown';

export type ContractFile = {
  filename: string;
  content: string;
};

export type ContractSource = {
  chainId: number;
  address: Address;
  name?: string;
  compilerVersion?: string;
  // EVM target version from the compile settings (e.g. 'shanghai');
  // persisted in contract_sources.evm_version, read back on cache hits.
  evmVersion?: string;
  optimizationEnabled?: boolean;
  optimizationRuns?: number;
  sourceCode: string;
  sourceFiles?: ContractFile[];
  abi: string;
  constructorArguments?: string;
  verificationStatus: 'verified' | 'unverified' | 'partial';
  // Mirrors the frontend union: 'sourcify' and 'blockscan' are the two
  // remote verifiers (the latter is the vscode.blockscan.com source
  // cache); 'manual' marks locally-pasted trust, 'local-compile' a real
  // local recompile match (CompileVerifyService), 'unknown'/'none' missing
  // provenance.
  verificationSource: 'sourcify' | 'blockscan' | 'manual' | 'local-compile' | 'unknown' | 'none';
  verifiedAt?: Date;
  lastChecked: Date;
  isProxy?: boolean;
  proxyType?: ProxyType;
  implementationAddress?: Address;
  // Full facet list for multi-implementation proxies (EIP-2535 diamonds).
  // Persisted as a JSON array in contract_sources.implementation_addresses,
  // so cache hits read the facet list back instead of degrading a diamond
  // to its facet[0]; rows written before the column existed read as
  // undefined until the next refetch repopulates them.
  implementationAddresses?: Address[];
  implementationContract?: ContractSource;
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
