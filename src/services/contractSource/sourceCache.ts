import { db, contractCreationInfo, contractSources } from '../../database/init';
import { eq, and } from 'drizzle-orm';
import { createLogger } from '../../server/logger';
import { checksumAddress, isValidAddress } from '../../util/address';
import { ageHours } from '../../util/negativeCache';
import type { Address } from 'viem';
import type { ContractFile, ProxyType, VerificationSource } from '@/types/contractSource';
import type { ContractCreationInfo, ContractSource } from './types';

const creationInfoKey = (chainId: number, address: Address) =>
  and(eq(contractCreationInfo.chainId, chainId), eq(contractCreationInfo.address, address));

const findCreationInfoRow = async (chainId: number, address: Address) =>
  (await db.select().from(contractCreationInfo).where(creationInfoKey(chainId, address)).limit(1))[0];

const logger = createLogger('contract-source-service');

export const VERIFIED_CACHE_TTL_HOURS = 24 * 30;
export const PROXY_CACHE_TTL_HOURS = 24;
export const UNVERIFIED_CACHE_TTL_HOURS = 1;
export const CREATION_FAILURE_CACHE_TTL_HOURS = 24;

export async function getCachedCreationInfo(
  chainId: number,
  address: Address,
): Promise<ContractCreationInfo | null> {
  try {
    const row = await findCreationInfoRow(chainId, address);

    if (!row) {
      return null;
    }

    if (!row.creationTxHash) {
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
        throw new Error(`CACHED_FAILURE:${row.creationMethod ?? 'unknown'}`);
      }

      logger.info(
        {
          address,
          reason: row.creationMethod ?? 'unknown',
          ageHours: failureAgeHours.toFixed(1),
        },
        'Cached failed search expired, removing entry',
      );
      await db.delete(contractCreationInfo).where(creationInfoKey(chainId, address));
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
    if (error instanceof Error && error.message.startsWith('CACHED_FAILURE:')) {
      throw error;
    }
    logger.warn({ err: error, address }, 'Failed to get cached creation info');
    return null;
  }
}

export async function cacheCreationInfo(
  chainId: number,
  address: Address,
  creationInfo: ContractCreationInfo,
): Promise<void> {
  try {
    if (await findCreationInfoRow(chainId, address)) {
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
  }
}

export async function cacheFailedSearch(
  chainId: number,
  address: Address,
  reason: string,
): Promise<void> {
  try {
    if (await findCreationInfoRow(chainId, address)) {
      return;
    }

    await db.insert(contractCreationInfo).values({
      chainId,
      address,
      creationTxHash: null,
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

export async function getFromDatabase(chainId: number, address: Address): Promise<ContractSource | null> {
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
      verificationSource: (row.verificationSource as VerificationSource) ?? 'unknown',
      verifiedAt: row.verificationDate ?? undefined,
      lastChecked: row.lastUpdated ?? new Date(),
      isProxy: row.proxy ? true : false,
      proxyType: (row.proxy as ProxyType) ?? undefined,
      implementationAddress: row.implementation ?? undefined,
      implementationAddresses,
    };
  } catch (error) {
    logger.error({ err: error }, 'Database query error');
    throw error;
  }
}

export async function saveToDatabase(contractSource: ContractSource): Promise<void> {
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

    const implementationAddressesJson = contractSource.implementationAddresses?.length
      ? JSON.stringify(contractSource.implementationAddresses)
      : null;

    const row: typeof contractSources.$inferInsert = {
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
    };

    await db
      .insert(contractSources)
      .values(row)
      .onConflictDoUpdate({
        target: [contractSources.chainId, contractSources.address],
        set: { ...row, lastUpdated: contractSource.lastChecked },
      });
  } catch (error) {
    logger.error({ err: error }, 'Failed to save contract source');
    throw error;
  }
}

export async function saveProxyInfo(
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

export async function refreshManualMark(chainId: number, address: Address): Promise<void> {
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

export function isCacheValid(contractSource: ContractSource): boolean {
  const hoursDiff = ageHours(contractSource.lastChecked);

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
