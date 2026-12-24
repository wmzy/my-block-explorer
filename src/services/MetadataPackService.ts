// Optional metadata packs (9.5): catalog listing, explicit user-triggered downloads,
// atomic replace/removal of the pack-owned rows, phishing lookup and the on-demand
// token logo file cache. Only the catalog ships with the package (decision 5,
// docs/adr/0010-catalog-only-distribution.md); a pack's data is fetched from its
// upstream source only when installPack() runs.

import { promises as fs } from 'node:fs';
import path from 'node:path';
import { and, count, eq, sql } from 'drizzle-orm';
import {
  db as appDb,
  addressLabels,
  metadataPacks,
  phishingAddresses,
  sqlCountTotal,
  tokenLogoIndex,
} from '../database/init';
import { parseMainDbPath } from '../database/dbPath';
import {
  METADATA_PACK_CATALOG,
  getMetadataPackEntry,
  type MetadataPackCatalogEntry,
} from '../config/metadataPackCatalog';
import type {
  MetadataPackDatasetInfo,
  MetadataPackDatasetResult,
  MetadataPackId,
  MetadataPackInstallResponse,
  MetadataPackStatus,
  PhishingFlag,
} from '../types/metadata';
import { createLogger } from '../server/logger';
import { toIsoTimestamp } from '../util/dbTime';
import { sleep } from '../util/errorHandler';
import {
  isHttpsUrl,
  parseEthLabelsAccountsCsv,
  parseFortaPhishingCsv,
  parseTrustWalletTokenlist,
  sniffImageType,
  type ParsedEthLabelRow,
  type ParsedPhishingRow,
  type ParsedTokenLogoRow,
  type PackAddress,
} from './metadataPackParsers';

const logger = createLogger('metadata-pack-service');

const DOWNLOAD_MAX_BYTES = 25 * 1024 * 1024;
const LOGO_MAX_BYTES = 1_000_000;
const DEFAULT_DATASET_TIMEOUT_MS = 300_000;
const DEFAULT_LOGO_TIMEOUT_MS = 10_000;
/** Concurrent dataset downloads per install (token-logos has 10 small per-chain files). */
const DATASET_CONCURRENCY = 4;
/** Network-level failures (e.g. undici's 10s connect timeout to a slow mirror) are retried. */
const DOWNLOAD_ATTEMPTS = 3;
const LOGO_ATTEMPTS = 2;
const INSERT_CHUNK_SIZE = 500;
const LOGO_NEGATIVE_TTL_MS = 10 * 60_000;
const LOGO_NEGATIVE_MAX_ENTRIES = 500;
const LOGO_CACHE_DIR_NAME = 'token-logo-cache';
const LOGO_CACHE_ROOT_NAME = 'metadata';
const HEX_ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

type AppDb = typeof appDb;
type Tx = Parameters<Parameters<AppDb['transaction']>[0]>[0];
type InstalledPackRow = typeof metadataPacks.$inferSelect;
type PackRowSummary = Pick<InstalledPackRow, 'installedAt' | 'updatedAt' | 'itemCount'>;

export type MetadataPackServiceDeps = {
  db?: AppDb;
  fetchImpl?: typeof fetch;
  cacheDir?: () => string;
  now?: () => Date;
  datasetTimeoutMs?: number;
  logoTimeoutMs?: number;
  /** Backoff before retrying a network-level download failure (tests pass 0). */
  retryDelayMs?: number;
};

/** Thrown internally for network-level failures that are safe to retry (not HTTP/parse errors). */
class TransientFetchFailure extends Error {
  readonly reason: string;

  constructor(reason: string) {
    super(reason);
    this.name = 'TransientFetchFailure';
    this.reason = reason;
  }
}

/** A body that streamed past the byte cap — deterministic, never retried. */
class BodyTooLargeError extends Error {
  constructor(maxBytes: number) {
    super(`response body exceeds ${maxBytes} bytes`);
    this.name = 'BodyTooLargeError';
  }
}

export type ResolvedTokenLogo = {
  bytes: Uint8Array<ArrayBuffer>;
  contentType: string;
};

export class MetadataPackNotFoundError extends Error {
  readonly packId: string;

  constructor(packId: string) {
    super(`Unknown metadata pack: ${packId}`);
    this.name = 'MetadataPackNotFoundError';
    this.packId = packId;
  }
}

export class MetadataPackNotInstalledError extends Error {
  readonly packId: string;

  constructor(packId: string) {
    super(`Metadata pack is not installed: ${packId}`);
    this.name = 'MetadataPackNotInstalledError';
    this.packId = packId;
  }
}

export class MetadataPackDownloadError extends Error {
  readonly datasetLabel: string;

  constructor(datasetLabel: string, reason: string) {
    super(`Pack download failed: ${datasetLabel}: ${reason}`);
    this.name = 'MetadataPackDownloadError';
    this.datasetLabel = datasetLabel;
  }
}

export class MetadataPackParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MetadataPackParseError';
  }
}

type ParsedTokenLogoDataset = {
  kind: 'token-logos';
  dataset: MetadataPackDatasetInfo;
  rows: ParsedTokenLogoRow[];
  skipped: number;
};

type ParsedEthLabelDataset = {
  kind: 'public-labels';
  dataset: MetadataPackDatasetInfo;
  rows: ParsedEthLabelRow[];
  skipped: number;
};

type ParsedPhishingDataset = {
  kind: 'phishing-addresses';
  dataset: MetadataPackDatasetInfo;
  rows: ParsedPhishingRow[];
  skipped: number;
};

type ParsedDataset = ParsedTokenLogoDataset | ParsedEthLabelDataset | ParsedPhishingDataset;

const describeError = (error: unknown): string => {
  if (error instanceof Error) {
    const cause = (error as Error & { cause?: unknown }).cause;
    if (cause instanceof Error && cause.message !== '' && !error.message.includes(cause.message)) {
      return `${error.message}: ${cause.message}`;
    }
    return error.message;
  }
  return String(error);
};

const isAbortError = (error: unknown): boolean =>
  error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError');

const isMissingFileError = (error: unknown): boolean =>
  (error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT';

const cancelBody = async (response: Response): Promise<void> => {
  try {
    await response.body?.cancel();
  } catch {
    // body already errored or closed — nothing left to release
  }
};

const declaredContentLength = (response: Response): number | null => {
  const raw = response.headers.get('content-length');
  if (raw === null) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
};

/** Stream-read a response body, aborting as soon as it exceeds maxBytes. */
async function readBoundedBody(
  response: Response,
  maxBytes: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const body = response.body;
  if (body === null) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > maxBytes) {
      throw new BodyTooLargeError(maxBytes);
    }
    return bytes;
  }

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value === undefined || value.byteLength === 0) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      try {
        await reader.cancel();
      } catch {
        // stream already errored
      }
      throw new BodyTooLargeError(maxBytes);
    }
    chunks.push(value);
  }

  const joined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    joined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return joined;
}

let tempFileCounter = 0;

export class MetadataPackService {
  private readonly deps: MetadataPackServiceDeps;
  private readonly inFlightInstalls = new Map<string, Promise<MetadataPackInstallResponse>>();
  private readonly inFlightLogos = new Map<string, Promise<ResolvedTokenLogo | null>>();
  /** Failed logo fetch key → expiry epoch ms (so an unreachable CDN is not hammered per render). */
  private readonly logoNegativeCache = new Map<string, number>();

  constructor(deps: MetadataPackServiceDeps = {}) {
    this.deps = deps;
  }

  private getDb(): AppDb {
    return this.deps.db ?? appDb;
  }

  private now(): Date {
    return this.deps.now ? this.deps.now() : new Date();
  }

  private fetchFn(): typeof fetch {
    return this.deps.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
  }

  private datasetTimeoutMs(): number {
    return this.deps.datasetTimeoutMs ?? DEFAULT_DATASET_TIMEOUT_MS;
  }

  private logoTimeoutMs(): number {
    return this.deps.logoTimeoutMs ?? DEFAULT_LOGO_TIMEOUT_MS;
  }

  private retryDelayMs(): number {
    return this.deps.retryDelayMs ?? 750;
  }

  private logoCacheDir(): string {
    if (this.deps.cacheDir) return this.deps.cacheDir();
    const dbPath = parseMainDbPath(process.env.DATABASE_URL);
    if (dbPath === ':memory:' || dbPath === '') {
      return path.join('data', LOGO_CACHE_ROOT_NAME, LOGO_CACHE_DIR_NAME);
    }
    return path.join(path.dirname(path.resolve(dbPath)), LOGO_CACHE_ROOT_NAME, LOGO_CACHE_DIR_NAME);
  }

  async listPacks(): Promise<MetadataPackStatus[]> {
    const rows = await this.getDb()
      .select({
        id: metadataPacks.id,
        installedAt: metadataPacks.installedAt,
        updatedAt: metadataPacks.updatedAt,
        itemCount: metadataPacks.itemCount,
        sourceUrl: metadataPacks.sourceUrl,
        license: metadataPacks.license,
      })
      .from(metadataPacks);
    const byId = new Map(rows.map(row => [row.id, row]));

    const catalogIds = new Set<string>(METADATA_PACK_CATALOG.map(entry => entry.id));
    const statuses = METADATA_PACK_CATALOG.map(entry =>
      buildCatalogStatus(entry, byId.get(entry.id)),
    );

    for (const row of rows) {
      if (catalogIds.has(row.id)) continue;
      statuses.push({
        id: row.id,
        name: row.id,
        description: 'Installed from an earlier catalog entry',
        source: 'unknown',
        sourceUrl: row.sourceUrl ?? '',
        license: row.license ?? 'unknown',
        notes: '',
        datasets: [],
        installed: true,
        installedAt: toIsoTimestamp(row.installedAt),
        updatedAt: toIsoTimestamp(row.updatedAt),
        itemCount: row.itemCount,
        inCatalog: false,
      });
    }

    return statuses;
  }

  installPack(packId: string): Promise<MetadataPackInstallResponse> {
    const entry = getMetadataPackEntry(packId);
    if (entry === undefined) {
      return Promise.reject(new MetadataPackNotFoundError(packId));
    }

    // Concurrent installs of the same pack share one promise (one download, one write).
    const existing = this.inFlightInstalls.get(packId);
    if (existing !== undefined) return existing;

    const task = this.runInstall(entry).finally(() => {
      this.inFlightInstalls.delete(packId);
    });
    this.inFlightInstalls.set(packId, task);
    return task;
  }

  private async runInstall(entry: MetadataPackCatalogEntry): Promise<MetadataPackInstallResponse> {
    const startedAtMs = this.now().getTime();

    // Download every dataset (bounded parallel pool) and parse all of them BEFORE touching
    // the database: a failed download/parse leaves the previous state completely intact.
    const payloads = await this.downloadDatasets(entry.datasets);
    const parsedDatasets = entry.datasets.map((dataset, index) =>
      this.parseDataset(entry.id, dataset, payloads[index]),
    );

    const db = this.getDb();
    const installTime = this.now();
    const { datasetResults } = await db.transaction(async tx => {
      switch (entry.id) {
        case 'token-logos':
          await tx.delete(tokenLogoIndex);
          break;
        case 'public-labels':
          await tx.delete(addressLabels).where(eq(addressLabels.source, 'pack'));
          break;
        case 'phishing-addresses':
          await tx.delete(phishingAddresses);
          break;
      }

      const results: MetadataPackDatasetResult[] = [];
      for (const parsed of parsedDatasets) {
        const before = await countPackRows(tx, entry.id);
        await insertParsedRows(tx, parsed, installTime);
        const after = await countPackRows(tx, entry.id);
        const accepted = Math.max(0, after - before);
        const parserAccepted = parsed.rows.length;
        results.push({
          label: parsed.dataset.label,
          accepted,
          skipped: parsed.skipped + (parserAccepted - accepted),
        });
      }

      const acceptedTotal = results.reduce((sum, result) => sum + result.accepted, 0);
      const details = JSON.stringify({ datasets: results });
      await tx
        .insert(metadataPacks)
        .values({
          id: entry.id,
          installedAt: installTime,
          updatedAt: installTime,
          itemCount: acceptedTotal,
          sourceUrl: entry.sourceUrl,
          license: entry.license,
          details,
        })
        .onConflictDoUpdate({
          target: metadataPacks.id,
          set: {
            updatedAt: sql`now()`,
            itemCount: acceptedTotal,
            sourceUrl: entry.sourceUrl,
            license: entry.license,
            details,
          },
        });

      return { datasetResults: results };
    });

    const accepted = datasetResults.reduce((sum, result) => sum + result.accepted, 0);
    const skipped = datasetResults.reduce((sum, result) => sum + result.skipped, 0);
    const durationMs = Math.max(0, this.now().getTime() - startedAtMs);
    const installedRow = await this.readInstalledRow(entry.id);
    const pack = buildCatalogStatus(entry, installedRow);
    logger.info({ packId: entry.id, accepted, skipped, durationMs }, 'Metadata pack installed');
    return { pack, accepted, skipped, datasets: datasetResults, durationMs };
  }

  private async readInstalledRow(packId: string): Promise<PackRowSummary | undefined> {
    const rows = await this.getDb()
      .select({
        installedAt: metadataPacks.installedAt,
        updatedAt: metadataPacks.updatedAt,
        itemCount: metadataPacks.itemCount,
      })
      .from(metadataPacks)
      .where(eq(metadataPacks.id, packId));
    return rows[0];
  }

  private async downloadDatasets(
    datasets: readonly MetadataPackDatasetInfo[],
  ): Promise<Uint8Array[]> {
    const payloads: Uint8Array[] = new Array<Uint8Array>(datasets.length);
    let nextIndex = 0;
    let failed = false;

    const worker = async (): Promise<void> => {
      for (;;) {
        if (failed) return;
        const index = nextIndex;
        nextIndex += 1;
        if (index >= datasets.length) return;
        try {
          payloads[index] = await this.downloadDataset(datasets[index]);
        } catch (error) {
          failed = true;
          throw error;
        }
      }
    };

    const workerCount = Math.min(DATASET_CONCURRENCY, datasets.length);
    const settled = await Promise.allSettled(Array.from({ length: workerCount }, () => worker()));
    const rejected = settled.find(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    );
    if (rejected !== undefined) throw rejected.reason;
    return payloads;
  }

  private async downloadDataset(dataset: MetadataPackDatasetInfo): Promise<Uint8Array> {
    const timeoutMs = this.datasetTimeoutMs();
    const deadline = Date.now() + timeoutMs;
    let lastFailure: string | null = null;

    for (let attempt = 1; attempt <= DOWNLOAD_ATTEMPTS; attempt += 1) {
      if (attempt > 1) {
        if (Date.now() + this.retryDelayMs() * (attempt - 1) >= deadline) break;
        await sleep(this.retryDelayMs() * (attempt - 1));
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      try {
        return await this.downloadDatasetOnce(dataset, remaining, timeoutMs);
      } catch (error) {
        if (!(error instanceof TransientFetchFailure)) throw error;
        lastFailure = error.reason;
        if (attempt < DOWNLOAD_ATTEMPTS) {
          logger.warn(
            { dataset: dataset.label, attempt, reason: error.reason },
            'Metadata pack dataset download failed at the network level; retrying',
          );
        }
      }
    }

    throw new MetadataPackDownloadError(
      dataset.label,
      lastFailure ?? `timed out after ${timeoutMs} ms`,
    );
  }

  private async downloadDatasetOnce(
    dataset: MetadataPackDatasetInfo,
    attemptTimeoutMs: number,
    timeoutMs: number,
  ): Promise<Uint8Array> {
    const controller = new AbortController();
    const timer: ReturnType<typeof setTimeout> = setTimeout(() => {
      controller.abort();
    }, attemptTimeoutMs);

    try {
      let response: Response;
      try {
        // No manual Accept-Encoding: undici negotiates gzip/br on its own.
        response = await this.fetchFn()(dataset.url, { signal: controller.signal });
      } catch (error) {
        if (controller.signal.aborted || isAbortError(error)) {
          throw new MetadataPackDownloadError(dataset.label, `timed out after ${timeoutMs} ms`);
        }
        throw new TransientFetchFailure(describeError(error));
      }

      if (!response.ok) {
        await cancelBody(response);
        const statusText = response.statusText ? ` ${response.statusText}` : '';
        throw new MetadataPackDownloadError(dataset.label, `HTTP ${response.status}${statusText}`);
      }

      const declared = declaredContentLength(response);
      if (declared !== null && declared > DOWNLOAD_MAX_BYTES) {
        await cancelBody(response);
        throw new MetadataPackDownloadError(
          dataset.label,
          `response too large (${declared} bytes, limit ${DOWNLOAD_MAX_BYTES})`,
        );
      }

      let bytes: Uint8Array;
      try {
        bytes = await readBoundedBody(response, DOWNLOAD_MAX_BYTES);
      } catch (error) {
        if (error instanceof BodyTooLargeError) {
          throw new MetadataPackDownloadError(dataset.label, error.message);
        }
        if (controller.signal.aborted || isAbortError(error)) {
          throw new MetadataPackDownloadError(dataset.label, `timed out after ${timeoutMs} ms`);
        }
        throw new TransientFetchFailure(describeError(error));
      }

      if (bytes.byteLength === 0) {
        throw new MetadataPackDownloadError(dataset.label, 'empty response body');
      }
      return bytes;
    } finally {
      clearTimeout(timer);
    }
  }

  private parseDataset(
    packId: MetadataPackId,
    dataset: MetadataPackDatasetInfo,
    bytes: Uint8Array,
  ): ParsedDataset {
    const text = new TextDecoder('utf-8').decode(bytes);
    try {
      switch (packId) {
        case 'token-logos': {
          const chainId = dataset.chainId;
          if (chainId === undefined) throw new Error('dataset has no chainId');
          let json: unknown;
          try {
            json = JSON.parse(text);
          } catch (error) {
            throw new Error(`invalid JSON (${describeError(error)})`, { cause: error });
          }
          const parsed = parseTrustWalletTokenlist(json, chainId);
          return { kind: 'token-logos', dataset, rows: parsed.rows, skipped: parsed.skipped };
        }
        case 'public-labels': {
          const parsed = parseEthLabelsAccountsCsv(text);
          return { kind: 'public-labels', dataset, rows: parsed.rows, skipped: parsed.skipped };
        }
        case 'phishing-addresses': {
          const chainId = dataset.chainId;
          if (chainId === undefined) throw new Error('dataset has no chainId');
          const parsed = parseFortaPhishingCsv(text, chainId);
          return {
            kind: 'phishing-addresses',
            dataset,
            rows: parsed.rows,
            skipped: parsed.skipped,
          };
        }
      }
    } catch (error) {
      if (error instanceof MetadataPackParseError) throw error;
      throw new MetadataPackParseError(
        `Pack parse failed: ${dataset.label}: ${describeError(error)}`,
      );
    }
  }

  async removePack(packId: string): Promise<void> {
    const entry = getMetadataPackEntry(packId);
    if (entry === undefined) {
      throw new MetadataPackNotFoundError(packId);
    }
    const installed = await this.readInstalledRow(packId);
    if (installed === undefined) {
      throw new MetadataPackNotInstalledError(packId);
    }

    const db = this.getDb();
    await db.transaction(async tx => {
      switch (entry.id) {
        case 'token-logos':
          await tx.delete(tokenLogoIndex);
          break;
        case 'public-labels':
          await tx.delete(addressLabels).where(eq(addressLabels.source, 'pack'));
          break;
        case 'phishing-addresses':
          await tx.delete(phishingAddresses);
          break;
      }
      await tx.delete(metadataPacks).where(eq(metadataPacks.id, packId));
    });

    if (entry.id === 'token-logos') {
      await this.removeLogoCacheDir();
    }
    logger.info({ packId: entry.id }, 'Metadata pack removed');
  }

  private async removeLogoCacheDir(): Promise<void> {
    const dir = path.resolve(this.logoCacheDir());
    const parentName = path.basename(path.dirname(dir));
    if (
      dir === path.parse(dir).root ||
      path.basename(dir) !== LOGO_CACHE_DIR_NAME ||
      parentName !== LOGO_CACHE_ROOT_NAME
    ) {
      logger.warn({ dir }, 'Refusing to remove a logo cache directory outside the metadata root');
      return;
    }
    try {
      await fs.rm(dir, { recursive: true, force: true });
    } catch (error) {
      logger.warn({ err: error, dir }, 'Failed to remove the token logo cache directory');
    }
  }

  async lookupPhishing(address: string): Promise<PhishingFlag | null> {
    if (!HEX_ADDRESS_RE.test(address)) return null;
    const rows = await this.getDb()
      .select({
        chainId: phishingAddresses.chainId,
        tag: phishingAddresses.tag,
        labels: phishingAddresses.labels,
      })
      .from(phishingAddresses)
      .where(eq(phishingAddresses.address, address.toLowerCase() as PackAddress));
    const row = rows[0];
    if (row === undefined) return null;
    return {
      tag: row.tag ?? '',
      labels: row.labels ?? '',
      sourceChainId: row.chainId,
    };
  }

  async getTokenLogoSource(chainId: number, address: string): Promise<string | null> {
    if (!Number.isSafeInteger(chainId) || chainId <= 0 || !HEX_ADDRESS_RE.test(address)) {
      return null;
    }
    const rows = await this.getDb()
      .select({ logoUri: tokenLogoIndex.logoUri })
      .from(tokenLogoIndex)
      .where(
        and(
          eq(tokenLogoIndex.chainId, chainId),
          eq(tokenLogoIndex.address, address.toLowerCase() as PackAddress),
        ),
      );
    return rows[0]?.logoUri ?? null;
  }

  async resolveTokenLogo(chainId: number, address: string): Promise<ResolvedTokenLogo | null> {
    if (!Number.isSafeInteger(chainId) || chainId <= 0 || !HEX_ADDRESS_RE.test(address)) {
      return null;
    }
    const lower = address.toLowerCase() as PackAddress;
    // DB lookup failures propagate — the caller must not mistake a broken DB for "no logo".
    const logoUri = await this.getTokenLogoSource(chainId, lower);
    if (logoUri === null) return null;

    const key = `${chainId}:${lower}`;
    const filePath = path.join(this.logoCacheDir(), String(chainId), `${lower}.img`);

    const cached = await this.readCachedLogo(filePath);
    if (cached !== null) return cached;

    if (this.isNegativeCached(key)) return null;

    const inFlight = this.inFlightLogos.get(key);
    if (inFlight !== undefined) return inFlight;

    const task = this.fetchAndCacheLogo(key, chainId, lower, logoUri, filePath).finally(() => {
      this.inFlightLogos.delete(key);
    });
    this.inFlightLogos.set(key, task);
    return task;
  }

  private async readCachedLogo(filePath: string): Promise<ResolvedTokenLogo | null> {
    let bytes: Uint8Array<ArrayBuffer>;
    try {
      // Copy into a plain Uint8Array so callers (e.g. Response bodies) get an ArrayBuffer-backed view.
      bytes = new Uint8Array(await fs.readFile(filePath));
    } catch (error) {
      if (!isMissingFileError(error)) {
        logger.warn({ err: error, filePath }, 'Failed to read cached token logo; refetching');
      }
      return null;
    }
    const type = sniffImageType(bytes);
    if (type === null) {
      logger.warn({ filePath }, 'Ignoring corrupt cached token logo (unrecognized image bytes)');
      return null;
    }
    return { bytes, contentType: type.contentType };
  }

  private async fetchAndCacheLogo(
    key: string,
    chainId: number,
    address: PackAddress,
    logoUri: string,
    filePath: string,
  ): Promise<ResolvedTokenLogo | null> {
    if (!isHttpsUrl(logoUri)) {
      this.rememberLogoFailure(key);
      logger.warn({ chainId, address }, 'Token logo URL is not https');
      return null;
    }

    const timeoutMs = this.logoTimeoutMs();
    let lastReason: string | null = null;
    for (let attempt = 1; attempt <= LOGO_ATTEMPTS; attempt += 1) {
      if (attempt > 1) await sleep(this.retryDelayMs());
      try {
        return await this.fetchLogoOnce(logoUri, filePath, timeoutMs);
      } catch (error) {
        if (!(error instanceof TransientFetchFailure)) {
          this.rememberLogoFailure(key);
          logger.warn({ err: error, chainId, address }, 'Token logo fetch failed');
          return null;
        }
        lastReason = error.reason;
        if (attempt < LOGO_ATTEMPTS) {
          logger.warn(
            { chainId, address, attempt, reason: error.reason },
            'Token logo fetch failed at the network level; retrying',
          );
          continue;
        }
      }
    }

    this.rememberLogoFailure(key);
    logger.warn({ chainId, address, reason: lastReason }, 'Token logo fetch failed');
    return null;
  }

  private async fetchLogoOnce(
    logoUri: string,
    filePath: string,
    timeoutMs: number,
  ): Promise<ResolvedTokenLogo> {
    const controller = new AbortController();
    const timer: ReturnType<typeof setTimeout> = setTimeout(() => {
      controller.abort();
    }, timeoutMs);
    try {
      let response: Response;
      try {
        response = await this.fetchFn()(logoUri, { signal: controller.signal });
      } catch (error) {
        if (controller.signal.aborted || isAbortError(error)) {
          throw new Error(`timed out after ${timeoutMs} ms`, { cause: error });
        }
        throw new TransientFetchFailure(describeError(error));
      }
      if (!response.ok) {
        await cancelBody(response);
        throw new Error(`HTTP ${response.status}`);
      }
      const declared = declaredContentLength(response);
      if (declared !== null && declared > LOGO_MAX_BYTES) {
        await cancelBody(response);
        throw new Error(`response too large (${declared} bytes, limit ${LOGO_MAX_BYTES})`);
      }
      let bytes: Uint8Array<ArrayBuffer>;
      try {
        bytes = await readBoundedBody(response, LOGO_MAX_BYTES);
      } catch (error) {
        if (error instanceof BodyTooLargeError) throw error;
        if (controller.signal.aborted || isAbortError(error)) {
          throw new Error(`timed out after ${timeoutMs} ms`, { cause: error });
        }
        throw new TransientFetchFailure(describeError(error));
      }
      const type = sniffImageType(bytes);
      if (type === null) {
        throw new Error('response is not a PNG, JPEG, GIF or WebP image');
      }
      try {
        await writeCachedFile(filePath, bytes);
      } catch (error) {
        // A cache write failure must not hide a logo we already fetched.
        logger.warn({ err: error, filePath }, 'Failed to write the token logo cache file');
      }
      return { bytes, contentType: type.contentType };
    } finally {
      clearTimeout(timer);
    }
  }

  private isNegativeCached(key: string): boolean {
    const expiresAt = this.logoNegativeCache.get(key);
    if (expiresAt === undefined) return false;
    if (expiresAt > this.now().getTime()) return true;
    this.logoNegativeCache.delete(key);
    return false;
  }

  private rememberLogoFailure(key: string): void {
    this.logoNegativeCache.delete(key);
    while (this.logoNegativeCache.size >= LOGO_NEGATIVE_MAX_ENTRIES) {
      const oldest = this.logoNegativeCache.keys().next().value;
      if (oldest === undefined) break;
      this.logoNegativeCache.delete(oldest);
    }
    this.logoNegativeCache.set(key, this.now().getTime() + LOGO_NEGATIVE_TTL_MS);
  }
}

const buildCatalogStatus = (
  entry: MetadataPackCatalogEntry,
  row: PackRowSummary | undefined,
): MetadataPackStatus => {
  const base: MetadataPackStatus = {
    id: entry.id,
    name: entry.name,
    description: entry.description,
    source: entry.source,
    sourceUrl: entry.sourceUrl,
    license: entry.license,
    ...(entry.licenseUrl !== undefined ? { licenseUrl: entry.licenseUrl } : {}),
    notes: entry.notes,
    datasets: entry.datasets,
    installed: false,
    installedAt: null,
    updatedAt: null,
    itemCount: null,
    inCatalog: true,
  };
  if (row === undefined) return base;
  return {
    ...base,
    installed: true,
    installedAt: toIsoTimestamp(row.installedAt),
    updatedAt: toIsoTimestamp(row.updatedAt),
    itemCount: row.itemCount,
  };
};

const countPackRows = async (tx: Tx, packId: MetadataPackId): Promise<number> => {
  if (packId === 'token-logos') {
    const rows = await tx.select({ value: count() }).from(tokenLogoIndex);
    return sqlCountTotal(rows);
  }
  if (packId === 'public-labels') {
    const rows = await tx
      .select({ value: count() })
      .from(addressLabels)
      .where(eq(addressLabels.source, 'pack'));
    return sqlCountTotal(rows);
  }
  const rows = await tx.select({ value: count() }).from(phishingAddresses);
  return sqlCountTotal(rows);
};

const insertParsedRows = async (
  tx: Tx,
  parsed: ParsedDataset,
  installTime: Date,
): Promise<void> => {
  // Explicit timestamps: the DuckDB adapter rewrites `default` INSERT tokens to NULL, so
  // rows inserted without updatedAt would read back with a null timestamp.
  switch (parsed.kind) {
    case 'token-logos': {
      const values: Array<typeof tokenLogoIndex.$inferInsert> = parsed.rows.map(row => ({
        chainId: row.chainId,
        address: row.address,
        logoUri: row.logoUri,
        updatedAt: installTime,
      }));
      for (let index = 0; index < values.length; index += INSERT_CHUNK_SIZE) {
        await tx
          .insert(tokenLogoIndex)
          .values(values.slice(index, index + INSERT_CHUNK_SIZE))
          .onConflictDoNothing({ target: [tokenLogoIndex.chainId, tokenLogoIndex.address] });
      }
      return;
    }
    case 'public-labels': {
      const values: Array<typeof addressLabels.$inferInsert> = parsed.rows.map(row => ({
        chainId: row.chainId,
        address: row.address,
        label: row.label,
        note: row.note,
        source: row.source,
        createdAt: installTime,
        updatedAt: installTime,
      }));
      for (let index = 0; index < values.length; index += INSERT_CHUNK_SIZE) {
        await tx
          .insert(addressLabels)
          .values(values.slice(index, index + INSERT_CHUNK_SIZE))
          .onConflictDoNothing({ target: [addressLabels.chainId, addressLabels.address] });
      }
      return;
    }
    case 'phishing-addresses': {
      const values: Array<typeof phishingAddresses.$inferInsert> = parsed.rows.map(row => ({
        address: row.address,
        chainId: row.chainId,
        tag: row.tag,
        labels: row.labels,
        updatedAt: installTime,
      }));
      for (let index = 0; index < values.length; index += INSERT_CHUNK_SIZE) {
        await tx
          .insert(phishingAddresses)
          .values(values.slice(index, index + INSERT_CHUNK_SIZE))
          .onConflictDoNothing({ target: phishingAddresses.address });
      }
      return;
    }
  }
};

const writeCachedFile = async (filePath: string, bytes: Uint8Array<ArrayBuffer>): Promise<void> => {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  tempFileCounter += 1;
  const tmpPath = `${filePath}.${process.pid}.${tempFileCounter}.${Date.now().toString(36)}.tmp`;
  try {
    await fs.writeFile(tmpPath, bytes);
    await fs.rename(tmpPath, filePath);
  } catch (error) {
    try {
      await fs.rm(tmpPath, { force: true });
    } catch {
      // temp file never created or already gone
    }
    throw error;
  }
};

export const metadataPackService = new MetadataPackService();
