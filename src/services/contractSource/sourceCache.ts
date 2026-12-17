import { db, contractCreationInfo, contractSources } from '../../database/init';
import { eq, and } from 'drizzle-orm';
import { createLogger } from '../../server/logger';
import { checksumAddress, isValidAddress } from '../../util/address';
import { ageHours } from '../../util/negativeCache';
import type { Address } from 'viem';
import type { ContractCreationInfo, ContractFile, ContractSource, ProxyType } from './types';

const logger = createLogger('contract-source-service');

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

// Load cached creation info from the database
export async function getCachedCreationInfo(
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
export async function cacheCreationInfo(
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
export async function cacheFailedSearch(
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

// Load cached contract info from the database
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

// Persist to the database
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

// Pushes a stale manual mark's TTL window forward after a Sourcify
// re-probe missed, so the ~1/h probe cadence from isCacheValid holds
// without re-writing the whole row.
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

// Check whether the cache entry is still valid
export function isCacheValid(contractSource: ContractSource): boolean {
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
