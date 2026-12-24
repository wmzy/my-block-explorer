import { eq } from 'drizzle-orm';
import {
  allIndexedTxSources,
  indexedTxSourceFor,
  type IndexedTxSource,
} from '../config/indexedSources';
import { addressIndexSources, db } from '../database/init';
import { createLogger } from '../server/logger';
import { toIsoTimestamp } from '../util/dbTime';
import { errorMessage } from '../util/errorHandler';
import { fetchWithTimeout } from '../util/fetchWithTimeout';
import { classifyTxListResponse } from './IndexedTxService';

// Per-chain address-history index source configuration.
//
// Storage: DuckDB table `address_index_sources` (chain_id PK, base_url, host, timestamps)
// added in migration 0023. The env var INDEXER_TX_APIS stays supported as a fallback for
// chains without a DB row; a DB row always wins for its chain.
//
// External indexed history is never stored (decision 2): only the source configuration
// lives in DuckDB. Every address-history read asks the configured source live and falls
// back to the RPC heuristic when the source fails or answers outside the contract.

const logger = createLogger('address-index-source-service');

const PROBE_TIMEOUT_MS = 10_000;
const PROBE_ADDRESS = '0x000000000000000000000000000000000000dEaD';

export type IndexedSourceOrigin = 'db' | 'env';

export type ConfiguredIndexSource = {
  chainId: number;
  baseUrl: string;
  host: string;
  origin: IndexedSourceOrigin;
  updatedAt?: string;
};

export type IndexSourceProbeResult =
  | { ok: true; latencyMs: number }
  | { ok: false; reason: string };

export type IndexSourceUpsertResult =
  | { ok: true; action: 'created' | 'replaced'; source: ConfiguredIndexSource }
  | { ok: false; reason: string };

export type IndexSourceRemoveResult = {
  removed: boolean;
  envManaged: boolean;
};

export type AddressIndexSourceService = {
  listEffective(): Promise<ConfiguredIndexSource[]>;
  sourceForChain(chainId: number): Promise<IndexedTxSource | null>;
  probe(baseUrl: string, probeAddress?: string): Promise<IndexSourceProbeResult>;
  upsert(
    chainId: number,
    baseUrl: string,
    options?: { probeAddress?: string },
  ): Promise<IndexSourceUpsertResult>;
  remove(chainId: number): Promise<IndexSourceRemoveResult>;
};

export type AddressIndexSourceServiceDeps = {
  db: typeof import('../database/init').db;
  now?: () => number;
};

export function createAddressIndexSourceService(
  deps: AddressIndexSourceServiceDeps,
): AddressIndexSourceService {
  const { db } = deps;
  const now = deps.now ?? Date.now;

  const rowColumns = {
    chainId: addressIndexSources.chainId,
    baseUrl: addressIndexSources.baseUrl,
    host: addressIndexSources.host,
    updatedAt: addressIndexSources.updatedAt,
  };
  const readRow = (chainId: number) =>
    db.select(rowColumns).from(addressIndexSources).where(eq(addressIndexSources.chainId, chainId))
      .limit(1);

  const probe = async (
    baseUrl: string,
    probeAddress?: string,
  ): Promise<IndexSourceProbeResult> => {
    let url: URL;
    try {
      url = new URL(baseUrl);
    } catch {
      return { ok: false, reason: 'url must be a valid absolute URL' };
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return { ok: false, reason: 'url must use the http or https protocol' };
    }
    url.searchParams.set('module', 'account');
    url.searchParams.set('action', 'txlist');
    url.searchParams.set('address', probeAddress ?? PROBE_ADDRESS);
    url.searchParams.set('page', '1');
    url.searchParams.set('offset', '1');
    url.searchParams.set('sort', 'desc');

    const startedAt = now();
    try {
      const response = await fetchWithTimeout(
        url.toString(),
        { headers: { accept: 'application/json' } },
        PROBE_TIMEOUT_MS,
      );
      if (!response.ok) return { ok: false, reason: `HTTP ${response.status}` };

      let body: unknown;
      try {
        body = await response.json();
      } catch {
        return { ok: false, reason: 'Response was not valid JSON' };
      }

      // Measured once the envelope is verified: the latency a real page read would pay.
      const latencyMs = Math.max(0, now() - startedAt);
      const classified = classifyTxListResponse(body);
      if (classified.kind === 'error') return { ok: false, reason: classified.message };
      return { ok: true, latencyMs };
    } catch (error) {
      return { ok: false, reason: errorMessage(error) };
    }
  };

  return {
    listEffective: async () => {
      const rows = await db.select(rowColumns).from(addressIndexSources);
      const sources: ConfiguredIndexSource[] = rows.map(row => {
        const updatedAt = toIsoTimestamp(row.updatedAt);
        return {
          chainId: row.chainId,
          baseUrl: row.baseUrl,
          host: row.host,
          origin: 'db',
          ...(updatedAt ? { updatedAt } : {}),
        };
      });

      const dbChains = new Set(rows.map(row => row.chainId));
      for (const [chainId, source] of allIndexedTxSources()) {
        if (dbChains.has(chainId)) continue;
        sources.push({
          chainId,
          baseUrl: source.baseUrl,
          host: source.host,
          origin: 'env',
        });
      }
      return sources.sort((a, b) => a.chainId - b.chainId);
    },

    sourceForChain: async chainId => {
      try {
        const rows = await readRow(chainId);
        if (rows.length > 0) return { baseUrl: rows[0].baseUrl, host: rows[0].host };
      } catch (error) {
        logger.warn(
          { err: error, chainId },
          'Index source table unreadable; falling back to INDEXER_TX_APIS',
        );
      }
      return indexedTxSourceFor(chainId);
    },

    probe,

    upsert: async (chainId, baseUrl, options) => {
      const probed = await probe(baseUrl, options?.probeAddress);
      // Probe-first: a source that fails the contract is never written, so a typo
      // cannot silently replace a working source.
      if (!probed.ok) return { ok: false, reason: probed.reason };

      const host = new URL(baseUrl).host;
      const timestamp = new Date(now());
      const existing = await readRow(chainId);
      const action = existing.length > 0 ? 'replaced' : 'created';

      if (existing.length > 0) {
        await db
          .update(addressIndexSources)
          .set({ baseUrl, host, updatedAt: timestamp })
          .where(eq(addressIndexSources.chainId, chainId));
      } else {
        await db.insert(addressIndexSources).values({
          chainId,
          baseUrl,
          host,
          createdAt: timestamp,
          updatedAt: timestamp,
        });
      }

      return {
        ok: true,
        action,
        source: {
          chainId,
          baseUrl,
          host,
          origin: 'db',
          updatedAt: timestamp.toISOString(),
        },
      };
    },

    remove: async chainId => {
      const existing = await readRow(chainId);
      if (existing.length > 0) {
        await db.delete(addressIndexSources).where(eq(addressIndexSources.chainId, chainId));
        return { removed: true, envManaged: false };
      }
      return { removed: false, envManaged: indexedTxSourceFor(chainId) !== null };
    },
  };
}

export const addressIndexSourceService: AddressIndexSourceService =
  createAddressIndexSourceService({ db });
