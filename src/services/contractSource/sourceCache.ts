import { db, contractCreationInfo, contractSources } from '../../database/init';
import { eq, and } from 'drizzle-orm';
import { createLogger } from '../../server/logger';
import { checksumAddress, isValidAddress } from '../../util/address';
import { ageHours } from '../../util/negativeCache';
import { parseContractSourceMap } from '../../util/sourceMap';
import type { Address } from 'viem';
import type { ContractFile, ProxyType, VerificationSource } from '@/types/contractSource';
import type {
  DetectedProxyKind,
  DetectedProxySignal,
  DetectedProxyVia,
} from '@/util/proxyDetection';
import type { ContractCreationInfo, ContractSource } from './types';
import type { ProxyInfoExtras } from './proxyDetection';

const PROXY_SIGNAL_KINDS: ReadonlySet<string> = new Set<DetectedProxyKind>([
  'eip1967',
  'eip1822',
  'beacon',
  'eip1167',
  'diamond',
  'gnosis-safe',
  'zeppelinos',
  'eip7702',
  'implementation-getter',
]);

const PROXY_SIGNAL_VIAS: ReadonlySet<string> = new Set<DetectedProxyVia>([
  'bytecode',
  'storage-slot',
  'beacon-slot',
  'getter',
  'loupe',
  'slot-zero',
]);

const ZERO_ADDRESS_RE = /^0x0{40}$/i;
const HEX_VALUE_RE = /^0x[0-9a-fA-F]*$/;

function parseProxySignal(value: unknown): DetectedProxySignal | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const record = value as Record<string, unknown>;
  const { kind, via, implementation } = record;
  if (typeof kind !== 'string' || !PROXY_SIGNAL_KINDS.has(kind)) {
    return null;
  }
  if (typeof via !== 'string' || !PROXY_SIGNAL_VIAS.has(via)) {
    return null;
  }
  if (
    typeof implementation !== 'string' ||
    ZERO_ADDRESS_RE.test(implementation) ||
    !isValidAddress(implementation)
  ) {
    return null;
  }
  const slot = record.slot;
  return {
    kind: kind as DetectedProxyKind,
    via: via as DetectedProxyVia,
    implementation: checksumAddress(implementation),
    ...(typeof slot === 'string' && HEX_VALUE_RE.test(slot) ? { slot: slot as `0x${string}` } : {}),
    ...(record.inferred === true ? { inferred: true } : {}),
  };
}

function parseConflictingImplementations(
  raw: string | null | undefined,
): DetectedProxySignal[] | undefined {
  if (!raw) {
    return undefined;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return undefined;
    }
    const signals: DetectedProxySignal[] = [];
    for (const entry of parsed) {
      const signal = parseProxySignal(entry);
      if (signal) {
        signals.push(signal);
      }
    }
    return signals.length > 0 ? signals : undefined;
  } catch {
    return undefined;
  }
}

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
    const conflictingImplementations = parseConflictingImplementations(
      row.conflictingImplementations,
    );
    const sourceMap = parseContractSourceMap(row.sourceMap);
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
      ...(sourceMap !== undefined ? { sourceMap } : {}),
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
      conflictingImplementations,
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

    const sourceMapJson = contractSource.sourceMap ? JSON.stringify(contractSource.sourceMap) : null;

    const implementationAddressesJson = contractSource.implementationAddresses?.length
      ? JSON.stringify(contractSource.implementationAddresses)
      : null;

    const conflictingImplementationsJson = contractSource.conflictingImplementations?.length
      ? JSON.stringify(contractSource.conflictingImplementations)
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
      sourceMap: sourceMapJson,
      abi: contractSource.abi ?? null,
      constructorArguments: constructorArgs,
      isVerified: contractSource.verificationStatus === 'verified',
      verificationSource: contractSource.verificationSource ?? null,
      proxy: contractSource.proxyType ?? null,
      implementation: implAddress,
      implementationAddresses: implementationAddressesJson,
      conflictingImplementations: conflictingImplementationsJson,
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
  extras?: ProxyInfoExtras,
): Promise<void> {
  try {
    const implAddress: `0x${string}` | null = implementationAddress
      ? checksumAddress(implementationAddress)
      : null;

    const setValues: {
      proxy: ProxyType | null;
      implementation: `0x${string}` | null;
      lastUpdated: Date;
      implementationAddresses?: string | null;
      conflictingImplementations?: string | null;
    } = {
      proxy: proxyType ?? null,
      implementation: implAddress,
      lastUpdated: new Date(),
    };
    if (extras) {
      setValues.implementationAddresses = extras.implementationAddresses?.length
        ? JSON.stringify(extras.implementationAddresses)
        : null;
      setValues.conflictingImplementations = extras.conflictingImplementations?.length
        ? JSON.stringify(extras.conflictingImplementations)
        : null;
    }

    await db
      .update(contractSources)
      .set(setValues)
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
