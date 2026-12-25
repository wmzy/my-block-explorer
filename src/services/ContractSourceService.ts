import { rpcManager } from './RpcManager';
import { db, contractSources } from '../database/init';
import { eq, and, sql } from 'drizzle-orm';
import { createLogger } from '../server/logger';

const logger = createLogger('contract-source-service');
import { checksumAddress, codeVerdict } from '../util/address';
import { withTimeoutOrNull } from '../util/withTimeout';
import type { Address } from 'viem';
import { fetchWithTimeout } from '../util/fetchWithTimeout';
import { decodeEip7702Delegate, detectProxyOnChain } from '../util/proxyDetection';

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
  mapSourcifyProxyType,
  proxyTypeForKind,
} from './contractSource/proxyDetection';
import type { ProxyInfo, ProxyInfoExtras } from './contractSource/proxyDetection';
import { generateFunctionSignature, generateEventSignature } from './contractSource/abiUtils';
import { extractSourcifySourceMap } from './contractSource/sourceMap';
import type { ProxyResolutionState } from './contractSource/proxyDetection';
import type { AbiError, AbiEvent, AbiFunction } from './contractSource/abiUtils';
import type { ContractFile, ContractSourceMap, ProxyType } from '@/types/contractSource';
import type { ContractCreationInfo, ContractSource } from './contractSource/types';

export {
  VERIFIED_CACHE_TTL_HOURS,
  PROXY_CACHE_TTL_HOURS,
  UNVERIFIED_CACHE_TTL_HOURS,
  CREATION_FAILURE_CACHE_TTL_HOURS,
} from './contractSource/sourceCache';
export { MAX_PROXY_RESOLUTION_DEPTH } from './contractSource/proxyDetection';
export type { ContractSource, ContractCreationInfo } from './contractSource/types';
export class ContractSourceService {
  async getContractCreationInfo(
    chainId: number,
    address: Address,
  ): Promise<ContractCreationInfo | null> {
    logger.info({ address, chainId }, 'Starting contract creation search');

    try {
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
          return null;
        }
        logger.warn({ err: error, address }, 'Cache check failed');
      }

      logger.info({ address }, 'Step 2: Checking if address is a contract');
      const isContract = await this.isContractAddress(chainId, address);
      logger.info({ address, isContract }, 'Contract check result');

      if (!isContract) {
        logger.info({ address }, 'Address is not a contract');
        await this.cacheFailedSearch(chainId, address, 'not_a_contract');
        return null;
      }

      logger.info({ address }, 'Step 3: Starting binary search for creation block');
      const creationBlock = await this.findContractCreationBlock(chainId, address);
      logger.info({ address, creationBlock }, 'Binary search result');

      if (creationBlock === null) {
        logger.info({ address }, 'Could not find creation block');
        await this.cacheFailedSearch(chainId, address, 'creation_block_not_found');
        return null;
      }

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
        await this.cacheFailedSearch(chainId, address, 'creation_transaction_not_found');
        return null;
      }

      logger.info(
        { address, txHash: creationTx.txHash, blockNumber: creationTx.blockNumber },
        'Successfully found creation info',
      );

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

      let eip7702Delegate: Address | null = null;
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
        eip7702Delegate = decodeEip7702Delegate(code);
      } catch (error) {
        logger.warn(
          { err: error, chainId, address },
          'On-chain code check failed; falling back to unverified',
        );
      }

      if (eip7702Delegate) {
        const delegateContract = await this.getContractSource(
          chainId,
          eip7702Delegate,
          childResolutionState(state),
        ).catch((error: unknown) => {
          logger.warn(
            { err: error, chainId, delegate: eip7702Delegate },
            'Delegated implementation source unavailable; serving the delegation alone',
          );
          return null;
        });
        const delegatedContract: ContractSource = {
          chainId,
          address,
          sourceCode: '',
          abi: '[]',
          verificationStatus: 'unverified',
          verificationSource: 'unknown',
          lastChecked: new Date(),
          isProxy: true,
          proxyType: 'eip7702',
          implementationAddress: eip7702Delegate,
          ...(delegateContract ? { implementationContract: delegateContract } : {}),
        };
        await this.cacheSource(delegatedContract);
        return delegatedContract;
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
      logger.error({ err: error, chainId, address }, 'Failed to get contract source');
      throw error;
    }
  }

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

  async saveLocalCompileVerification(
    chainId: number,
    address: Address,
    input: {
      name: string;
      abi: string;
      sourceFiles: ContractFile[];
      sourceCode: string;
      sourceMap?: ContractSourceMap;
      compilerVersion: string;
      optimizationEnabled?: boolean;
      optimizationRuns?: number;
      evmVersion?: string;
    },
    verificationSource: 'local-compile' | 'artifact' = 'local-compile',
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
      ...(input.sourceMap !== undefined ? { sourceMap: input.sourceMap } : {}),
      abi: input.abi,
      verificationStatus: 'verified',
      verificationSource,
      verifiedAt: now,
      lastChecked: now,
    };
    await this.saveToDatabase(source);
    return source;
  }

  async getStoredSource(chainId: number, address: Address): Promise<ContractSource | null> {
    return this.getFromDatabase(chainId, address);
  }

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

  private async fetchFromSourcify(
    chainId: number,
    address: Address,
    state: ProxyResolutionState = freshResolutionState(),
  ): Promise<ContractSource | null> {
    try {
      const baseUrl = 'https://sourcify.dev/server/v2';
      const contractUrl = `${baseUrl}/contract/${chainId}/${address}?fields=abi,sources,compilation,proxyResolution,runtimeBytecode,creationBytecode,sourceIds`;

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

      const sourceMap = extractSourcifySourceMap(data);
      const result: ContractSource = {
        chainId,
        address,
        name: contractName,
        compilerVersion,
        sourceCode,
        sourceFiles,
        ...(sourceMap !== undefined ? { sourceMap } : {}),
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

  private async enhanceWithProxyInfo(
    contract: ContractSource,
    proxyInfo?: ProxyInfo,
    state: ProxyResolutionState = freshResolutionState(),
  ): Promise<ContractSource> {
    try {
      if (!proxyInfo) {
        if (contract.isProxy && contract.implementationAddress) {
          proxyInfo = {
            isProxy: true,
            proxyType: contract.proxyType,
            implementationAddress: contract.implementationAddress,
            ...(contract.implementationAddresses?.length
              ? { implementationAddresses: contract.implementationAddresses }
              : {}),
            ...(contract.conflictingImplementations?.length
              ? { conflictingImplementations: contract.conflictingImplementations }
              : {}),
          };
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

      const proxyExtras: ProxyInfoExtras = {
        implementationAddresses: proxyInfo.implementationAddresses,
        conflictingImplementations: proxyInfo.conflictingImplementations,
      };
      await this.saveProxyInfo(
        contract.chainId,
        contract.address,
        proxyInfo.proxyType,
        proxyInfo.implementationAddress,
        proxyExtras,
      );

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
        ...(proxyInfo.implementationAddresses?.length
          ? { implementationAddresses: proxyInfo.implementationAddresses }
          : {}),
        ...(proxyInfo.conflictingImplementations?.length
          ? { conflictingImplementations: proxyInfo.conflictingImplementations }
          : {}),
      };
    } catch (error) {
      logger.error({ err: error }, 'Failed to enhance with proxy info');
      return contract;
    }
  }

  private async detectProxy(chainId: number, address: Address): Promise<ProxyInfo> {
    const detected = await withTimeoutOrNull(this._detectProxyImpl(chainId, address), 15_000);
    return detected ?? { isProxy: false };
  }

  private async _detectProxyImpl(chainId: number, address: Address): Promise<ProxyInfo> {
    try {
      const isContract = await this.isContractAddress(chainId, address);
      if (!isContract) {
        return { isProxy: false };
      }

      const client = await rpcManager.getClient(chainId);
      const detected = await detectProxyOnChain(client, address, {
        isContract: candidate => this.isContractAddress(chainId, candidate),
        beaconFallbackToBeaconAddress: true,
      });
      if (!detected) {
        return { isProxy: false };
      }

      return {
        isProxy: true,
        proxyType: proxyTypeForKind(detected.kind),
        ...(detected.implementation ? { implementationAddress: detected.implementation } : {}),
        ...(detected.facets && detected.facets.length > 0
          ? { implementationAddresses: detected.facets }
          : {}),
        ...(detected.conflicts && detected.conflicts.length > 0
          ? { conflictingImplementations: detected.conflicts }
          : {}),
      };
    } catch (error) {
      logger.error({ err: error }, 'Failed to detect proxy');
      return { isProxy: false };
    }
  }

  private async getFromDatabase(chainId: number, address: Address): Promise<ContractSource | null> {
    return getFromDatabase(chainId, address);
  }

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
    extras?: ProxyInfoExtras,
  ): Promise<void> {
    return saveProxyInfo(chainId, address, proxyType, implementationAddress, extras);
  }

  private async refreshManualMark(chainId: number, address: Address): Promise<void> {
    return refreshManualMark(chainId, address);
  }

  private isCacheValid(contractSource: ContractSource): boolean {
    return isCacheValid(contractSource);
  }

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
