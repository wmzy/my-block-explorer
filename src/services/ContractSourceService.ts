import { rpcManager } from './RpcManager';
import { db, contractSources } from '../database/init';
import { eq, and, sql } from 'drizzle-orm';
import { createLogger } from '../server/logger';

const logger = createLogger('contract-source-service');
import { addressEquals, checksumAddress, codeVerdict } from '../util/address';
import { withTimeoutOrNull } from '../util/withTimeout';
import type { Address } from 'viem';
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

// Helpers and cache read/write live in ./contractSource; the private
// methods below delegate to them so instance dispatch (spies included)
// is unchanged.
import {
  getCachedCreationInfo,
  cacheCreationInfo,
  cacheFailedSearch,
  getFromDatabase,
  saveToDatabase,
  saveProxyInfo,
  refreshManualMark,
  isCacheValid,
} from './contractSource/sourceCache';
import { findContractCreationBlock, findContractCreationTransaction } from './contractSource/creationBlock';
import { buildSourceBundle, fetchFromBlockscan } from './contractSource/sourceFetch';
import {
  MAX_PROXY_RESOLUTION_DEPTH,
  freshResolutionState,
  resolutionKey,
  childResolutionState,
  IMPLEMENTATION_ABI,
  MASTER_COPY_ABI,
  isValidResultAddress,
  mapSourcifyProxyType,
} from './contractSource/proxyDetection';
import { generateFunctionSignature, generateEventSignature } from './contractSource/abiUtils';
import type { ProxyResolutionState } from './contractSource/proxyDetection';
import type { AbiError, AbiEvent, AbiFunction } from './contractSource/abiUtils';
import type { ContractCreationInfo, ContractFile, ContractSource, ProxyType } from './contractSource/types';

// Public surface of this module — unchanged names, unchanged path.
export {
  VERIFIED_CACHE_TTL_HOURS,
  PROXY_CACHE_TTL_HOURS,
  UNVERIFIED_CACHE_TTL_HOURS,
  CREATION_FAILURE_CACHE_TTL_HOURS,
} from './contractSource/sourceCache';
export { MAX_PROXY_RESOLUTION_DEPTH } from './contractSource/proxyDetection';
export type { ProxyType, ContractFile, ContractSource, ContractCreationInfo } from './contractSource/types';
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

  private async getCachedCreationInfo(
    chainId: number,
    address: Address,
  ): Promise<ContractCreationInfo | null> {
    return getCachedCreationInfo(chainId, address);
  }

  private async cacheCreationInfo(
    chainId: number,
    address: Address,
    creationInfo: ContractCreationInfo,
  ): Promise<void> {
    return cacheCreationInfo(chainId, address, creationInfo);
  }

  private async cacheFailedSearch(
    chainId: number,
    address: Address,
    reason: string,
  ): Promise<void> {
    return cacheFailedSearch(chainId, address, reason);
  }

  private async findContractCreationBlock(
    chainId: number,
    address: Address,
  ): Promise<number | null> {
    return findContractCreationBlock(chainId, address);
  }

  private async findContractCreationTransaction(
    chainId: number,
    contractAddress: Address,
    blockNumber: number,
  ): Promise<ContractCreationInfo | null> {
    return findContractCreationTransaction(chainId, contractAddress, blockNumber);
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
    return mapSourcifyProxyType(sourcifyType);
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

  private async fetchFromBlockscan(
    chainId: number,
    address: Address,
  ): Promise<ContractSource | null> {
    return fetchFromBlockscan(chainId, address);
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

  private async getFromDatabase(chainId: number, address: Address): Promise<ContractSource | null> {
    return getFromDatabase(chainId, address);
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

  private async saveToDatabase(contractSource: ContractSource): Promise<void> {
    return saveToDatabase(contractSource);
  }

  private async saveProxyInfo(
    chainId: number,
    address: Address,
    proxyType: ProxyType | undefined,
    implementationAddress: Address | undefined,
  ): Promise<void> {
    return saveProxyInfo(chainId, address, proxyType, implementationAddress);
  }

  private async refreshManualMark(chainId: number, address: Address): Promise<void> {
    return refreshManualMark(chainId, address);
  }

  private isCacheValid(contractSource: ContractSource): boolean {
    return isCacheValid(contractSource);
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

  private generateFunctionSignature(func: AbiFunction): string {
    return generateFunctionSignature(func);
  }

  private generateEventSignature(event: AbiEvent): string {
    return generateEventSignature(event);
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
