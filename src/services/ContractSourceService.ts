import { rpcManager } from './RpcManager';
import { db, contractCreationInfo, contractSources } from '../database/init';
import { eq, and, sql } from 'drizzle-orm';
import { createRetryableRpcCall } from '../util/errorHandler';
import { createLogger } from '../server/logger';

const logger = createLogger('contract-source-service');
import { addressEquals, checksumAddress, isValidAddress, HEX_ADDRESS_RE, codeVerdict } from '../util/address';
import { ageHours } from '../util/negativeCache';
import { withTimeoutOrNull } from '../util/withTimeout';
// Backend graph rule: clientRequest comes from the dependency-free leaf
// (traceFormat), never from util/callTraceRpc (browser client factory —
// see the AddressScanService import note for the full rationale).
import { clientRequest } from '../util/traceFormat';
import type { Address } from 'viem';
import { analyzeRpcError, shouldRetryRpcError } from '../util/rpcErrorHandler';
// Shared AbortController+timer budget wrapper for the plain HTTP fetches.
import { fetchWithTimeout } from '../util/fetchWithTimeout';
// Proxy slot constants + decoders share ONE home with the browser-side
// probe (util/proxyDetection) so both resolvers answer the same question
// the same way; the module is import-free of browser code.
import {
  EIP1967_BEACON_SLOT,
  EIP1967_IMPLEMENTATION_SLOT,
  decodeMinimalProxy,
  slotValueToAddress,
} from '../util/proxyDetection';

// ABI for the implementation() view function exposed by beacon contracts
const IMPLEMENTATION_ABI = [
  {
    inputs: [],
    name: 'implementation',
    outputs: [{ internalType: 'address', name: '', type: 'address' }],
    stateMutability: 'view',
    type: 'function',
  },
] as const;

// ABI for the masterCopy() view function exposed by Gnosis Safe proxies
const MASTER_COPY_ABI = [
  {
    inputs: [],
    name: 'masterCopy',
    outputs: [{ internalType: 'address', name: '', type: 'address' }],
    stateMutability: 'view',
    type: 'function',
  },
] as const;

// Guard for readContract() results: must be a non-zero 0x-prefixed 20-byte address
const isValidResultAddress = (value: unknown): value is `0x${string}` =>
  typeof value === 'string' && HEX_ADDRESS_RE.test(value) && !/^0x0{40}$/i.test(value);

/**
 * Build the persisted source bundle from an upstream `sources` map, the
 * ONE convention for both Sourcify and Blockscan payloads: a single .sol
 * file serves its content bare (Blockscan previously wrapped even a lone
 * file in a `// File:` header — the same payload shape rendered
 * differently depending on which upstream answered); multiple files join
 * with `// File:` headers; `sourceFiles` is only populated for multi-file
 * payloads.
 */
function buildSourceBundle(
  sources: Record<string, { content?: string }>,
): { sourceCode: string; sourceFiles?: ContractFile[] } {
  const solFiles = Object.entries(sources).filter(([name]) => name.endsWith('.sol'));
  if (solFiles.length === 0) {
    return { sourceCode: '' };
  }
  if (solFiles.length === 1) {
    return { sourceCode: solFiles[0][1].content ?? '' };
  }
  return {
    sourceCode: solFiles
      .map(([name, src]) => `// File: ${name}\n${src.content ?? ''}`)
      .join('\n\n'),
    sourceFiles: solFiles.map(([name, src]) => ({
      filename: name,
      content: src.content ?? '',
    })),
  };
}

// Cache TTL tiers (in hours) for contract source records.
// Verified non-proxy source code is immutable on-chain, so it caches long.
export const VERIFIED_CACHE_TTL_HOURS = 24 * 30;
// A proxy's implementation can change at any time via an upgrade, so
// "immutable" does not hold for proxy entries — keep them short-lived
// even when the proxy itself is verified.
export const PROXY_CACHE_TTL_HOURS = 24;
// Unverified contracts may get verified later; re-check soon. The lookup
// is one cheap Sourcify/Blockscan round trip, and a verification done in
// another tab should surface here within the hour — the contract page's
// Force Refresh covers the in-between window.
export const UNVERIFIED_CACHE_TTL_HOURS = 1;
// Failed contract-creation searches must not stick forever: a contract
// queried seconds before its deployment would otherwise stay "not found"
// until the row is manually cleared.
export const CREATION_FAILURE_CACHE_TTL_HOURS = 24;

// Proxy-resolution recursion guard. A cyclic implementation() pointer — a
// proxy whose slot points back at itself or at an earlier link in the
// resolution chain — is fully constructible on-chain (it is just a storage
// slot), and without a guard getContractSource recursed into itself
// forever, one Sourcify/Blockscan round trip per hop, until the stack
// overflowed. Resolution stops past this many proxy hops.
export const MAX_PROXY_RESOLUTION_DEPTH = 5;

// Internal per-request state threaded through the recursive implementation
// lookups. `visited` is branch-local: each recursion hop copies the parent
// set (childResolutionState), so a sibling lookup — e.g. the post-fetch
// enhance pass re-entering a just-resolved implementation through the DB
// cache — is never mistaken for a cycle.
type ProxyResolutionState = {
  visited: Set<string>;
  depth: number;
};

const freshResolutionState = (): ProxyResolutionState => ({
  visited: new Set<string>(),
  depth: 0,
});

const resolutionKey = (chainId: number, address: Address): string =>
  `${chainId}:${address.toLowerCase()}`;

// State for one more hop down the proxy chain: copy the ancestor path so a
// child frame's bookkeeping never leaks back into its parent.
const childResolutionState = (state: ProxyResolutionState): ProxyResolutionState => ({
  visited: new Set(state.visited),
  depth: state.depth + 1,
});

type CallTracerCall = {
  type: string;
  to?: string;
  calls?: CallTracerCall[];
};

type AbiFunction = {
  type: 'function';
  name: string;
  inputs: Array<{ type: string; name?: string }>;
  outputs: Array<{ type: string; name?: string }>;
  stateMutability?: 'pure' | 'view' | 'nonpayable' | 'payable';
};

type AbiEvent = {
  type: 'event';
  name: string;
  inputs: Array<{ type: string; name?: string; indexed?: boolean }>;
};

type AbiError = {
  type: 'error';
  name: string;
  inputs: Array<{ type: string; name?: string }>;
};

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

export class ContractSourceService {
  // Get contract creation info
  async getContractCreationInfo(
    chainId: number,
    address: Address,
  ): Promise<ContractCreationInfo | null> {
    logger.info({ address, chainId }, 'Starting contract creation search');

    try {
      // 1. First look up cached creation info in the database
      logger.info('Step 1: Checking database cache for creation info');
      try {
        const cachedInfo = await this.getCachedCreationInfo(chainId, address);
        if (cachedInfo) {
          logger.info(
            { address, txHash: cachedInfo.txHash, blockNumber: cachedInfo.blockNumber },
            'Found cached creation info',
          );
          return cachedInfo;
        }
        logger.info('No cached creation info found, starting fresh search');
      } catch (error) {
        if (error instanceof Error && error.message.startsWith('CACHED_FAILURE:')) {
          const reason = error.message.replace('CACHED_FAILURE:', '');
          logger.info({ address, reason }, 'Found cached failed search');
          return null; // return immediately without re-searching
        }
        // Other errors fall through
        logger.warn({ err: error, address }, 'Cache check failed');
      }

      // 2. Cache miss: run the search
      logger.info({ address }, 'Step 2: Checking if address is a contract');
      const isContract = await this.isContractAddress(chainId, address);
      logger.info({ address, isContract }, 'Contract check result');

      if (!isContract) {
        logger.info({ address }, 'Address is not a contract');
        // Cache the failure to avoid repeated checks
        await this.cacheFailedSearch(chainId, address, 'not_a_contract');
        return null;
      }

      // 3. Binary-search for the contract's creation block
      logger.info({ address }, 'Step 3: Starting binary search for creation block');
      const creationBlock = await this.findContractCreationBlock(chainId, address);
      logger.info({ address, creationBlock }, 'Binary search result');

      // Presence, never truthiness: block 0 is a FOUND creation block (a
      // genesis-allocated contract exists from the first block). The old
      // `if (!creationBlock)` filed every genesis contract under a cached
      // `creation_block_not_found` failure for a full day.
      if (creationBlock === null) {
        logger.info({ address }, 'Could not find creation block');
        // Cache the failed result
        await this.cacheFailedSearch(chainId, address, 'creation_block_not_found');
        return null;
      }

      // 4. Find the creation transaction within the creation block
      logger.info(
        { address, creationBlock },
        'Step 4: Searching for creation transaction in block',
      );
      const creationTx = await this.findContractCreationTransaction(
        chainId,
        address,
        creationBlock,
      );
      logger.info({ address, creationTx: creationTx?.txHash }, 'Transaction search result');

      if (!creationTx) {
        logger.info({ address, creationBlock }, 'Could not find creation transaction in block');
        // Cache the failed result
        await this.cacheFailedSearch(chainId, address, 'creation_transaction_not_found');
        return null;
      }

      logger.info(
        { address, txHash: creationTx.txHash, blockNumber: creationTx.blockNumber },
        'Successfully found creation info',
      );

      // 5. Persist to the database cache
      logger.info('Step 5: Caching creation info to database');
      await this.cacheCreationInfo(chainId, address, creationTx);
      logger.info('Creation info cached successfully');

      return creationTx;
    } catch (error) {
      logger.error({ err: error, address }, 'Failed to get contract creation info');
      return null;
    }
  }

  // Load cached creation info from the database
  private async getCachedCreationInfo(
    chainId: number,
    address: Address,
  ): Promise<ContractCreationInfo | null> {
    try {
      const result = await db
        .select()
        .from(contractCreationInfo)
        .where(
          and(eq(contractCreationInfo.chainId, chainId), eq(contractCreationInfo.address, address)),
        )
        .limit(1);

      if (result.length === 0) {
        return null;
      }

      const row = result[0];

      // Check whether this is a cached failed search
      if (!row.creationTxHash) {
        // Failure rows expire after CREATION_FAILURE_CACHE_TTL_HOURS: a
        // contract queried seconds before deployment/verification must not
        // stay "not found" forever. lastUpdated is the failure timestamp;
        // a null one reads as expired (util/negativeCache), never fresh.
        const failureAgeHours = ageHours(row.lastUpdated);
        if (failureAgeHours < CREATION_FAILURE_CACHE_TTL_HOURS) {
          logger.info(
            {
              address,
              reason: row.creationMethod ?? 'unknown',
              ageHours: failureAgeHours.toFixed(1),
            },
            'Found fresh cached failed search',
          );
          // Throw a sentinel error marking a cached failure
          throw new Error(`CACHED_FAILURE:${row.creationMethod ?? 'unknown'}`);
        }

        // Expired failure entry: drop it so the fresh search below can run
        // and re-cache (cacheFailedSearch skips inserts when a row exists).
        logger.info(
          {
            address,
            reason: row.creationMethod ?? 'unknown',
            ageHours: failureAgeHours.toFixed(1),
          },
          'Cached failed search expired, removing entry',
        );
        await db
          .delete(contractCreationInfo)
          .where(
            and(
              eq(contractCreationInfo.chainId, chainId),
              eq(contractCreationInfo.address, address),
            ),
          );
        return null;
      }

      return {
        txHash: row.creationTxHash,
        blockNumber: Number(row.creationBlockNumber),
        creator: row.creatorAddress ? String(row.creatorAddress) : '',
        timestamp: row.creationTimestamp ?? 0,
        gasUsed: BigInt(0),
        gasPrice: BigInt(0),
      };
    } catch (error) {
      // The failure sentinel must reach the caller's CACHED_FAILURE handler
      // so a fresh failure row short-circuits the search; swallowing it here
      // would make the failure cache a no-op.
      if (error instanceof Error && error.message.startsWith('CACHED_FAILURE:')) {
        throw error;
      }
      logger.warn({ err: error, address }, 'Failed to get cached creation info');
      return null;
    }
  }

  // Cache creation info in the database
  private async cacheCreationInfo(
    chainId: number,
    address: Address,
    creationInfo: ContractCreationInfo,
  ): Promise<void> {
    try {
      // Check for an existing row first
      const existing = await db
        .select()
        .from(contractCreationInfo)
        .where(
          and(eq(contractCreationInfo.chainId, chainId), eq(contractCreationInfo.address, address)),
        )
        .limit(1);

      if (existing.length > 0) {
        logger.info({ address }, 'Creation info already cached, skipping');
        return;
      }

      await db.insert(contractCreationInfo).values({
        chainId,
        address,
        creationTxHash: creationInfo.txHash as `0x${string}`,
        creationBlockNumber: BigInt(creationInfo.blockNumber),
        creationTimestamp: creationInfo.timestamp,
        creatorAddress: creationInfo.creator ? checksumAddress(creationInfo.creator) : null,
        factoryAddress: null,
        creationMethod: 'binary_search',
        lastUpdated: new Date(),
      });
    } catch (error) {
      logger.warn({ err: error, address }, 'Failed to cache creation info');
      // Do not throw: a caching failure must not break the main flow
    }
  }

  // Cache a failed search result
  private async cacheFailedSearch(
    chainId: number,
    address: Address,
    reason: string,
  ): Promise<void> {
    try {
      // Check for an existing row first
      const existing = await db
        .select()
        .from(contractCreationInfo)
        .where(
          and(eq(contractCreationInfo.chainId, chainId), eq(contractCreationInfo.address, address)),
        )
        .limit(1);

      if (existing.length > 0) {
        return; // row already exists; skip the insert
      }

      // Insert a failure row (null creationTxHash means the search failed)
      await db.insert(contractCreationInfo).values({
        chainId,
        address,
        creationTxHash: null, // null marks a failed search
        creationBlockNumber: null,
        creatorAddress: null,
        factoryAddress: null,
        creationMethod: reason,
        lastUpdated: new Date(),
      });
      logger.info({ address, reason }, 'Cached failed search');
    } catch (error) {
      logger.warn({ err: error, address }, 'Failed to cache failed search');
    }
  }

  // Binary-search for the contract's creation block number
  private async findContractCreationBlock(
    chainId: number,
    address: Address,
  ): Promise<number | null> {
    const client = await rpcManager.getClient(chainId);
    if (!client) {
      throw new Error(`No RPC client available for chain ${chainId}`);
    }

    try {
      // Get the current latest block number
      const getLatestBlock = createRetryableRpcCall(async () => {
        return await client.getBlockNumber();
      }, chainId);

      const latestBlockNumber = await getLatestBlock();

      // Adjust the search range dynamically
      // Based on testing, widen the initial range to cover more history
      const searchRange = 20000000n; // search the most recent 20 million blocks first
      let left = latestBlockNumber > searchRange ? latestBlockNumber - searchRange : 0n;
      let right = latestBlockNumber;
      let creationBlock: number | null = null;

      // If the range is still large, first check the contract at the earliest block
      if (left > 1000000n) {
        logger.info({ earlyBlock: Number(left) }, 'Checking if contract exists at early block');
        const earlyCode = createRetryableRpcCall(async () => {
          return await client.getCode({
            address,
            blockNumber: left,
          });
        }, chainId);

        const earlyCodeResult = await earlyCode();
        const hasEarlyCode =
          earlyCodeResult && earlyCodeResult !== '0x' && earlyCodeResult.length > 2;

        if (hasEarlyCode) {
          logger.info(
            { block: Number(left) },
            'Contract already exists at block, expanding search range',
          );
          // Present already at the search start: widen the range further
          // RPC testing shows blocks below 10M fail, so cap the range
          const maxSafeRange = 50000000n; // search at most 50 million blocks
          const expandedRange = Math.min(Number(maxSafeRange), Number(latestBlockNumber));
          left = latestBlockNumber - BigInt(expandedRange);
          logger.info(
            { expandedRange, left: Number(left), right: Number(right) },
            'Expanded search range',
          );
        }
      }

      logger.info(
        { address, left: left.toString(), right: right.toString() },
        'Starting binary search for contract creation',
      );

      // Binary search
      let iterations = 0;
      while (left <= right) {
        iterations++;
        const mid = (left + right) / 2n;
        const midNumber = Number(mid);

        logger.info(
          { iterations, midNumber, left: left.toString(), right: right.toString() },
          'Binary search iteration',
        );

        try {
          // Check whether the contract exists at block mid
          const getCode = createRetryableRpcCall(async () => {
            return await client.getCode({
              address,
              blockNumber: mid,
            });
          }, chainId);

          const code = await getCode();
          const hasCode = codeVerdict(code) !== 'eoa';

          logger.info({ midNumber, hasCode }, 'Block check result');

          if (hasCode) {
            // Contract exists: creation block is at or before mid
            creationBlock = midNumber;
            right = mid - 1n;
            logger.info(
              { midNumber, left: left.toString(), right: right.toString() },
              'Contract exists at block, searching earlier',
            );
          } else {
            // Contract absent: creation block is after mid
            left = mid + 1n;
            logger.info(
              { midNumber, left: left.toString(), right: right.toString() },
              `Contract doesn't exist at block, searching later`,
            );
          }
        } catch (error) {
          logger.error({ err: error, midNumber }, 'Error checking block');

          // Analyze the RPC error for detailed feedback
          const rpcClient = await rpcManager.getClient(chainId);
          const rpcUrl = rpcClient.transport?.url ?? 'unknown';

          const errorDetails = analyzeRpcError(error, {
            blockNumber: midNumber,
            contractAddress: address,
            rpcUrl,
            chainId,
          });

          logger.info(
            {
              error: errorDetails.error,
              suggestion: errorDetails.suggestion,
              retryable: errorDetails.retryable,
              castCommand: errorDetails.castCommand,
            },
            'RPC error analysis',
          );

          // Retryable errors are logged, but the search continues
          if (shouldRetryRpcError(errorDetails)) {
            logger.info('Error is retryable, continuing search');
          } else {
            logger.info('Error is not retryable, may affect search accuracy');
          }

          // Either way, assume absence at this block and search right
          logger.info(`Due to error, assuming contract doesn't exist and searching later`);
          left = mid + 1n;
        }

        // Guard against infinite loops while allowing wide ranges
        if (right - left > 50000000n) {
          logger.warn('Binary search range too large (>50M blocks), stopping');
          break;
        }

        // Stop after more than 30 iterations
        if (iterations > 30) {
          logger.warn('Binary search iterations exceeded limit, stopping');
          break;
        }

        // Check whether search space remains
        if (left > right) {
          logger.info(
            { left: left.toString(), right: right.toString() },
            'Search space exhausted, stopping search',
          );
          break;
        }
      }

      logger.info({ iterations, creationBlock }, 'Binary search completed');
      logger.info({ creationBlock }, 'Final result');

      if (creationBlock !== null && creationBlock > 0) {
        logger.info({ creationBlock }, 'Found contract creation block');

        // Verify the found creation block is correct. Block 0 has no
        // predecessor — the genesis state IS its creation — so the
        // previous-block probe is skipped there: `0 - 1` would send the
        // invalid block tag -1 to the provider (a rejected, retried call).
        logger.info({ creationBlock }, 'Verifying creation block');
        try {
          // Check the contract is absent in the previous block
          const prevCode = createRetryableRpcCall(async () => {
            return await client.getCode({
              address,
              blockNumber: BigInt(creationBlock - 1),
            });
          }, chainId);

          const prevCodeResult = await prevCode();
          const hasPrevCode =
            prevCodeResult && prevCodeResult !== '0x' && prevCodeResult.length > 2;

          logger.info({ block: creationBlock - 1, hasPrevCode }, 'Previous block check result');

          if (hasPrevCode) {
            logger.warn(
              'Contract already exists in previous block, may not be the true creation block',
            );
          }
        } catch (error) {
          logger.info({ err: error }, 'Could not verify previous block');
        }
      }

      return creationBlock;
    } catch (error) {
      logger.error({ err: error }, 'Error in binary search');
      return null;
    }
  }

  // Find the contract creation transaction in a given block
  private async findContractCreationTransaction(
    chainId: number,
    contractAddress: Address,
    blockNumber: number,
  ): Promise<ContractCreationInfo | null> {
    const client = await rpcManager.getClient(chainId);
    if (!client) {
      throw new Error(`No RPC client available for chain ${chainId}`);
    }

    try {
      // Fetch the block
      const getBlock = createRetryableRpcCall(async () => {
        return await client.getBlock({
          blockNumber: BigInt(blockNumber),
          includeTransactions: true,
        });
      }, chainId);

      const block = await getBlock();

      if (!block?.transactions) {
        return null;
      }

      logger.info(
        { txCount: block.transactions.length, blockNumber, contractAddress },
        'Searching transactions in block for contract creation',
      );

      // Walk every transaction in the block
      for (let i = 0; i < block.transactions.length; i++) {
        const tx = block.transactions[i];
        if (typeof tx === 'string') continue;

        logger.info(
          {
            index: i + 1,
            total: block.transactions.length,
            txHash: tx.hash,
            from: tx.from,
            to: tx.to,
          },
          'Checking transaction',
        );

        try {
          // Receipt fetch shared by both branches below: a creation tx
          // checks the receipt's contractAddress, any other tx scans its
          // logs (and, on a hit, its trace). Defined after the
          // typeof-tx string guard at the loop top, so tx.hash is real.
          const getReceipt = createRetryableRpcCall(async () => {
            return await client.getTransactionReceipt({ hash: tx.hash });
          }, chainId);
          // Every confirmation path below reports the same summary row
          // for this tx — one literal instead of three copies.
          const found = (receipt: Awaited<ReturnType<typeof getReceipt>>) => ({
            txHash: tx.hash,
            blockNumber: Number(block.number),
            creator: tx.from,
            timestamp: Number(block.timestamp),
            gasUsed: receipt.gasUsed,
            gasPrice: tx.gasPrice ?? 0n,
          });

          // Contract creation tx: to is null or undefined
          if (tx.to === null || tx.to === undefined) {
            logger.info({ txHash: tx.hash }, 'Found contract creation tx');

            const receipt = await getReceipt();
            logger.info(
              { contractAddress: receipt.contractAddress?.toLowerCase() },
              'Receipt contract address',
            );

            if (
              receipt?.contractAddress &&
              addressEquals(receipt.contractAddress, contractAddress)
            ) {
              logger.info('Found matching contract creation transaction');
              logger.info(
                { txHash: tx.hash, contractAddress },
                'Contract creation transaction found',
              );

              return found(receipt);
            } else {
              logger.info(
                {
                  expected: contractAddress,
                  got: receipt.contractAddress ? checksumAddress(receipt.contractAddress) : 'null',
                },
                `Contract address doesn't match`,
              );
            }
          } else {
            // Check whether a factory contract or similar created it
            logger.info('Checking if tx creates contract via factory or internal transaction');

            const receipt = await getReceipt();

            // Method 1: look for events related to our target contract in the tx logs
            const hasContractEvent = receipt.logs.some(log =>
              addressEquals(log.address || '', contractAddress),
            );

            if (hasContractEvent) {
              logger.info({ txHash: tx.hash }, 'Found factory/internal creation');
              logger.info({ contractAddress }, 'Transaction created events for contract');
              return found(receipt);
            }

            // Method 2: check whether a CREATE2 or CREATE opcode created this contract
            logger.info('Checking for internal contract creation via trace');

            try {
              // debug_traceTransaction is a Geth-specific debug method;
              // the narrow cast over this already-held client lives in
              // util/callTraceRpc (clientRequest).
              const trace = (await clientRequest(client, {
                method: 'debug_traceTransaction',
                params: [tx.hash, { tracer: 'callTracer' }],
              })) as CallTracerCall;

              // Recursively inspect all calls in the trace for contract creation
              const findContractCreation = (call: CallTracerCall): boolean => {
                // Check whether this call created the target contract
                if (call.type === 'CREATE' || call.type === 'CREATE2') {
                  if (addressEquals(call.to ?? '', contractAddress)) {
                    logger.info(
                      { contractAddress },
                      'Found CREATE/CREATE2 operation creating contract',
                    );
                    return true;
                  }
                }

                // Recurse into sub-calls
                if (call.calls && Array.isArray(call.calls)) {
                  return call.calls.some(findContractCreation);
                }

                return false;
              };

              if (findContractCreation(trace)) {
                logger.info({ txHash: tx.hash }, 'Found internal contract creation');
                return found(receipt);
              }
            } catch (traceError) {
              logger.info({ err: traceError }, 'debug_traceTransaction not supported or failed');
              // If traces are unsupported, fall through to other methods
            }
          }
        } catch (error) {
          logger.warn({ err: error, txHash: tx.hash }, 'Error processing transaction');

          // Analyze the RPC error
          const rpcClient = await rpcManager.getClient(chainId);
          const rpcUrl = rpcClient.transport?.url ?? 'unknown';

          const errorDetails = analyzeRpcError(error, {
            contractAddress,
            rpcUrl,
            chainId,
          });

          logger.info(
            { error: errorDetails.error, castCommand: errorDetails.castCommand },
            'Transaction check error analysis',
          );

          continue;
        }
      }

      logger.info({ blockNumber }, 'No contract creation transaction found in block');
      return null;
    } catch (error) {
      logger.error({ err: error }, 'Error finding contract creation transaction');
      return null;
    }
  }

  async getContractSource(
    chainId: number,
    address: Address,
    internal?: ProxyResolutionState,
  ): Promise<ContractSource | null> {
    try {
      // Recursion guard for proxy→implementation lookups. Public callers
      // omit the bag and start a fresh path at depth 0. On a cycle or at
      // the depth cap, degrade honestly: return null so the caller keeps
      // its proxy-level result without implementationContract. Never throw.
      const state = internal ?? freshResolutionState();
      const key = resolutionKey(chainId, address);
      if (state.visited.has(key) || state.depth >= MAX_PROXY_RESOLUTION_DEPTH) {
        logger.warn(
          {
            chainId,
            address,
            depth: state.depth,
            maxDepth: MAX_PROXY_RESOLUTION_DEPTH,
            reason: state.visited.has(key) ? 'cycle' : 'depth_cap',
            resolutionPath: [...state.visited],
          },
          'Proxy implementation resolution stopped (cycle or depth cap); serving proxy-level result without implementation',
        );
        return null;
      }
      state.visited.add(key);
      const cached = await this.getFromDatabase(chainId, address);
      logger.info(
        {
          chainId,
          address,
          cached: cached
            ? {
                verificationStatus: cached.verificationStatus,
                hasSource: !!cached.sourceCode,
                isProxy: cached.isProxy,
              }
            : null,
        },
        'getContractSource: cache lookup result',
      );
      // Manual marks ('verificationSource: manual', written by the
      // verify/manual route) are served from this DB shortcut like any
      // verified row — including ABI-only marks whose sourceCode is ''.
      // They must not permanently block remote verification though: once
      // the mark is older than the unverified TTL, the GET re-probes
      // Sourcify once — a remote match overwrites the manual row
      // (cryptographic verification supersedes local trust), a miss
      // keeps the mark and refreshes lastChecked so the cadence stays
      // roughly one probe per hour.
      if (cached?.verificationSource === 'manual') {
        if (this.isCacheValid(cached)) {
          return cached;
        }
        const remote = await this.fetchFromSourcify(chainId, address, state);
        if (remote) {
          await this.cacheSource(remote);
          return this.enhanceWithProxyInfo(remote, undefined, state);
        }
        await this.refreshManualMark(chainId, address);
        cached.lastChecked = new Date();
        return cached;
      }

      if (cached?.verificationStatus === 'verified' && cached.sourceCode) {
        if (cached.isProxy) {
          return await this.enhanceWithProxyInfo(cached, undefined, state);
        }
        return cached;
      }

      const sourcifyResult = await this.fetchFromSourcify(chainId, address, state);
      if (sourcifyResult) {
        await this.cacheSource(sourcifyResult);
        return this.enhanceWithProxyInfo(sourcifyResult, undefined, state);
      }

      const blockscanResult = await this.fetchFromBlockscan(chainId, address);
      if (blockscanResult) {
        await this.cacheSource(blockscanResult);
        return this.enhanceWithProxyInfo(blockscanResult, undefined, state);
      }

      // Both verifiers missed. Before caching an "unverified" record, make
      // sure the address even has deployed code (same check as
      // getContractCreationInfo): an EOA must surface as null — the routes
      // translate that into 404 not_a_contract — and must not poison the
      // source cache. Drop any stale row a pre-fix lookup may have written.
      // An RPC failure is NOT "not a contract" though: it keeps the legacy
      // unverified fallback so a flaky node never hard-404s real contracts.
      try {
        const client = await rpcManager.getClient(chainId);
        const code = await client.getCode({ address });
        if (!code || code === '0x' || code.length <= 2) {
          logger.info(
            { chainId, address },
            'Address has no deployed code; not caching as unverified',
          );
          await this.clearCache(chainId, address);
          return null;
        }
      } catch (error) {
        logger.warn(
          { err: error, chainId, address },
          'On-chain code check failed; falling back to unverified',
        );
      }

      const unverifiedContract: ContractSource = {
        chainId,
        address,
        sourceCode: '',
        abi: '[]',
        verificationStatus: 'unverified',
        verificationSource: 'unknown',
        lastChecked: new Date(),
      };
      await this.cacheSource(unverifiedContract);
      return unverifiedContract;
    } catch (error) {
      // Rethrow, do NOT return null. null is this method's one factual
      // answer ("no deployed code") and the routes turn it into 404
      // not_a_contract, so swallowing an internal failure here reported a
      // database outage as an EOA verdict on a real contract. Every caller
      // already handles a rejection (the routes 500, the informational
      // read-backs log and omit the field, the address enricher warns).
      logger.error({ err: error, chainId, address }, 'Failed to get contract source');
      throw error;
    }
  }

  // Saves a manual (local-trust) verification mark: the user-pasted ABI
  // plus optional source/name, recorded as verified with
  // verificationSource 'manual'. This is an annotation, not a
  // cryptographic match — the UI badge and panel copy both say so. The
  // write goes through the same saveToDatabase upsert every other
  // source uses (serialization, implementation_addresses JSON column,
  // onConflictDoUpdate on (chainId, address)), so a re-save replaces
  // the mark wholesale and proxy fields stay null.
  async saveManualVerification(
    chainId: number,
    address: Address,
    input: { abi: string; sourceCode?: string; name?: string },
  ): Promise<ContractSource> {
    const now = new Date();
    const manualSource: ContractSource = {
      chainId,
      address: checksumAddress(address),
      ...(input.name ? { name: input.name } : {}),
      sourceCode: input.sourceCode ?? '',
      abi: input.abi,
      verificationStatus: 'verified',
      verificationSource: 'manual',
      verifiedAt: now,
      lastChecked: now,
    };
    await this.saveToDatabase(manualSource);
    return manualSource;
  }

  // Saves a local compile-verification record (CompileVerifyService): the
  // caller matched recompiled runtime bytecode against the chain, so
  // unlike the manual mark this IS a real match — the row records
  // verificationSource 'local-compile' plus the compiler settings that
  // produced it. Same saveToDatabase upsert every other source uses, so a
  // re-save replaces the record wholesale and proxy fields stay null.
  async saveLocalCompileVerification(
    chainId: number,
    address: Address,
    input: {
      name: string;
      abi: string;
      sourceFiles: ContractFile[];
      sourceCode: string;
      compilerVersion: string;
      optimizationEnabled?: boolean;
      optimizationRuns?: number;
      evmVersion?: string;
    },
  ): Promise<ContractSource> {
    const now = new Date();
    const source: ContractSource = {
      chainId,
      address: checksumAddress(address),
      name: input.name,
      compilerVersion: input.compilerVersion,
      ...(input.evmVersion !== undefined ? { evmVersion: input.evmVersion } : {}),
      ...(input.optimizationEnabled !== undefined
        ? { optimizationEnabled: input.optimizationEnabled }
        : {}),
      ...(input.optimizationRuns !== undefined ? { optimizationRuns: input.optimizationRuns } : {}),
      sourceCode: input.sourceCode,
      sourceFiles: input.sourceFiles,
      abi: input.abi,
      verificationStatus: 'verified',
      verificationSource: 'local-compile',
      verifiedAt: now,
      lastChecked: now,
    };
    await this.saveToDatabase(source);
    return source;
  }

  // Removes a manual mark. Deletes ONLY rows whose verificationSource is
  // 'manual' — a sourcify/blockscan row answers false (the route maps
  // that to 404) and is never touched. The delete reuses clearCache, so
  // the next GET re-probes the remote verifiers from scratch.
  async deleteManualVerification(chainId: number, address: Address): Promise<boolean> {
    try {
      const existing = await this.getFromDatabase(chainId, address);
      if (existing?.verificationSource !== 'manual') {
        return false;
      }
      await this.clearCache(chainId, address);
      return true;
    } catch (error) {
      logger.error({ err: error, chainId, address }, 'Failed to delete manual verification');
      return false;
    }
  }

  private mapSourcifyProxyType(sourcifyType: string): ProxyType {
    const mapping: Record<string, ProxyType> = {
      EIP1967Proxy: 'transparent',
      ZeppelinOSProxy: 'zeppelinos',
      EIP1167Proxy: 'eip1167',
      GnosisSafeProxy: 'gnosis-safe',
      DiamondProxy: 'diamond',
      PROXIABLEProxy: 'uups',
      FixedProxy: 'minimal',
      SequenceWalletProxy: 'minimal',
    };
    return mapping[sourcifyType] || 'unknown';
  }

  // Fetch contract source from the Sourcify v2 API
  private async fetchFromSourcify(
    chainId: number,
    address: Address,
    state: ProxyResolutionState = freshResolutionState(),
  ): Promise<ContractSource | null> {
    try {
      const baseUrl = 'https://sourcify.dev/server/v2';
      const contractUrl = `${baseUrl}/contract/${chainId}/${address}?fields=abi,sources,compilation,proxyResolution`;

      const response = await fetchWithTimeout(contractUrl, {}, 10000);

      if (!response.ok) {
        if (response.status === 404) {
          logger.info({ address, chainId }, 'Contract not found on Sourcify');
          return null;
        }
        logger.warn({ status: response.status }, 'Sourcify v2 API error');
        return null;
      }

      const data = await response.json();

      const isMatch = data.match === 'match';
      const isPartial = data.runtimeMatch === 'match' && data.creationMatch !== 'match';

      if (!isMatch && !isPartial) {
        return null;
      }

      const abi = data.abi ? JSON.stringify(data.abi) : '[]';
      const contractName = data.compilation?.name ?? '';
      const compilerVersion = data.compilation?.compilerVersion ?? '';

      let sourceCode = '';
      let sourceFiles: ContractFile[] | undefined;
      if (data.sources && typeof data.sources === 'object') {
        type SourceFile = { content?: string };
        type Sources = Record<string, SourceFile>;
        ({ sourceCode, sourceFiles } = buildSourceBundle(data.sources as Sources));
      }

      const result: ContractSource = {
        chainId,
        address,
        name: contractName,
        compilerVersion,
        sourceCode,
        sourceFiles,
        abi,
        verificationStatus: isPartial ? 'partial' : 'verified',
        verificationSource: 'sourcify',
        verifiedAt: data.verifiedAt ? new Date(data.verifiedAt) : new Date(),
        lastChecked: new Date(),
      };

      const proxy = data.proxyResolution;
      if (proxy?.isProxy && proxy.implementations?.length > 0) {
        const implAddress = proxy.implementations[0].address as Address;
        result.isProxy = true;
        result.proxyType = this.mapSourcifyProxyType(proxy.proxyType);
        result.implementationAddress = implAddress;
        // Diamonds (EIP-2535) resolve to multiple implementations; keep the
        // full facet list so the UI is not forced to present facet[0] as
        // the single implementation. implementationAddress stays facet[0]
        // for compatibility with single-implementation consumers.
        result.implementationAddresses = proxy.implementations.map(
          (impl: { address: Address }) => impl.address,
        );

        logger.info(
          {
            proxyType: proxy.proxyType,
            mapped: result.proxyType,
            implementation: implAddress,
            facetCount: proxy.implementations.length,
          },
          'Sourcify detected proxy contract',
        );

        // Enrichment, not a precondition: a facet whose source cannot be
        // read must not discard the proxy record Sourcify just returned
        // (that is what turned a facet read failure into "not verified").
        const implContract = await this.getContractSource(
          chainId,
          implAddress,
          childResolutionState(state),
        ).catch((error: unknown) => {
          logger.warn(
            { err: error, chainId, implementation: implAddress },
            'Implementation source unavailable; serving the proxy record alone',
          );
          return null;
        });
        if (implContract) {
          result.implementationContract = implContract;
        }
      }

      return result;
    } catch (error) {
      logger.error({ err: error }, 'Sourcify v2 fetch error');
      return null;
    }
  }

  // Fetch contract source from Blockscan
  private async fetchFromBlockscan(
    chainId: number,
    address: Address,
  ): Promise<ContractSource | null> {
    try {
      const url = `https://vscode.blockscan.com/srcapi/${chainId}/${address}`;
      // Same 8s budget as the sibling explorer-API fetch below: a stalled
      // Blockscan response must not hold the whole source lookup hostage.
      const response = await fetchWithTimeout(url, {}, 8000);

      if (!response.ok) {
        logger.info({ address, chainId, status: response.status }, 'Blockscan API error');
        return null;
      }

      const data = await response.json();

      if (data.status !== '1' || !data.result) {
        return null;
      }

      let sourceData: {
        language?: string;
        sources?: Record<string, { content?: string }>;
        settings?: { optimizer?: { enabled?: boolean; runs?: number }; evmVersion?: string };
        compilerVersion?: string;
      };
      try {
        sourceData = JSON.parse(data.result);
      } catch {
        const ext = data.ext ?? 'sol';
        sourceData = {
          language: 'Solidity',
          sources: { [`contract.${ext}`]: { content: data.result } },
          settings: { optimizer: { enabled: false, runs: 200 } },
        };
      }

      let sourceCode = '';
      let sourceFiles: ContractFile[] | undefined;
      if (sourceData.sources && typeof sourceData.sources === 'object') {
        ({ sourceCode, sourceFiles } = buildSourceBundle(sourceData.sources));
      }

      const name = data.contractName ?? 'Unknown';

      let compilerVersion = sourceData.compilerVersion ?? '';
      if (!compilerVersion) {
        if (sourceData.sources) {
          for (const [, src] of Object.entries(sourceData.sources)) {
            const content = src.content ?? '';
            const pragmaMatch = content.match(/pragma\s+solidity\s+\^?(\d+\.\d+\.\d+)/);
            if (pragmaMatch) {
              compilerVersion = pragmaMatch[1];
              break;
            }
          }
        }
        if (!compilerVersion) {
          const evmVersion = sourceData.settings?.evmVersion;
          if (evmVersion === 'paris' || evmVersion === 'shanghai') {
            compilerVersion = '0.8.20';
          } else {
            compilerVersion = '0.8.0';
          }
        }
      }

      const optimizationEnabled = sourceData.settings?.optimizer?.enabled ?? false;
      const optimizationRuns = sourceData.settings?.optimizer?.runs ?? 200;

      const abi = await this.fetchAbiFromExplorer(chainId, address);

      return {
        chainId,
        address,
        name,
        compilerVersion,
        optimizationEnabled,
        optimizationRuns,
        sourceCode,
        sourceFiles,
        abi,
        constructorArguments: '',
        verificationStatus: sourceCode ? 'verified' : 'partial',
        verificationSource: 'blockscan',
        verifiedAt: new Date(),
        lastChecked: new Date(),
      };
    } catch (error) {
      logger.error({ err: error }, 'Blockscan fetch error');
      return null;
    }
  }

  // Fetch the ABI from an Etherscan-compatible explorer API
  private async fetchAbiFromExplorer(chainId: number, address: Address): Promise<string> {
    try {
      const url = `https://api.routescan.io/v2/network/mainnet/evm/${chainId}/etherscan?module=contract&action=getsourcecode&address=${address}`;
      const response = await fetchWithTimeout(url, {}, 8000);
      if (!response.ok) return '[]';

      const data = await response.json();
      if (data.status === '1' && Array.isArray(data.result) && data.result.length > 0) {
        const abi = data.result[0].ABI;
        if (abi && abi !== 'Contract source code not verified') {
          return abi;
        }
      }
    } catch {
      // ignore
    }
    return '[]';
  }

  // Check whether an address is a contract
  private async isContractAddress(chainId: number, address: Address): Promise<boolean> {
    try {
      const client = await rpcManager.getClient(chainId);
      const code = await client.getCode({ address });
      return codeVerdict(code) !== 'eoa';
    } catch (error) {
      logger.error({ err: error }, 'Failed to check contract address');
      return false;
    }
  }

  // Handle proxy contracts specifically
  private async handleProxyContract(
    chainId: number,
    address: Address,
    proxyInfo: {
      isProxy: boolean;
      proxyType?: ProxyType;
      implementationAddress?: Address;
    },
    state: ProxyResolutionState = freshResolutionState(),
  ): Promise<ContractSource | null> {
    try {
      // Fetch the proxy contract's own source code
      let proxyContract: ContractSource | null = null;

      // Try to fetch the proxy contract source from Sourcify
      proxyContract = await this.fetchFromSourcify(chainId, address, state);

      if (!proxyContract) {
        const blockscanResult = await this.fetchFromBlockscan(chainId, address);

        if (blockscanResult && addressEquals(blockscanResult.address, address)) {
          proxyContract = blockscanResult;
        }
      }

      // If still nothing, synthesize minimal proxy info — this is NOT a verified
      // source, so mark it unverified with no verification source
      proxyContract ??= {
        chainId,
        address,
        name: `TransparentUpgradeableProxy`,
        sourceCode:
          '// This is a proxy contract. The actual implementation is at the implementation address.',
        abi: JSON.stringify([
          {
            inputs: [],
            name: 'implementation',
            outputs: [{ internalType: 'address', name: '', type: 'address' }],
            stateMutability: 'view',
            type: 'function',
          },
        ]),
        verificationStatus: 'unverified' as const,
        verificationSource: 'none' as const,
        lastChecked: new Date(),
      };

      // Fetch the implementation contract's source code. This is an
      // ENRICHMENT: a failure to read the implementation must not sink the
      // proxy record we already hold (the proxy itself stays verified and
      // its own ABI is served), so a rejection is caught here rather than
      // being allowed to abort the whole lookup.
      let implementationContract: ContractSource | null = null;
      if (proxyInfo.implementationAddress) {
        implementationContract = await this.getContractSource(
          chainId,
          proxyInfo.implementationAddress,
          childResolutionState(state),
        ).catch((error: unknown) => {
          logger.warn(
            { err: error, chainId, implementation: proxyInfo.implementationAddress },
            'Implementation source unavailable; serving the proxy record alone',
          );
          return null;
        });
      }

      // Return the enriched proxy contract info
      return {
        ...proxyContract,
        isProxy: true,
        proxyType: proxyInfo.proxyType,
        implementationAddress: proxyInfo.implementationAddress,
        implementationContract: implementationContract ?? undefined,
      };
    } catch (error) {
      logger.error({ err: error }, 'Failed to handle proxy contract');
      return null;
    }
  }

  // Enrich contract info: detect proxies and fetch the implementation
  private async enhanceWithProxyInfo(
    contract: ContractSource,
    proxyInfo?: {
      isProxy: boolean;
      proxyType?: ProxyType;
      implementationAddress?: Address;
    },
    state: ProxyResolutionState = freshResolutionState(),
  ): Promise<ContractSource> {
    try {
      if (!proxyInfo) {
        if (contract.isProxy && contract.implementationAddress) {
          proxyInfo = {
            isProxy: true,
            proxyType: contract.proxyType,
            implementationAddress: contract.implementationAddress,
          };
        } else if (contract.isProxy && !contract.implementationAddress) {
          proxyInfo = await this.detectProxy(contract.chainId, contract.address);
          if (!proxyInfo.isProxy && contract.name?.toLowerCase().includes('proxy')) {
            proxyInfo = {
              isProxy: true,
              proxyType: 'unknown',
            };
          }
        } else {
          proxyInfo = await this.detectProxy(contract.chainId, contract.address);
          if (!proxyInfo.isProxy && contract.name?.toLowerCase().includes('proxy')) {
            proxyInfo = {
              isProxy: true,
              proxyType: 'unknown',
            };
          }
        }
      }

      if (!proxyInfo.isProxy) {
        return contract;
      }

      await this.saveProxyInfo(
        contract.chainId,
        contract.address,
        proxyInfo.proxyType,
        proxyInfo.implementationAddress,
      );

      // Same enrichment contract as enhanceWithProxyInfo above: the
      // implementation lookup is optional context, not a precondition for
      // returning the proxy record.
      const implementationToResolve = proxyInfo.implementationAddress;
      let implementationContract: ContractSource | null = null;
      if (implementationToResolve) {
        implementationContract = await this.getContractSource(
          contract.chainId,
          implementationToResolve,
          childResolutionState(state),
        ).catch((error: unknown) => {
          logger.warn(
            {
              err: error,
              chainId: contract.chainId,
              implementation: implementationToResolve,
            },
            'Implementation source unavailable; serving the proxy record alone',
          );
          return null;
        });
      }

      return {
        ...contract,
        isProxy: true,
        proxyType: proxyInfo.proxyType,
        implementationAddress: proxyInfo.implementationAddress,
        implementationContract: implementationContract ?? undefined,
      };
    } catch (error) {
      logger.error({ err: error }, 'Failed to enhance with proxy info');
      return contract;
    }
  }

  // Detect proxy contract type and implementation address
  private async detectProxy(
    chainId: number,
    address: Address,
  ): Promise<{
    isProxy: boolean;
    proxyType?: ProxyType;
    implementationAddress?: Address;
  }> {
    // A proxy detection that cannot answer within the budget resolves
    // "not a proxy" (withTimeoutOrNull's resolve-null contract); the
    // losing timer is cleared on settle, so a fast answer must not leave
    // a live 15s timer behind per request.
    const detected = await withTimeoutOrNull(this._detectProxyImpl(chainId, address), 15_000);
    return detected ?? { isProxy: false };
  }

  private async _detectProxyImpl(
    chainId: number,
    address: Address,
  ): Promise<{
    isProxy: boolean;
    proxyType?: ProxyType;
    implementationAddress?: Address;
  }> {
    try {
      const client = await rpcManager.getClient(chainId);

      // First verify the address is actually a contract
      const isContract = await this.isContractAddress(chainId, address);
      if (!isContract) {
        return { isProxy: false };
      }

      // EIP-1967 implementation slot — canonical constant + slot decoding
      // from util/proxyDetection (the browser probe's home), so both
      // resolvers answer identically; slotValueToAddress also rejects
      // malformed and all-zero slots the raw slice(-40) twin never checked.
      try {
        const implementationData = await client.getStorageAt({
          address,
          slot: EIP1967_IMPLEMENTATION_SLOT,
        });

        const implementationAddress = implementationData
          ? slotValueToAddress(implementationData)
          : null;

        if (implementationAddress) {
          // Validate the implementation address is a real contract
          const isValidImplementation = await this.isContractAddress(
            chainId,
            implementationAddress,
          );

          if (isValidImplementation) {
            return {
              isProxy: true,
              proxyType: 'transparent',
              implementationAddress,
            };
          }
        }
      } catch (error) {
        logger.warn({ err: error }, 'Failed to check EIP-1967 implementation slot');
      }

      // EIP-1822 (UUPS) is NOT probed here: that classification belongs to
      // the browser-side resolver (util/proxyDetection consumers) — a
      // backend twin would just re-diverge.

      // EIP-1967 beacon slot (canonical constant; same shared-home note).
      try {
        const beaconData = await client.getStorageAt({
          address,
          slot: EIP1967_BEACON_SLOT,
        });

        const beaconAddress = beaconData ? slotValueToAddress(beaconData) : null;

        if (beaconAddress) {
          // Resolve the implementation from the beacon contract itself via
          // its implementation() view function
          try {
            const beaconImpl = await client.readContract({
              address: beaconAddress,
              abi: IMPLEMENTATION_ABI,
              functionName: 'implementation',
            });

            if (isValidResultAddress(beaconImpl)) {
              return {
                isProxy: true,
                proxyType: 'beacon',
                implementationAddress: checksumAddress(beaconImpl),
              };
            }
            logger.warn(
              { beaconAddress, beaconImpl },
              'Beacon implementation() returned an invalid address',
            );
          } catch (error) {
            logger.warn(
              { err: error, beaconAddress },
              'Failed to read implementation() from beacon contract',
            );
          }

          // Fallback: no readable implementation() from the beacon, so surface
          // the beacon contract address itself as the pointer (already
          // EIP-55 checksummed by slotValueToAddress)
          return {
            isProxy: true,
            proxyType: 'beacon',
            implementationAddress: beaconAddress,
          };
        }
      } catch (error) {
        logger.warn({ err: error }, 'Failed to check beacon slot');
      }

      // ZeppelinOS legacy slot — a backend-only detection tier (the
      // canonical proxyDetection module intentionally does not carry it);
      // the slot-value decoding is still the shared canonical.
      const ZEPPELIN_OS_SLOT = '0x7050c9e0f4ca769c69bd3a8ef740bc37934f8e2c036e5a723fd8ee048ed3f8c3';

      try {
        const zeppelinData = await client.getStorageAt({
          address,
          slot: ZEPPELIN_OS_SLOT,
        });

        const implAddress = zeppelinData ? slotValueToAddress(zeppelinData) : null;
        if (implAddress) {
          const isValid = await this.isContractAddress(chainId, implAddress);
          if (isValid) {
            return {
              isProxy: true,
              proxyType: 'zeppelinos',
              implementationAddress: implAddress,
            };
          }
        }
      } catch (error) {
        logger.warn({ err: error }, 'Failed to check ZeppelinOS slot');
      }

      // EIP-1167 minimal proxy — the canonical EXACT runtime match (the old
      // startsWith/endsWith twin also matched clone-with-args variants the
      // canonical deliberately rejects: an honest miss beats a false
      // positive, and the browser side already answers this way).
      try {
        const code = await client.getCode({ address });
        if (code) {
          const implAddress = decodeMinimalProxy(code);
          if (implAddress) {
            return {
              isProxy: true,
              proxyType: 'eip1167',
              implementationAddress: implAddress,
            };
          }
        }
      } catch (error) {
        logger.warn({ err: error }, 'Failed to check EIP-1167 bytecode');
      }

      // ABI fallback for proxies without well-known storage slots (e.g. Gnosis Safe):
      // try implementation() then masterCopy() on the contract itself
      for (const [abi, fnName] of [
        [IMPLEMENTATION_ABI, 'implementation'],
        [MASTER_COPY_ABI, 'masterCopy'],
      ] as const) {
        try {
          const result = await client.readContract({ address, abi, functionName: fnName });
          if (isValidResultAddress(result)) {
            const implAddress = checksumAddress(result);
            const isValid = await this.isContractAddress(chainId, implAddress);
            if (isValid) {
              return {
                isProxy: true,
                proxyType: 'unknown',
                implementationAddress: implAddress,
              };
            }
          }
        } catch (error) {
          logger.debug({ err: error, address, fnName }, 'ABI fallback probe failed');
        }
      }

      return { isProxy: false };
    } catch (error) {
      logger.error({ err: error }, 'Failed to detect proxy');
      return { isProxy: false };
    }
  }

  // Load cached contract info from the database
  private async getFromDatabase(chainId: number, address: Address): Promise<ContractSource | null> {
    try {
      const rows = await db
        .select()
        .from(contractSources)
        .where(and(eq(contractSources.chainId, chainId), eq(contractSources.address, address)))
        .limit(1);

      if (rows.length === 0) {
        return null;
      }

      const row = rows[0];
      let sourceFiles: ContractFile[] | undefined;
      if (row.sourceFiles) {
        try {
          sourceFiles = JSON.parse(row.sourceFiles);
        } catch {
          // ignore malformed JSON
        }
      }
      // Restore the persisted facet list (EIP-2535 diamonds). Rows written
      // before the column existed have NULL here — read that back as
      // undefined rather than failing the whole cache hit.
      let implementationAddresses: Address[] | undefined;
      if (row.implementationAddresses) {
        try {
          const parsed: unknown = JSON.parse(row.implementationAddresses);
          if (Array.isArray(parsed)) {
            const addresses = parsed.filter(
              (value): value is Address => typeof value === 'string' && isValidAddress(value),
            );
            if (addresses.length > 0) {
              implementationAddresses = addresses;
            }
          }
        } catch {
          // ignore malformed JSON
        }
      }
      return {
        chainId: row.chainId,
        address: row.address,
        name: row.contractName ?? undefined,
        compilerVersion: row.compilerVersion ?? undefined,
        evmVersion: row.evmVersion ?? undefined,
        optimizationEnabled: row.optimizationUsed ?? undefined,
        optimizationRuns: row.runs ?? undefined,
        sourceCode: row.sourceCode ?? '',
        sourceFiles,
        abi: row.abi ?? '',
        constructorArguments: row.constructorArguments ?? undefined,
        verificationStatus: row.isVerified ? 'verified' : 'unverified',
        verificationSource:
          (row.verificationSource as
            'sourcify' | 'blockscan' | 'manual' | 'local-compile' | 'unknown') ?? 'unknown',
        verifiedAt: row.verificationDate ?? undefined,
        lastChecked: row.lastUpdated ?? new Date(),
        isProxy: row.proxy ? true : false,
        proxyType: (row.proxy as ProxyType) ?? undefined,
        implementationAddress: row.implementation ?? undefined,
        implementationAddresses,
      };
    } catch (error) {
      // A cache miss is null; a cache that could not be READ is not. This
      // is the failure that made getContractSource answer "no deployed
      // code" (404 not_a_contract) for a real contract whenever DuckDB was
      // unhappy. Malformed stored JSON above still degrades on its own.
      logger.error({ err: error }, 'Database query error');
      throw error;
    }
  }

  // The READ path's cache write. A source that was just fetched from a
  // verifier is an ANSWER; persisting it is an optimization. If the row
  // write fails (a locked store, a conversion error on one column) the
  // request must still serve what it read — before this, the rejection
  // escaped getContractSource and routes/contracts.ts answered 500
  // 'Failed to get contract source' for a contract whose verified ABI the
  // verifier had just returned, even though the next request would have
  // re-fetched it happily. The explicit write APIs
  // (saveManualVerification / saveLocalCompileVerification) keep calling
  // saveToDatabase directly: there the row IS the requested result, so a
  // failed write must be reported, not swallowed.
  private async cacheSource(contractSource: ContractSource): Promise<void> {
    try {
      await this.saveToDatabase(contractSource);
    } catch (error) {
      logger.warn(
        { err: error, chainId: contractSource.chainId, address: contractSource.address },
        'Failed to cache contract source; serving the fetched answer',
      );
    }
  }

  // Persist to the database
  private async saveToDatabase(contractSource: ContractSource): Promise<void> {
    try {
      const implAddress: `0x${string}` | null = contractSource.implementationAddress
        ? checksumAddress(contractSource.implementationAddress)
        : null;

      const constructorArgs: `0x${string}` | null = contractSource.constructorArguments?.startsWith(
        '0x',
      )
        ? (contractSource.constructorArguments as `0x${string}`)
        : null;

      const sourceFilesJson = contractSource.sourceFiles?.length
        ? JSON.stringify(contractSource.sourceFiles)
        : null;

      // Facet list (EIP-2535 diamonds): persisted so a cache hit keeps the
      // multi-implementation view instead of degrading to facet[0].
      const implementationAddressesJson = contractSource.implementationAddresses?.length
        ? JSON.stringify(contractSource.implementationAddresses)
        : null;

      await db
        .insert(contractSources)
        .values({
          chainId: contractSource.chainId,
          address: contractSource.address,
          contractName: contractSource.name ?? null,
          compilerVersion: contractSource.compilerVersion ?? null,
          evmVersion: contractSource.evmVersion ?? null,
          optimizationUsed: contractSource.optimizationEnabled ?? null,
          runs: contractSource.optimizationRuns ?? null,
          sourceCode: contractSource.sourceCode ?? null,
          sourceFiles: sourceFilesJson,
          abi: contractSource.abi ?? null,
          constructorArguments: constructorArgs,
          isVerified: contractSource.verificationStatus === 'verified',
          verificationSource: contractSource.verificationSource ?? null,
          proxy: contractSource.proxyType ?? null,
          implementation: implAddress,
          implementationAddresses: implementationAddressesJson,
          verificationDate: contractSource.verifiedAt ?? new Date(),
          lastUpdated: contractSource.lastChecked ?? new Date(),
        })
        .onConflictDoUpdate({
          target: [contractSources.chainId, contractSources.address],
          set: {
            contractName: contractSource.name ?? null,
            compilerVersion: contractSource.compilerVersion ?? null,
            evmVersion: contractSource.evmVersion ?? null,
            optimizationUsed: contractSource.optimizationEnabled ?? null,
            runs: contractSource.optimizationRuns ?? null,
            sourceCode: contractSource.sourceCode ?? null,
            sourceFiles: sourceFilesJson,
            abi: contractSource.abi ?? null,
            constructorArguments: constructorArgs,
            isVerified: contractSource.verificationStatus === 'verified',
            verificationSource: contractSource.verificationSource ?? null,
            proxy: contractSource.proxyType ?? null,
            implementation: implAddress,
            implementationAddresses: implementationAddressesJson,
            verificationDate: contractSource.verifiedAt ?? new Date(),
            lastUpdated: contractSource.lastChecked,
          },
        });
    } catch (error) {
      // The cache is an optimization; a failed WRITE degrades to a
      // re-fetch, not to a wrong answer. Swallowing it here meant a
      // database outage looked like a successful unverified lookup.
      logger.error({ err: error }, 'Failed to save contract source');
      throw error;
    }
  }

  private async saveProxyInfo(
    chainId: number,
    address: Address,
    proxyType: ProxyType | undefined,
    implementationAddress: Address | undefined,
  ): Promise<void> {
    try {
      const implAddress: `0x${string}` | null = implementationAddress
        ? checksumAddress(implementationAddress)
        : null;

      await db
        .update(contractSources)
        .set({
          proxy: proxyType ?? null,
          implementation: implAddress,
          lastUpdated: new Date(),
        })
        .where(and(eq(contractSources.chainId, chainId), eq(contractSources.address, address)));
    } catch (error) {
      logger.error({ err: error }, 'Failed to save proxy info');
    }
  }

  // Pushes a stale manual mark's TTL window forward after a Sourcify
  // re-probe missed, so the ~1/h probe cadence from isCacheValid holds
  // without re-writing the whole row.
  private async refreshManualMark(chainId: number, address: Address): Promise<void> {
    try {
      await db
        .update(contractSources)
        .set({ lastUpdated: new Date() })
        .where(
          and(
            eq(contractSources.chainId, chainId),
            eq(contractSources.address, checksumAddress(address)),
          ),
        );
    } catch (error) {
      logger.error({ err: error, chainId, address }, 'Failed to refresh manual mark timestamp');
    }
  }

  // Check whether the cache entry is still valid
  private isCacheValid(contractSource: ContractSource): boolean {
    const hoursDiff = ageHours(contractSource.lastChecked);

    // Cache TTL policy (see the *_CACHE_TTL_HOURS constants above):
    // - Verified non-proxy contracts: 30 days (source code cannot change)
    // - Verified proxies: 24 hours — the implementation address can change
    //   at any time via an upgrade, so "immutable" does not hold even for
    //   a verified proxy
    // - Unverified/partial contracts: 1 hour — they may get verified at
    //   Sourcify at any moment, and that motive dominates the proxy flag
    //   (an unverified proxy has no cached source an upgrade could stale)
    // - Manual marks: 1 hour — a local trust annotation is not an
    //   immutable fact, so the GET pipeline re-probes Sourcify on the
    //   unverified cadence and lets a real match supersede it
    let maxHours: number;

    if (contractSource.verificationSource === 'manual') {
      maxHours = UNVERIFIED_CACHE_TTL_HOURS;
    } else if (contractSource.verificationStatus === 'verified') {
      maxHours = contractSource.isProxy ? PROXY_CACHE_TTL_HOURS : VERIFIED_CACHE_TTL_HOURS;
    } else {
      maxHours = UNVERIFIED_CACHE_TTL_HOURS;
    }

    const isValid = hoursDiff < maxHours;

    if (!isValid) {
      logger.info(
        {
          address: contractSource.address,
          hoursDiff: hoursDiff.toFixed(1),
          maxHours,
          verificationStatus: contractSource.verificationStatus,
          isProxy: contractSource.isProxy ?? false,
        },
        'Cache expired',
      );
    }

    return isValid;
  }

  // Parse the ABI and extract function info
  async getContractFunctions(chainId: number, address: Address) {
    try {
      const contractSource = await this.getContractSource(chainId, address);
      if (!contractSource?.abi) {
        return { functions: [], events: [], errors: [] };
      }

      const abi = JSON.parse(contractSource.abi) as Array<AbiFunction | AbiEvent | AbiError>;

      const functions = abi.filter((item): item is AbiFunction => item.type === 'function');
      const events = abi.filter((item): item is AbiEvent => item.type === 'event');
      const errors = abi.filter((item): item is AbiError => item.type === 'error');

      return {
        functions: functions.map(f => ({
          name: f.name,
          type: f.stateMutability ?? 'nonpayable',
          inputs: f.inputs ?? [],
          outputs: f.outputs ?? [],
          signature: this.generateFunctionSignature(f),
        })),
        events: events.map(e => ({
          name: e.name,
          inputs: e.inputs ?? [],
          signature: this.generateEventSignature(e),
        })),
        errors: errors.map(e => ({
          name: e.name,
          inputs: e.inputs ?? [],
        })),
      };
    } catch (error) {
      // An empty function list is this endpoint's factual answer for a
      // contract with no functions (an unverified record's ABI really is
      // '[]'), so a failed read or unparseable stored ABI must not be
      // reported as one: rethrow and let the route answer 500.
      logger.error({ err: error }, 'Failed to parse contract ABI');
      throw error;
    }
  }

  // Generate function signatures
  private generateFunctionSignature(func: AbiFunction): string {
    const inputs = func.inputs?.map(input => input.type).join(', ') ?? '';
    return `${func.name}(${inputs})`;
  }

  // Generate event signatures
  private generateEventSignature(event: AbiEvent): string {
    const inputs = event.inputs?.map(input => input.type).join(', ') ?? '';
    return `${event.name}(${inputs})`;
  }

  // Get contract statistics
  async getContractStats(chainId: number) {
    try {
      const rows = await db
        .select({
          isVerified: contractSources.isVerified,
          count: sql`COUNT(*)`.as('count'),
        })
        .from(contractSources)
        .where(eq(contractSources.chainId, chainId))
        .groupBy(contractSources.isVerified);

      const stats = {
        total: 0,
        verified: 0,
        unverified: 0,
        partial: 0,
      };

      rows.forEach((row: { isVerified: boolean | null; count: unknown }) => {
        stats.total += Number(row.count);
        if (row.isVerified) {
          stats.verified = Number(row.count);
        } else {
          stats.unverified = Number(row.count);
        }
      });

      return stats;
    } catch (error) {
      // Zeroed stats are this endpoint's answer for a chain with nothing
      // cached; a failed COUNT must not look like one.
      logger.error({ err: error }, 'Failed to get contract stats');
      throw error;
    }
  }

  async clearCache(chainId: number, address: Address): Promise<void> {
    try {
      const formattedAddress = checksumAddress(address);

      await db
        .delete(contractSources)
        .where(
          and(eq(contractSources.chainId, chainId), eq(contractSources.address, formattedAddress)),
        );

      logger.info({ chainId, address: formattedAddress }, 'Cleared contract source cache');
    } catch (error) {
      logger.error({ err: error, chainId, address }, 'Failed to clear contract source cache');
    }
  }
}

export const contractSourceService = new ContractSourceService();
