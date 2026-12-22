// The contract-snapshot fields of a persisted address: stored with Date stamps, served
// on the wire with ISO strings.
export type AddressContractSnapshot<Time = Date> = {
  isContract: boolean;
  contractCreationTx?: string;
  contractCreationBlock?: number;
  contractCreator?: string;
  contractName?: string;
  verificationStatus?: 'verified' | 'unverified' | 'partial';
  sourceCodeAvailable?: boolean;
  compilerVersion?: string;
  isProxy?: boolean;
  proxyType?: string;
  implementationAddress?: string;
  firstSeenBlock?: number;
  firstSeenTimestamp?: Time;
};
