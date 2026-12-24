import type { DetectedProxySignal } from '@/util/proxyDetection';

export type ProxyType =
  | 'transparent'
  | 'uups'
  | 'beacon'
  | 'minimal'
  | 'zeppelinos'
  | 'gnosis-safe'
  | 'diamond'
  | 'eip1167'
  | 'eip7702'
  | 'unknown';

// Provenance of a verification: a remote verifier, a local mark, or none.
export type VerificationSource =
  | 'sourcify'
  | 'blockscan'
  | 'manual'
  | 'local-compile'
  | 'artifact'
  | 'unknown'
  | 'none';

export type ContractFile = {
  filename: string;
  content: string;
};

// Fields shared by the persisted model (ContractSourceBase<Address, Date>) and the
// browser's wire view (ContractSourceBase<string, string>).
export type ContractSourceBase<Addr = string, Time = string> = {
  chainId: number;
  address: Addr;
  name?: string;
  compilerVersion?: string;
  evmVersion?: string;
  optimizationEnabled?: boolean;
  optimizationRuns?: number;
  sourceCode: string;
  sourceFiles?: ContractFile[];
  abi: string;
  constructorArguments?: string;
  verificationStatus: 'verified' | 'unverified' | 'partial';
  verificationSource: VerificationSource;
  verifiedAt?: Time;
  lastChecked: Time;
  isProxy?: boolean;
  proxyType?: ProxyType;
  implementationAddress?: Addr;
  implementationAddresses?: Addr[];
  /** on-chain proxy signals that disagree about the implementation address */
  conflictingImplementations?: DetectedProxySignal[];
  implementationContract?: ContractSourceBase<Addr, Time>;
};
