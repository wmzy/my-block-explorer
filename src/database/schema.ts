import { sql } from 'drizzle-orm';
import {
  integer,
  varchar,
  text,
  boolean,
  address,
  txHash,
  blockHash,
  hash32,
  hexData,
  txType,
  txStatus,
  timestamp,
  datetime,
  bignum,
  uint256,
  duckdbTable,
  primaryKey,
  unique,
} from './db-types';

const timestampColumns = {
  createdAt: datetime().default(sql`now()`),
  updatedAt: datetime().default(sql`now()`),
} as const;

const chainColumns = {
  chainId: integer().notNull(),
} as const;

const addressColumns = {
  address: address().notNull(),
} as const;

const chainAddressColumns = {
  ...chainColumns,
  ...addressColumns,
} as const;

export const userRpcConfigs = duckdbTable('user_rpc_configs', {
  chainId: integer().primaryKey(),
  name: varchar({ length: 255 }),
  url: varchar({ length: 500 }),
  supportsHistory: boolean(),
  maxEventRange: integer(),

  ...timestampColumns,
});

export const addressIndexSources = duckdbTable('address_index_sources', {
  chainId: integer().primaryKey(),
  baseUrl: varchar({ length: 500 }).notNull(),
  host: varchar({ length: 255 }).notNull(),

  ...timestampColumns,
});

export type AddressIndexSourceRecord = typeof addressIndexSources.$inferSelect;
export type NewAddressIndexSource = typeof addressIndexSources.$inferInsert;

export const customChains = duckdbTable('custom_chains', {
  chainId: integer().primaryKey(),
  name: varchar({ length: 255 }).notNull(),
  symbol: varchar({ length: 64 }).notNull(),
  rpcUrl: varchar({ length: 500 }).notNull(),
  decimals: integer().default(18),

  ...timestampColumns,
});

export const blocks = duckdbTable(
  'blocks',
  {
    ...chainColumns,
    number: bignum().notNull(),
    hash: blockHash().notNull(),
    parentHash: blockHash(),
    timestamp: timestamp(),
    miner: address(),
    gasLimit: bignum(),
    gasUsed: bignum(),
    baseFeePerGas: bignum(),
    transactionCount: integer(),
    sizeBytes: integer(),
    difficulty: uint256(),
    totalDifficulty: uint256(),
    extraData: hexData(),
    logsBloom: hexData(),
    stateRoot: hash32(),
    transactionsRoot: hash32(),
    receiptsRoot: hash32(),
    indexedAt: datetime().default(sql`now()`),
  },
  table => [
    primaryKey({ columns: [table.chainId, table.number] }),
    unique().on(table.chainId, table.hash),
  ],
);

export const transactions = duckdbTable(
  'transactions',
  {
    ...chainColumns,
    hash: txHash().notNull(),
    blockNumber: bignum(),
    transactionIndex: integer(),
    fromAddress: address(),
    toAddress: address(),
    value: bignum(),
    gasLimit: bignum(),
    gasPrice: bignum(),
    maxFeePerGas: bignum(),
    maxPriorityFeePerGas: bignum(),
    gasUsed: bignum(),
    effectiveGasPrice: bignum(),
    status: txStatus(),
    type: txType().default(0),
    nonce: bignum(),
    inputData: hexData(),
    logsCount: integer().default(0),
    contractAddress: address(),
    cumulativeGasUsed: bignum(),
    timestamp: timestamp(),
    indexedAt: datetime().default(sql`now()`),
  },
  table => [
    primaryKey({ columns: [table.chainId, table.hash] }),
    unique().on(table.chainId, table.blockNumber, table.transactionIndex),
  ],
);

export const indexedAddresses = duckdbTable(
  'indexed_addresses',
  {
    ...chainAddressColumns,
    type: varchar({ length: 20 }).notNull(),
    firstSeen: timestamp(),
    indexedAt: datetime().default(sql`now()`),
  },
  table => [
    primaryKey({ columns: [table.chainId, table.address] }),
  ],
);

export const contractSources = duckdbTable(
  'contract_sources',
  {
    ...chainAddressColumns,
    sourceCode: text(),
    sourceFiles: text(),
    sourceMap: text(),
    abi: text(),
    contractName: varchar({ length: 255 }),
    compilerVersion: varchar({ length: 50 }),
    optimizationUsed: boolean(),
    runs: integer(),
    constructorArguments: hexData(),
    evmVersion: varchar({ length: 50 }),
    proxy: varchar({ length: 50 }),
    implementation: address(),
    implementationAddresses: text(),
    conflictingImplementations: text(),
    isVerified: boolean().default(false),
    verificationSource: varchar({ length: 50 }),
    verificationDate: datetime().default(sql`now()`),
    lastUpdated: datetime().default(sql`now()`),
  },
  table => [
    primaryKey({ columns: [table.chainId, table.address] }),
  ],
);

export const contractCreationInfo = duckdbTable(
  'contract_creation_info',
  {
    ...chainAddressColumns,
    creationTxHash: txHash(),
    creationBlockNumber: bignum(),
    creationTimestamp: timestamp(),
    creatorAddress: address(),
    factoryAddress: address(),
    creationMethod: varchar({ length: 50 }),
    lastUpdated: datetime().default(sql`now()`),
  },
  table => [
    primaryKey({ columns: [table.chainId, table.address] }),
  ],
);

export const indexingRanges = duckdbTable(
  'indexing_ranges',
  {
    ...chainColumns,
    address: address().notNull(),
    rangeId: integer().notNull(),
    fromBlock: bignum().notNull(),
    toBlock: bignum().notNull(),
    direction: varchar({ length: 10 }).notNull().default('forward'),
    currentBlock: bignum(),
    status: varchar({ length: 20 }).notNull().default('pending'),
    totalEventsIndexed: integer().default(0),
    errorMessage: text(),
    priority: integer().default(0),
    ...timestampColumns,
  },
  table => [primaryKey({ columns: [table.chainId, table.address, table.rangeId] })],
);

export const contractEvents = duckdbTable(
  'contract_events',
  {
    ...chainColumns,
    contractAddress: address().notNull(),
    blockNumber: bignum().notNull(),
    blockTimestamp: timestamp(),
    transactionHash: txHash().notNull(),
    transactionIndex: integer(),
    logIndex: integer().notNull(),
    eventName: varchar({ length: 100 }),
    eventSignature: varchar({ length: 66 }),
    decodedArgs: text(),
    topic0: varchar({ length: 66 }),
    topic1: varchar({ length: 66 }),
    topic2: varchar({ length: 66 }),
    topic3: varchar({ length: 66 }),
    data: text(),
    isFinalized: boolean().default(false),
    indexedAt: datetime().default(sql`now()`),
  },
  table => [
    primaryKey({
      columns: [table.chainId, table.transactionHash, table.logIndex],
    }),
  ],
);

export const storageLayouts = duckdbTable(
  'storage_layouts',
  {
    ...chainAddressColumns,
    layout: text().notNull(),
    source: varchar({ length: 20 }),
    isProxy: boolean().default(false),
    implementationAddress: address(),
    createdAt: datetime().default(sql`now()`),
    updatedAt: datetime().default(sql`now()`),
  },
  table => [primaryKey({ columns: [table.chainId, table.address] })],
);

export type UserRpcConfig = typeof userRpcConfigs.$inferSelect;
export type NewUserRpcConfig = typeof userRpcConfigs.$inferInsert;

export type CustomChainRecord = typeof customChains.$inferSelect;
export type NewCustomChainRecord = typeof customChains.$inferInsert;

export type Block = typeof blocks.$inferSelect;
export type NewBlock = typeof blocks.$inferInsert;

export type Transaction = typeof transactions.$inferSelect;
export type NewTransaction = typeof transactions.$inferInsert;

export type IndexedAddress = typeof indexedAddresses.$inferSelect;
export type NewIndexedAddress = typeof indexedAddresses.$inferInsert;

export type ContractSource = typeof contractSources.$inferSelect;
export type NewContractSource = typeof contractSources.$inferInsert;

export type ContractCreationInfo = typeof contractCreationInfo.$inferSelect;
export type NewContractCreationInfo = typeof contractCreationInfo.$inferInsert;

export type IndexingRange = typeof indexingRanges.$inferSelect;
export type NewIndexingRange = typeof indexingRanges.$inferInsert;

export type ContractEvent = typeof contractEvents.$inferSelect;
export type NewContractEvent = typeof contractEvents.$inferInsert;

export type StorageLayoutRecord = typeof storageLayouts.$inferSelect;
export type NewStorageLayoutRecord = typeof storageLayouts.$inferInsert;

export const signatureCache = duckdbTable(
  'signature_cache',
  {
    kind: varchar({ length: 10 }).notNull(),
    selector: varchar({ length: 66 }).notNull(),
    signature: text(),
    source: varchar({ length: 20 }),
    fetchedAt: datetime().default(sql`now()`),
  },
  table => [primaryKey({ columns: [table.kind, table.selector] })],
);

export type SignatureCacheRecord = typeof signatureCache.$inferSelect;
export type NewSignatureCacheRecord = typeof signatureCache.$inferInsert;

export const addressLabels = duckdbTable(
  'address_labels',
  {
    ...chainAddressColumns,
    label: varchar({ length: 64 }),
    note: text(),
    source: varchar({ length: 16 }).default('user'),
    createdAt: datetime().default(sql`now()`),
    updatedAt: datetime().default(sql`now()`),
  },
  table => [primaryKey({ columns: [table.chainId, table.address] })],
);

export type AddressLabelRecord = typeof addressLabels.$inferSelect;
export type NewAddressLabelRecord = typeof addressLabels.$inferInsert;

export const watchSubscriptions = duckdbTable(
  'watch_subscriptions',
  {
    chainId: integer().notNull(),
    address: varchar({ length: 42 }).notNull(),
    label: varchar({ length: 100 }),
    lastProcessedBlock: bignum(),
    webhookUrl: text(),
    webhookStatus: text(),
    webhookLastAt: datetime(),
    createdAt: datetime().default(sql`now()`),
    updatedAt: datetime().default(sql`now()`),
  },
  table => [primaryKey({ columns: [table.chainId, table.address] })],
);

export type WatchSubscriptionRecord = typeof watchSubscriptions.$inferSelect;
export type NewWatchSubscription = typeof watchSubscriptions.$inferInsert;

export const addressScanJobs = duckdbTable(
  'address_scan_jobs',
  {
    chainId: integer().notNull(),
    address: varchar({ length: 42 }).notNull(),
    fromBlock: bignum().notNull(),
    toBlock: bignum().notNull(),
    cursorBlock: bignum().notNull(),
    status: varchar({ length: 20 }).notNull().default('pending'),
    txsFound: integer().notNull().default(0),
    tracesRequested: boolean().default(false),
    tracesSupported: boolean(),
    tracesRecorded: integer().default(0),
    errorMessage: text(),
    updatedAt: datetime()
      .notNull()
      .default(sql`now()`),
  },
  table => [primaryKey({ columns: [table.chainId, table.address] })],
);

export type AddressScanJobRecord = typeof addressScanJobs.$inferSelect;
export type NewAddressScanJob = typeof addressScanJobs.$inferInsert;

export const addressScanFindings = duckdbTable(
  'address_scan_findings',
  {
    chainId: integer().notNull(),
    address: varchar({ length: 42 }).notNull(),
    txHash: txHash().notNull(),
    blockNumber: bignum().notNull(),
  },
  table => [primaryKey({ columns: [table.chainId, table.address, table.txHash] })],
);

export type AddressScanFindingRecord = typeof addressScanFindings.$inferSelect;
export type NewAddressScanFinding = typeof addressScanFindings.$inferInsert;

export const addressScanInternalTxs = duckdbTable(
  'address_scan_internal_txs',
  {
    chainId: integer().notNull(),
    address: varchar({ length: 42 }).notNull(),
    txHash: txHash().notNull(),
    tracePath: varchar().notNull(),
    blockNumber: bignum().notNull(),
    transactionIndex: integer().notNull(),
    fromAddress: address().notNull(),
    toAddress: address().notNull(),
    value: bignum().notNull(),
    callType: varchar({ length: 20 }).notNull(),
    reverted: boolean().notNull(),
    blockTimestamp: datetime().notNull(),
  },
  table => [primaryKey({ columns: [table.chainId, table.address, table.txHash, table.tracePath] })],
);

export type AddressScanInternalTxRecord = typeof addressScanInternalTxs.$inferSelect;
export type NewAddressScanInternalTx = typeof addressScanInternalTxs.$inferInsert;

export const providerLimitsByKind = duckdbTable(
  'provider_limits_by_kind',
  {
    chainId: integer().notNull(),
    kind: varchar({ length: 24 }).notNull(),
    maxSpan: bignum().notNull(),
    updatedAt: datetime().default(sql`now()`),
  },
  table => [primaryKey({ columns: [table.chainId, table.kind] })],
);

export type ProviderLimitRecord = typeof providerLimitsByKind.$inferSelect;
export type NewProviderLimit = typeof providerLimitsByKind.$inferInsert;

// Install bookkeeping for the optional metadata packs (src/config/metadataPackCatalog.ts).
export const metadataPacks = duckdbTable('metadata_packs', {
  id: varchar({ length: 32 }).primaryKey(),
  installedAt: datetime()
    .notNull()
    .default(sql`now()`),
  updatedAt: datetime()
    .notNull()
    .default(sql`now()`),
  itemCount: integer().notNull().default(0),
  sourceUrl: text(),
  license: varchar({ length: 64 }),
  // JSON string: per-dataset accepted/skipped counts of the last install.
  details: text(),
});

export const tokenLogoIndex = duckdbTable(
  'token_logo_index',
  {
    chainId: integer().notNull(),
    address: address().notNull(),
    logoUri: text().notNull(),
    updatedAt: datetime().default(sql`now()`),
  },
  table => [primaryKey({ columns: [table.chainId, table.address] })],
);

export const phishingAddresses = duckdbTable('phishing_addresses', {
  address: address().primaryKey(),
  chainId: integer().notNull(),
  tag: varchar({ length: 128 }),
  labels: varchar({ length: 64 }),
  updatedAt: datetime().default(sql`now()`),
});
