export type StorageMember = {
  astId: number;
  contract: string;
  label: string;
  offset: number;
  slot: `${number}`;
  type: string;
};

export type InplaceStorageType<L extends string = string, B extends number = number> = {
  encoding: 'inplace';
  label: L;
  numberOfBytes: `${B}`;
};

export type StorageAddress = InplaceStorageType<'address', 20>;
export type StorageContract = InplaceStorageType<`contract ${string}`, 20>;
export type StorageBool = InplaceStorageType<'bool', 1>;
export type StorageUint = InplaceStorageType<`uint${number}`, number>;
export type StorageInt = InplaceStorageType<`int${number}`, number>;
export type StorageBytesN = InplaceStorageType<`bytes${number}`, number>;
export type StorageEnum = InplaceStorageType<`enum ${string}`, 1>;

export type StorageOpaque = InplaceStorageType<string, number>;

export type StorageArray = InplaceStorageType<`${string}[${number}]`, number> & {
  base: string;
};

export type StorageDynamicArray = {
  base: string;
  encoding: 'dynamic_array';
  label: `${string}[]`;
  numberOfBytes: '32';
};

export type StorageBytes = {
  encoding: 'bytes';
  label: 'bytes';
  numberOfBytes: '32';
};

export type StorageString = {
  encoding: 'bytes';
  label: 'string';
  numberOfBytes: '32';
};

export type StorageStruct = InplaceStorageType<`struct ${string}`, number> & {
  members: StorageMember[];
};

export type StorageMapping = {
  encoding: 'mapping';
  key: string;
  value: string;
  label: string;
  numberOfBytes: '32';
};

export type StorageType =
  | StorageAddress
  | StorageContract
  | StorageBool
  | StorageArray
  | StorageDynamicArray
  | StorageBytes
  | StorageString
  | StorageStruct
  | StorageMapping
  | StorageUint
  | StorageInt
  | StorageBytesN
  | StorageEnum
  | StorageOpaque;

export type TypesMap = Record<string, StorageType>;

export type StorageLayout = {
  storage: StorageMember[];
  types: TypesMap | null;
};

export type StorageLayoutResponse = {
  found: boolean;
  layout?: StorageLayout;
  source?: 'etherscan' | 'sourcify' | 'fetcher' | 'evmole';
  error?: string;
  lookupFailed?: boolean;
};
