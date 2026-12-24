import { contractInfo } from 'evmole';
import { db, storageLayouts } from '../database/init';
import { eq, and } from 'drizzle-orm';
import { createLogger } from '../server/logger';
import { checksumAddress } from '../util/address';
import {
  ageHours,
  negativeEntryFresh,
  NOT_FOUND_CACHE_TTL_HOURS,
} from '../util/negativeCache';
import { withTimeoutOrNull } from '../util/withTimeout';
import { rpcManager } from './RpcManager';
import type { Address } from 'viem';
import type {
  StorageLayout,
  StorageLayoutResponse,
  StorageMember,
  TypesMap,
} from '../types/storage';

const logger = createLogger('storage-layout-service');

const FETCHER_TIMEOUT_MS = 8_000;

type Fetcher = {
  explorers: Array<{ type: string; client: unknown; key?: string }>;
  solcDir: string;
  sources?: Array<{ type: string; client: unknown }>;
  chainId?: number;
};

type StorageFetcherModule = {
  create: (options?: Partial<Fetcher> & { etherscanApiKey?: string }) => Fetcher;
  fetchStorageLayout: (client: Fetcher, address: `0x${string}`) => Promise<StorageLayout>;
};

let storageFetcherModule: StorageFetcherModule | null = null;

async function getStorageFetcher(): Promise<StorageFetcherModule> {
  if (!storageFetcherModule) {
    const module = await import('storage-layout-fetcher');
    storageFetcherModule = module as StorageFetcherModule;
  }
  return storageFetcherModule;
}

const FETCHER_CACHE: Record<number, Fetcher> = {};

async function getFetcherForChain(chainId: number): Promise<Fetcher> {
  if (!FETCHER_CACHE[chainId]) {
    const fetcher = await getStorageFetcher();
    FETCHER_CACHE[chainId] = fetcher.create({ chainId });
  }
  return FETCHER_CACHE[chainId];
}

class StorageLayoutService {
  async getStorageLayout(chainId: number, address: Address): Promise<StorageLayoutResponse> {
    logger.info({ chainId, address }, 'Getting storage layout');

    try {
      const cached = await this.getFromDatabase(chainId, address);
      if (cached) {
        logger.info({ chainId, address }, 'Found cached storage layout');
        return { found: true, layout: cached.layout, source: cached.source };
      }
    } catch (error) {
      if (error instanceof Error && error.message === 'CACHED_NOT_FOUND') {
        return { found: false, error: 'Storage layout not available for this contract' };
      }
      logger.warn({ err: error }, 'Database lookup failed, continuing with API fetch');
    }

    let answered = false;

    const fetcherOutcome = await withTimeoutOrNull(
      this.fetchFromStorageLayoutFetcher(chainId, address),
      FETCHER_TIMEOUT_MS,
    );
    if (fetcherOutcome === null) {
      logger.warn({ chainId, address }, 'storage-layout-fetcher timed out');
    } else if (fetcherOutcome.failed) {
      logger.warn({ chainId, address }, 'storage-layout-fetcher failed');
    } else if (fetcherOutcome.layout) {
      logger.info(
        { chainId, address, count: fetcherOutcome.layout.storage.length },
        'Fetched storage layout from explorer',
      );
      await this.saveToDatabase(chainId, address, fetcherOutcome.layout, 'fetcher');
      return { found: true, layout: fetcherOutcome.layout, source: 'fetcher' };
    } else {
      answered = true;
    }

    const evmoleOutcome = await this.fetchFromEvmole(chainId, address);
    if (evmoleOutcome.failed) {
      logger.warn({ chainId, address }, 'evmole fallback could not answer');
    } else if (evmoleOutcome.layout) {
      logger.info(
        { chainId, address, count: evmoleOutcome.layout.storage.length },
        'Fetched storage layout from evmole',
      );
      await this.saveToDatabase(chainId, address, evmoleOutcome.layout, 'evmole');
      return { found: true, layout: evmoleOutcome.layout, source: 'evmole' };
    } else {
      answered = true;
    }

    if (!answered) {
      logger.error({ chainId, address }, 'Storage layout lookup failed: no source answered');
      return { found: false, lookupFailed: true, error: 'Storage layout lookup failed' };
    }

    logger.info({ chainId, address }, 'No storage layout found from any source');
    await this.cacheNotFound(chainId, address);

    return { found: false, error: 'Storage layout not available for this contract' };
  }

  private async fetchFromStorageLayoutFetcher(
    chainId: number,
    address: Address,
  ): Promise<{ layout: StorageLayout | null; failed: boolean }> {
    try {
      const fetcherModule = await getStorageFetcher();
      const fetcher = await getFetcherForChain(chainId);

      const layout = await fetcherModule.fetchStorageLayout(fetcher, address);

      if (layout?.storage && Array.isArray(layout.storage)) {
        return {
          layout: { storage: layout.storage, types: layout.types },
          failed: false,
        };
      }

      return { layout: null, failed: false };
    } catch (error) {
      logger.warn({ err: error, chainId, address }, 'fetchFromStorageLayoutFetcher error');
      return { layout: null, failed: true };
    }
  }

  private async fetchFromEvmole(
    chainId: number,
    address: Address,
  ): Promise<{ layout: StorageLayout | null; failed: boolean }> {
    const client = await rpcManager.getClient(chainId);
    if (!client) {
      logger.warn({ chainId }, 'No RPC client for evmole');
      return { layout: null, failed: true };
    }

    try {
      const bytecode = await client.getCode({ address });

      if (!bytecode || bytecode === '0x') {
        logger.warn({ chainId, address }, 'No bytecode found for evmole');
        return { layout: null, failed: false };
      }

      const info = contractInfo(bytecode, { storage: true });

      if (!info.storage || info.storage.length === 0) {
        logger.warn({ chainId, address }, 'No storage layout found by evmole');
        return { layout: null, failed: false };
      }

      const typesMap: TypesMap = {};
      const storage: StorageMember[] = info.storage.map(
        (record: { slot: string; offset: number; type: string }, index: number) => {
          const typeKey = record.type;
          if (!typesMap[typeKey]) {
            typesMap[typeKey] = {
              encoding: 'inplace',
              label: typeKey,
              numberOfBytes: '32',
            };
          }

          return {
            astId: index,
            contract: '',
            label: `var_${index}`,
            offset: record.offset,
            // evmole 0.9.3 returns hex slot strings (e.g. "0000…0001"); StorageMember models the slot as a numeric string.
            slot: record.slot as `${number}`,
            type: typeKey,
          };
        },
      );

      return { layout: { storage, types: typesMap }, failed: false };
    } catch (error) {
      logger.error({ err: error, chainId, address }, 'evmole failed');
      return { layout: null, failed: true };
    }
  }

  // Upserts the (chain, address) layout row; `layout` is layout JSON or the NOT_FOUND sentinel.
  private async upsertLayout(
    chainId: number,
    formattedAddress: Address,
    layout: string,
    source: string | null,
  ): Promise<void> {
    await db
      .insert(storageLayouts)
      .values({
        chainId,
        address: formattedAddress,
        layout,
        source,
        isProxy: false,
        implementationAddress: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [storageLayouts.chainId, storageLayouts.address],
        set: { layout, source, updatedAt: new Date() },
      });
  }

  async saveToDatabase(
    chainId: number,
    address: Address,
    layout: StorageLayout,
    source: string,
  ): Promise<void> {
    try {
      const formattedAddress = checksumAddress(address);

      await this.upsertLayout(chainId, formattedAddress, JSON.stringify(layout), source);

      logger.info(
        { chainId, address: formattedAddress, source },
        'Saved storage layout to database',
      );
    } catch (error) {
      logger.error({ err: error, chainId, address }, 'Failed to save storage layout to database');
    }
  }

  async getFromDatabase(
    chainId: number,
    address: Address,
  ): Promise<{ layout: StorageLayout; source: 'fetcher' | 'evmole' } | null> {
    const formattedAddress = checksumAddress(address);

    const rows = await db
      .select()
      .from(storageLayouts)
      .where(and(eq(storageLayouts.chainId, chainId), eq(storageLayouts.address, formattedAddress)))
      .limit(1);

    if (rows.length === 0) {
      return null;
    }

    const row = rows[0];

    if (row.layout === 'NOT_FOUND') {
      if (negativeEntryFresh(row.updatedAt, NOT_FOUND_CACHE_TTL_HOURS)) {
        throw new Error('CACHED_NOT_FOUND');
      }

      logger.info(
        { chainId, address: formattedAddress, ageHours: ageHours(row.updatedAt).toFixed(1) },
        'Cached NOT_FOUND entry expired, removing row',
      );
      await db
        .delete(storageLayouts)
        .where(
          and(eq(storageLayouts.chainId, chainId), eq(storageLayouts.address, formattedAddress)),
        );
      return null;
    }

    try {
      const layout = JSON.parse(row.layout) as StorageLayout;
      return {
        layout,
        source: (row.source as 'fetcher' | 'evmole') ?? 'fetcher',
      };
    } catch {
      logger.error({ chainId, address }, 'Failed to parse cached storage layout');
      return null;
    }
  }

  async cacheNotFound(chainId: number, address: Address): Promise<void> {
    try {
      const formattedAddress = checksumAddress(address);

      await this.upsertLayout(chainId, formattedAddress, 'NOT_FOUND', null);

      logger.debug({ chainId, address: formattedAddress }, 'Cached "not found" entry');
    } catch (error) {
      logger.warn({ err: error, chainId, address }, 'Failed to cache "not found" entry');
    }
  }

  async clearCache(chainId: number, address: Address): Promise<void> {
    try {
      const formattedAddress = checksumAddress(address);

      await db
        .delete(storageLayouts)
        .where(
          and(eq(storageLayouts.chainId, chainId), eq(storageLayouts.address, formattedAddress)),
        );

      logger.info({ chainId, address: formattedAddress }, 'Cleared storage layout cache');
    } catch (error) {
      logger.error({ err: error, chainId, address }, 'Failed to clear storage layout cache');
    }
  }
}

export const storageLayoutService = new StorageLayoutService();
