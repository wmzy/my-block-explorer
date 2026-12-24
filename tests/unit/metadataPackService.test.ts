import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { drizzle } from 'drizzle-orm/postgres-js';
import { sql } from 'drizzle-orm';
import { createDuckDBAdapter } from '@/database/duckdb-postgres-adapter';
import * as schema from '@/database/schema';
import { getMetadataPackEntry } from '@/config/metadataPackCatalog';
import {
  MetadataPackDownloadError,
  MetadataPackNotInstalledError,
  MetadataPackNotFoundError,
  MetadataPackParseError,
  MetadataPackService,
  type MetadataPackServiceDeps,
} from '@/services/MetadataPackService';

const db = drizzle(createDuckDBAdapter('duckdb://:memory:'), {
  schema,
  casing: 'snake_case',
});

const cacheRoot = mkdtempSync(join(tmpdir(), 'be-metadata-pack-'));
const metadataRoot = join(cacheRoot, 'metadata');
const logoCacheDir = join(metadataRoot, 'token-logo-cache');

afterAll(() => {
  rmSync(cacheRoot, { recursive: true, force: true });
});

const catalogEntry = (id: string) => {
  const entry = getMetadataPackEntry(id);
  if (entry === undefined) throw new Error(`catalog entry missing: ${id}`);
  return entry;
};

const ETH_LABELS_DATASET = catalogEntry('public-labels').datasets[0];
const FORTA_DATASET = catalogEntry('phishing-addresses').datasets[0];
const TOKEN_DATASETS = catalogEntry('token-logos').datasets;

const ETH_HEADER = 'address,chainId,label,nameTag';
const FORTA_HEADER = 'address,etherscan_tag,etherscan_labels,is_contract';

const addressOf = (n: number): `0x${string}` =>
  `0x${n.toString(16).padStart(40, '0').toLowerCase()}`;

const A1 = addressOf(0x1001);
const A2 = addressOf(0x1002);
const A3 = addressOf(0x1003);
const A4 = addressOf(0x1004);
const ZERO: `0x${string}` = `0x${'0'.repeat(40)}`;

let clockMs = Date.parse('2026-12-24T10:00:00.000Z');
const now = (): Date => new Date(clockMs);

type RouteHandler = (url: string, init?: RequestInit) => Response | Promise<Response>;

const urlOf = (input: RequestInfo | URL): string =>
  typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;

const makeFetch = (routes: Record<string, RouteHandler>) =>
  vi.fn<typeof fetch>(async (input, init) => {
    const url = urlOf(input);
    const handler = routes[url];
    if (handler === undefined) throw new Error(`unexpected fetch: ${url}`);
    return handler(url, init);
  });

const textResponse = (text: string, status = 200, statusText = '') =>
  new Response(text, { status, statusText });

const PNG_BYTES = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);
const JPEG_BYTES = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const GIF_BYTES = Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x00, 0x01]);
const WEBP_BYTES = Uint8Array.from([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
]);

const tokenAddressFor = (chainId: number): `0x${string}` => addressOf(0x7000 + chainId);

const tokenlistFor = (chainId: number): string =>
  JSON.stringify({
    name: `Chain ${chainId}`,
    logoURI: 'https://assets-cdn.trustwallet.com/logo.png',
    tokens: [
      {
        address: tokenAddressFor(chainId),
        symbol: `T${chainId}`,
        name: `Token ${chainId}`,
        decimals: 18,
        logoURI: `https://assets-cdn.trustwallet.com/${chainId}/logo.png`,
      },
    ],
  });

const tokenRoutes = (options: { extraFirst?: boolean } = {}): Record<string, RouteHandler> => {
  const routes: Record<string, RouteHandler> = {};
  for (const dataset of TOKEN_DATASETS) {
    if (dataset.chainId === undefined) throw new Error('catalog token dataset missing chainId');
    const chainId = dataset.chainId;
    if (dataset === TOKEN_DATASETS[0] && options.extraFirst) {
      routes[dataset.url] = () =>
        textResponse(
          JSON.stringify({
            name: 'Ethereum',
            tokens: [
              {
                address: tokenAddressFor(chainId),
                logoURI: `https://assets-cdn.trustwallet.com/${chainId}/logo.png`,
              },
              { address: ZERO, logoURI: 'https://assets-cdn.trustwallet.com/zero.png' },
              {
                address: `0x${tokenAddressFor(chainId).slice(2).toUpperCase()}`,
                logoURI: 'https://assets-cdn.trustwallet.com/dup.png',
              },
              { address: A1, logoURI: 'http://assets-cdn.trustwallet.com/insecure.png' },
              {
                // entry without chainId → dataset chainId fallback
                address: A2,
                logoURI: 'https://assets-cdn.trustwallet.com/fallback.png',
              },
            ],
          }),
        );
    } else {
      routes[dataset.url] = () => textResponse(tokenlistFor(chainId));
    }
  }
  return routes;
};

const makeService = (overrides: Partial<MetadataPackServiceDeps> = {}) =>
  new MetadataPackService({
    db,
    cacheDir: () => logoCacheDir,
    now,
    fetchImpl: makeFetch({}),
    ...overrides,
  });

const resetState = async () => {
  await db.delete(schema.metadataPacks);
  await db.delete(schema.addressLabels);
  await db.delete(schema.phishingAddresses);
  await db.delete(schema.tokenLogoIndex);
  rmSync(logoCacheDir, { recursive: true, force: true });
  rmSync(join(cacheRoot, 'blocked'), { recursive: true, force: true });
  clockMs = Date.parse('2026-12-24T10:00:00.000Z');
};

beforeEach(async () => {
  await resetState();
  vi.clearAllMocks();
});

describe('MetadataPackService.listPacks', () => {
  it('lists the catalog in order with uninstalled defaults', async () => {
    const service = makeService();
    const packs = await service.listPacks();

    expect(packs.map(pack => pack.id)).toEqual([
      'token-logos',
      'public-labels',
      'phishing-addresses',
    ]);
    for (const pack of packs) {
      expect(pack.installed).toBe(false);
      expect(pack.installedAt).toBeNull();
      expect(pack.updatedAt).toBeNull();
      expect(pack.itemCount).toBeNull();
      expect(pack.inCatalog).toBe(true);
      expect(pack.datasets).toEqual(catalogEntry(pack.id).datasets);
    }
    expect(packs[0]?.licenseUrl).toContain('trustwallet');
    expect(packs[1]?.datasets).toHaveLength(1);
  });

  it('merges installed rows with ISO timestamps and item counts', async () => {
    const csv = [ETH_HEADER, `${A1},1,exchange,First`, `${A2},1,exchange,Second`].join('\n');
    const fetchImpl = makeFetch({ [ETH_LABELS_DATASET.url]: () => textResponse(csv) });
    const service = makeService({ fetchImpl });
    const installed = await service.installPack('public-labels');

    const packs = await service.listPacks();
    const labels = packs.find(pack => pack.id === 'public-labels');
    expect(labels).toMatchObject({
      installed: true,
      installedAt: '2026-12-24T10:00:00.000Z',
      updatedAt: installed.pack.updatedAt,
      itemCount: 2,
      inCatalog: true,
    });
    expect(typeof labels?.updatedAt).toBe('string');
    expect(packs.filter(pack => pack.installed).map(pack => pack.id)).toEqual(['public-labels']);
  });

  it('appends installed rows that are no longer in the catalog as out-of-catalog entries', async () => {
    await db.insert(schema.metadataPacks).values([
      {
        id: 'legacy-pack',
        installedAt: new Date('2025-01-02T03:04:05.000Z'),
        updatedAt: new Date('2025-02-03T04:05:06.000Z'),
        itemCount: 42,
        sourceUrl: 'https://example.com/legacy',
        license: 'MIT',
        details: '{}',
      },
      {
        id: 'bare-legacy',
        installedAt: new Date('2025-01-02T03:04:05.000Z'),
        updatedAt: new Date('2025-01-02T03:04:05.000Z'),
        itemCount: 0,
        sourceUrl: null,
        license: null,
        details: null,
      },
    ]);

    const packs = await makeService().listPacks();
    expect(packs).toHaveLength(5);
    expect(packs.slice(0, 3).map(pack => pack.id)).toEqual([
      'token-logos',
      'public-labels',
      'phishing-addresses',
    ]);
    expect(packs[3]).toEqual({
      id: 'legacy-pack',
      name: 'legacy-pack',
      description: 'Installed from an earlier catalog entry',
      source: 'unknown',
      sourceUrl: 'https://example.com/legacy',
      license: 'MIT',
      notes: '',
      datasets: [],
      installed: true,
      installedAt: '2025-01-02T03:04:05.000Z',
      updatedAt: '2025-02-03T04:05:06.000Z',
      itemCount: 42,
      inCatalog: false,
    });
    expect(packs[4]).toMatchObject({
      id: 'bare-legacy',
      sourceUrl: '',
      license: 'unknown',
      itemCount: 0,
      inCatalog: false,
    });
  });
});

describe('MetadataPackService.installPack — public-labels', () => {
  const CSV = [
    ETH_HEADER,
    `${A1.toUpperCase().replace('0X', '0x')},1,exchange,Binance 14`,
    `${A2},8453, ,  Base Bridge  `,
    '0x1234,1,exchange,Truncated',
    `${A3},1,exchange,`,
    `${A2},8453,dex,Duplicate`,
  ].join('\n');

  it('downloads, parses, inserts pack rows and records the install', async () => {
    const fetchImpl = makeFetch({ [ETH_LABELS_DATASET.url]: () => textResponse(CSV) });
    const service = makeService({ fetchImpl });

    const result = await service.installPack('public-labels');

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const call = fetchImpl.mock.calls[0];
    expect(call?.[0]).toBe(ETH_LABELS_DATASET.url);
    expect(call?.[1]?.signal).toBeInstanceOf(AbortSignal);
    expect(call?.[1]?.headers).toBeUndefined();

    expect(result.accepted).toBe(2);
    expect(result.skipped).toBe(3);
    expect(result.durationMs).toBe(0);
    expect(result.datasets).toEqual([{ label: 'accounts.csv', accepted: 2, skipped: 3 }]);
    expect(result.pack).toMatchObject({
      id: 'public-labels',
      installed: true,
      installedAt: '2026-12-24T10:00:00.000Z',
      itemCount: 2,
      inCatalog: true,
    });

    const rows = await db.select().from(schema.addressLabels);
    for (const row of rows) {
      // The DuckDB adapter rewrites `default` INSERT tokens to NULL — pack rows set
      // createdAt/updatedAt explicitly so the label shows an updated time.
      expect(row.updatedAt).toBeInstanceOf(Date);
      expect(row.createdAt).toBeInstanceOf(Date);
    }
    expect(
      rows
        .map(row => ({
          chainId: row.chainId,
          address: row.address,
          label: row.label,
          note: row.note,
          source: row.source,
        }))
        .sort((a, b) => a.chainId - b.chainId || a.address.localeCompare(b.address)),
    ).toEqual([
      {
        chainId: 1,
        address: A1,
        label: 'Binance 14',
        note: 'eth-labels category: exchange',
        source: 'pack',
      },
      { chainId: 8453, address: A2, label: 'Base Bridge', note: null, source: 'pack' },
    ]);

    const installRows = await db.select().from(schema.metadataPacks);
    expect(installRows).toHaveLength(1);
    expect(installRows[0]).toMatchObject({
      id: 'public-labels',
      itemCount: 2,
      sourceUrl: 'https://github.com/dawsbot/eth-labels',
      license: 'MIT',
    });
    expect(JSON.parse(installRows[0]?.details ?? '{}')).toEqual({
      datasets: [{ label: 'accounts.csv', accepted: 2, skipped: 3 }],
    });
  });

  it('keeps builtin and user labels and counts the shadowed rows as skipped', async () => {
    await db.insert(schema.addressLabels).values([
      { chainId: 1, address: A1, label: 'My own label', note: null, source: 'user' },
      { chainId: 1, address: A2, label: 'Seeded builtin', note: null, source: 'builtin' },
    ]);
    const csv = [
      ETH_HEADER,
      `${A1},1,exchange,Pack A1`,
      `${A2},1,exchange,Pack A2`,
      `${A3},1,exchange,Pack A3`,
    ].join('\n');
    const service = makeService({
      fetchImpl: makeFetch({ [ETH_LABELS_DATASET.url]: () => textResponse(csv) }),
    });

    const result = await service.installPack('public-labels');

    expect(result.accepted).toBe(1);
    expect(result.skipped).toBe(2);
    expect(result.datasets).toEqual([{ label: 'accounts.csv', accepted: 1, skipped: 2 }]);
    expect(result.pack.itemCount).toBe(1);

    const rows = await db.select().from(schema.addressLabels);
    const byAddress = new Map(rows.map(row => [row.address, row]));
    expect(byAddress.get(A1)).toMatchObject({ label: 'My own label', source: 'user' });
    expect(byAddress.get(A2)).toMatchObject({ label: 'Seeded builtin', source: 'builtin' });
    expect(byAddress.get(A3)).toMatchObject({ label: 'Pack A3', source: 'pack' });
  });

  it('replaces only pack rows on reinstall', async () => {
    await db
      .insert(schema.addressLabels)
      .values({ chainId: 1, address: A4, label: 'User row', note: null, source: 'user' });
    const firstCsv = [ETH_HEADER, `${A1},1,exchange,Old Pack`].join('\n');
    const secondCsv = [ETH_HEADER, `${A2},1,exchange,New Pack`].join('\n');
    let body = firstCsv;
    const service = makeService({
      fetchImpl: makeFetch({ [ETH_LABELS_DATASET.url]: () => textResponse(body) }),
    });

    await service.installPack('public-labels');
    body = secondCsv;
    clockMs += 5_000;
    const second = await service.installPack('public-labels');

    expect(second.accepted).toBe(1);
    // The original installed_at is preserved on conflict; updated_at moves.
    expect(second.pack.installedAt).toBe('2026-12-24T10:00:00.000Z');
    expect(typeof second.pack.updatedAt).toBe('string');
    expect(second.pack.itemCount).toBe(1);
    const rows = await db.select().from(schema.addressLabels);
    expect(
      rows.map(row => ({ address: row.address, label: row.label, source: row.source })),
    ).toEqual(
      expect.arrayContaining([
        { address: A4, label: 'User row', source: 'user' },
        { address: A2, label: 'New Pack', source: 'pack' },
      ]),
    );
    expect(rows).toHaveLength(2);
  });

  it('inserts more than one chunk of 500 rows', async () => {
    const lines = [ETH_HEADER];
    for (let index = 0; index < 1_200; index += 1) {
      lines.push(`${addressOf(0x20000 + index)},1,exchange,Label ${index}`);
    }
    const service = makeService({
      fetchImpl: makeFetch({ [ETH_LABELS_DATASET.url]: () => textResponse(lines.join('\n')) }),
    });

    const result = await service.installPack('public-labels');

    expect(result.accepted).toBe(1_200);
    const rows = await db
      .select({ address: schema.addressLabels.address })
      .from(schema.addressLabels);
    expect(rows).toHaveLength(1_200);
  });

  it('reports durationMs from the injected clock', async () => {
    const service = makeService({
      fetchImpl: makeFetch({
        [ETH_LABELS_DATASET.url]: () => {
          clockMs += 1_500;
          return textResponse([ETH_HEADER, `${A1},1,exchange,One`].join('\n'));
        },
      }),
    });
    const result = await service.installPack('public-labels');
    expect(result.durationMs).toBe(1_500);
  });
});

describe('MetadataPackService.installPack — token-logos', () => {
  it('downloads datasets with a bounded pool and keeps catalog order', async () => {
    let active = 0;
    let maxActive = 0;
    const requested: string[] = [];
    const fetchImpl = vi.fn<typeof fetch>(async input => {
      const url = urlOf(input);
      requested.push(url);
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise(resolve => setTimeout(resolve, 1));
      active -= 1;
      const dataset = TOKEN_DATASETS.find(entry => entry.url === url);
      if (dataset?.chainId === undefined) throw new Error(`unexpected url: ${url}`);
      return textResponse(tokenlistFor(dataset.chainId));
    });
    const service = makeService({ fetchImpl });

    const result = await service.installPack('token-logos');

    expect(requested).toHaveLength(TOKEN_DATASETS.length);
    expect(new Set(requested)).toEqual(new Set(TOKEN_DATASETS.map(dataset => dataset.url)));
    expect(maxActive).toBe(4);
    expect(result.datasets.map(dataset => dataset.label)).toEqual(
      TOKEN_DATASETS.map(dataset => dataset.label),
    );
    expect(result.accepted).toBe(TOKEN_DATASETS.length);
    expect(result.skipped).toBe(0);
    expect(result.pack.itemCount).toBe(TOKEN_DATASETS.length);
  });

  it('parses per-chain quirks, falls back to the dataset chainId and skips bad entries', async () => {
    const service = makeService({ fetchImpl: makeFetch(tokenRoutes({ extraFirst: true })) });

    const result = await service.installPack('token-logos');

    expect(result.datasets[0]).toEqual({
      label: TOKEN_DATASETS[0].label,
      accepted: 2,
      skipped: 3,
    });
    expect(result.accepted).toBe(TOKEN_DATASETS.length + 1);
    expect(result.skipped).toBe(3);

    expect(await service.getTokenLogoSource(1, tokenAddressFor(1))).toBe(
      'https://assets-cdn.trustwallet.com/1/logo.png',
    );
    expect(
      await service.getTokenLogoSource(1, `0x${tokenAddressFor(1).slice(2).toUpperCase()}`),
    ).toBe('https://assets-cdn.trustwallet.com/1/logo.png');
    expect(await service.getTokenLogoSource(1, A2)).toBe(
      'https://assets-cdn.trustwallet.com/fallback.png',
    );
    expect(await service.getTokenLogoSource(56, tokenAddressFor(56))).toBe(
      'https://assets-cdn.trustwallet.com/56/logo.png',
    );
    expect(await service.getTokenLogoSource(1, A3)).toBeNull();
    expect(await service.getTokenLogoSource(0, A2)).toBeNull();
    expect(await service.getTokenLogoSource(1, 'not-an-address')).toBeNull();
  });

  it('replaces the previous token index on reinstall', async () => {
    let body = JSON.stringify({
      tokens: [{ chainId: 1, address: A1, logoURI: 'https://assets-cdn.trustwallet.com/old.png' }],
    });
    const getBody = (): string => body;
    const routes: Record<string, RouteHandler> = Object.fromEntries(
      TOKEN_DATASETS.map(dataset => [dataset.url, () => textResponse(getBody())] as const),
    );
    const service = makeService({ fetchImpl: makeFetch(routes) });

    const first = await service.installPack('token-logos');
    // Every dataset lists the same explicit (1, A1) entry: the composite key keeps one row.
    expect(first.accepted).toBe(1);
    expect(first.skipped).toBe(TOKEN_DATASETS.length - 1);
    expect(first.datasets[0]).toEqual({
      label: TOKEN_DATASETS[0].label,
      accepted: 1,
      skipped: 0,
    });
    expect(first.datasets[1]).toEqual({
      label: TOKEN_DATASETS[1].label,
      accepted: 0,
      skipped: 1,
    });

    body = JSON.stringify({
      tokens: [{ chainId: 1, address: A2, logoURI: 'https://assets-cdn.trustwallet.com/new.png' }],
    });
    const second = await service.installPack('token-logos');
    expect(second.pack.itemCount).toBe(1);

    const rows = await db.select().from(schema.tokenLogoIndex);
    expect(rows.map(row => row.address)).toEqual([A2]);
  });
});

describe('MetadataPackService.installPack — phishing-addresses', () => {
  const CSV = [
    FORTA_HEADER,
    `${A1.toUpperCase().replace('0X', '0x')},Fake_Phishing3901,phish-hack,true`,
    `${A2},,phish-hack,false`,
    '0x1234,tag,labels,false',
    `${A1},Duplicate,second,false`,
  ].join('\n');

  it('installs the set and answers lookups case-insensitively', async () => {
    const service = makeService({
      fetchImpl: makeFetch({ [FORTA_DATASET.url]: () => textResponse(CSV) }),
    });

    const result = await service.installPack('phishing-addresses');

    expect(result.accepted).toBe(2);
    expect(result.skipped).toBe(2);
    expect(result.datasets).toEqual([
      { label: 'labels/1/phishing_scams.csv', accepted: 2, skipped: 2 },
    ]);

    expect(await service.lookupPhishing(A1)).toEqual({
      tag: 'Fake_Phishing3901',
      labels: 'phish-hack',
      sourceChainId: 1,
    });
    expect(await service.lookupPhishing(`0x${A1.slice(2).toUpperCase()}`)).toEqual({
      tag: 'Fake_Phishing3901',
      labels: 'phish-hack',
      sourceChainId: 1,
    });
    expect(await service.lookupPhishing(A2)).toEqual({
      tag: '',
      labels: 'phish-hack',
      sourceChainId: 1,
    });
    expect(await service.lookupPhishing(A3)).toBeNull();
    expect(await service.lookupPhishing('not-an-address')).toBeNull();
  });

  it('replaces the previous set on reinstall', async () => {
    let body = [FORTA_HEADER, `${A1},old,labels,false`].join('\n');
    const service = makeService({
      fetchImpl: makeFetch({ [FORTA_DATASET.url]: () => textResponse(body) }),
    });
    await service.installPack('phishing-addresses');
    body = [FORTA_HEADER, `${A2},new,labels,false`].join('\n');
    await service.installPack('phishing-addresses');

    expect(await service.lookupPhishing(A1)).toBeNull();
    expect(await service.lookupPhishing(A2)).toMatchObject({ tag: 'new' });
  });
});

describe('MetadataPackService.installPack — failures keep prior data intact', () => {
  const goodCsv = [ETH_HEADER, `${A1},1,exchange,Kept`].join('\n');

  const expectPriorInstallKept = async () => {
    const rows = await db.select().from(schema.addressLabels);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ address: A1, label: 'Kept', source: 'pack' });
    const packs = await db.select().from(schema.metadataPacks);
    expect(packs).toHaveLength(1);
    expect(packs[0]?.itemCount).toBe(1);
  };

  it('rejects an unknown pack id with MetadataPackNotFoundError', async () => {
    const service = makeService();
    await expect(service.installPack('nope')).rejects.toBeInstanceOf(MetadataPackNotFoundError);
    expect(await db.select().from(schema.metadataPacks)).toHaveLength(0);
  });

  it('maps a non-2xx response to MetadataPackDownloadError and changes nothing', async () => {
    const routes: Record<string, RouteHandler> = {
      [ETH_LABELS_DATASET.url]: () => textResponse(goodCsv),
    };
    const service = makeService({ fetchImpl: makeFetch(routes) });
    await service.installPack('public-labels');

    routes[ETH_LABELS_DATASET.url] = () => textResponse('gone', 404, 'Not Found');
    await expect(service.installPack('public-labels')).rejects.toThrowError(
      new MetadataPackDownloadError('accounts.csv', 'HTTP 404 Not Found'),
    );
    await expectPriorInstallKept();
  });

  it('rejects an empty body', async () => {
    const service = makeService({
      fetchImpl: makeFetch({ [ETH_LABELS_DATASET.url]: () => textResponse('') }),
    });
    await expect(service.installPack('public-labels')).rejects.toThrowError(
      'Pack download failed: accounts.csv: empty response body',
    );
  });

  it('rejects a body streamed past the 25 MB cap', async () => {
    const chunk = new Uint8Array(1024 * 1024);
    const service = makeService({
      fetchImpl: makeFetch({
        [ETH_LABELS_DATASET.url]: () =>
          new Response(
            new ReadableStream<Uint8Array>({
              start(controller) {
                for (let index = 0; index < 26; index += 1) controller.enqueue(chunk);
                controller.close();
              },
            }),
          ),
      }),
    });
    await expect(service.installPack('public-labels')).rejects.toThrowError(
      /accounts\.csv: response body exceeds 26214400 bytes/,
    );
    expect(await db.select().from(schema.addressLabels)).toHaveLength(0);
  });

  it('rejects an oversized declared content-length without reading the body', async () => {
    const service = makeService({
      fetchImpl: makeFetch({
        [ETH_LABELS_DATASET.url]: () =>
          new Response('{"tokens":[]}', {
            status: 200,
            headers: { 'content-length': '99999999' },
          }),
      }),
    });
    await expect(service.installPack('public-labels')).rejects.toThrowError(
      /accounts\.csv: response too large \(99999999 bytes, limit 26214400\)/,
    );
  });

  it('retries a network-level dataset failure (e.g. connect timeout) and succeeds', async () => {
    let attempts = 0;
    const fetchImpl = vi.fn<typeof fetch>(async () => {
      attempts += 1;
      if (attempts < 3) {
        throw new TypeError('fetch failed', {
          cause: new Error('Connect Timeout Error (attempted addresses: 185.199.108.133:443)'),
        });
      }
      return textResponse(goodCsv);
    });
    const service = makeService({ fetchImpl, retryDelayMs: 0 });
    const result = await service.installPack('public-labels');
    expect(attempts).toBe(3);
    expect(result.accepted).toBe(1);
    expect(await db.select().from(schema.addressLabels)).toHaveLength(1);
  });

  it('gives up after the attempt budget and reports the network reason', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => {
      throw new TypeError('fetch failed', { cause: new Error('Connect Timeout Error') });
    });
    const service = makeService({ fetchImpl, retryDelayMs: 0 });
    await expect(service.installPack('public-labels')).rejects.toThrowError(
      'Pack download failed: accounts.csv: fetch failed: Connect Timeout Error',
    );
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(await db.select().from(schema.addressLabels)).toHaveLength(0);
  });

  it('times out a hanging dataset request', async () => {
    const hangingFetch = vi.fn<typeof fetch>(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          const signal = init?.signal;
          const abort = () =>
            reject(Object.assign(new Error('The operation was aborted'), { name: 'AbortError' }));
          if (signal?.aborted) abort();
          else signal?.addEventListener('abort', abort, { once: true });
        }),
    );
    const service = makeService({ fetchImpl: hangingFetch, datasetTimeoutMs: 20 });
    await expect(service.installPack('public-labels')).rejects.toThrowError(
      'Pack download failed: accounts.csv: timed out after 20 ms',
    );
  });

  it('wraps invalid JSON in MetadataPackParseError', async () => {
    const routes = tokenRoutes();
    routes[TOKEN_DATASETS[0].url] = () => textResponse('{not json');
    const service = makeService({ fetchImpl: makeFetch(routes) });
    await expect(service.installPack('token-logos')).rejects.toBeInstanceOf(MetadataPackParseError);
    await expect(service.installPack('token-logos')).rejects.toThrowError(
      /Pack parse failed: ethereum tokenlist\.json: invalid JSON/,
    );
    expect(await db.select().from(schema.tokenLogoIndex)).toHaveLength(0);
  });

  it('wraps a tokenlist without a tokens array in MetadataPackParseError', async () => {
    const routes = tokenRoutes();
    routes[TOKEN_DATASETS[0].url] = () => textResponse('{"name":"x"}');
    const service = makeService({ fetchImpl: makeFetch(routes) });
    await expect(service.installPack('token-logos')).rejects.toThrowError(
      /Pack parse failed: ethereum tokenlist\.json: TrustWallet tokenlist is missing the tokens array/,
    );
  });

  it('wraps a CSV with missing required columns in MetadataPackParseError', async () => {
    const service = makeService({
      fetchImpl: makeFetch({
        [ETH_LABELS_DATASET.url]: () =>
          textResponse(['address,chainId,label', `${A1},1,x`].join('\n')),
      }),
    });
    await expect(service.installPack('public-labels')).rejects.toThrowError(
      /Pack parse failed: accounts\.csv: eth-labels accounts\.csv is missing required column\(s\): nameTag/,
    );
  });

  it('fails the whole install when one of several datasets fails', async () => {
    const routes = tokenRoutes();
    const failing = TOKEN_DATASETS[5];
    routes[failing.url] = () => textResponse('boom', 500, 'Internal Server Error');
    const service = makeService({ fetchImpl: makeFetch(routes) });

    await expect(service.installPack('token-logos')).rejects.toThrowError(
      new MetadataPackDownloadError(failing.label, 'HTTP 500 Internal Server Error'),
    );
    expect(await db.select().from(schema.tokenLogoIndex)).toHaveLength(0);
    expect(await db.select().from(schema.metadataPacks)).toHaveLength(0);
  });

  it('shares one in-flight install between concurrent callers and retries after failure', async () => {
    let release!: () => void;
    const gate = new Promise<void>(resolve => {
      release = resolve;
    });
    let fail = false;
    const fetchImpl = vi.fn<typeof fetch>(async () => {
      await gate;
      if (fail) return textResponse('nope', 503, 'Service Unavailable');
      return textResponse(goodCsv);
    });
    const service = makeService({ fetchImpl });

    const first = service.installPack('public-labels');
    const second = service.installPack('public-labels');
    expect(second).toBe(first);
    release();
    const [firstResult, secondResult] = await Promise.all([first, second]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(firstResult).toEqual(secondResult);

    fail = true;
    await expect(service.installPack('public-labels')).rejects.toThrowError(
      /HTTP 503 Service Unavailable/,
    );
    fail = false;
    const retried = await service.installPack('public-labels');
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(retried.accepted).toBe(1);
  });

  it('rolls back the transaction when a statement fails mid-install', async () => {
    const routes = tokenRoutes();
    const service = makeService({ fetchImpl: makeFetch(routes) });
    await service.installPack('token-logos');
    const installed = await service.listPacks();
    const before = installed.find(pack => pack.id === 'token-logos');
    expect(before?.itemCount).toBe(TOKEN_DATASETS.length);

    const replacement = tokenRoutes();
    const firstDataset = TOKEN_DATASETS[0];
    if (firstDataset?.chainId === undefined)
      throw new Error('catalog token dataset missing chainId');
    replacement[firstDataset.url] = () =>
      textResponse(
        JSON.stringify({
          tokens: [{ address: A3, logoURI: 'https://assets-cdn.trustwallet.com/replacement.png' }],
        }),
      );
    const failingService = makeService({ fetchImpl: makeFetch(replacement) });

    await db.execute(sql.raw('ALTER TABLE metadata_packs RENAME TO metadata_packs_off'));
    try {
      await expect(failingService.installPack('token-logos')).rejects.toThrow();
    } finally {
      await db.execute(sql.raw('ALTER TABLE metadata_packs_off RENAME TO metadata_packs'));
    }

    const logoRows = await db.select().from(schema.tokenLogoIndex);
    expect(logoRows.map(row => row.address)).not.toContain(A3);
    expect(logoRows).toHaveLength(TOKEN_DATASETS.length);
    const after = (await service.listPacks()).find(pack => pack.id === 'token-logos');
    expect(after?.itemCount).toBe(before?.itemCount);
    expect(after?.installedAt).toBe(before?.installedAt);
  });
});

describe('MetadataPackService.removePack', () => {
  it('rejects unknown packs and packs that are not installed', async () => {
    const service = makeService();
    await expect(service.removePack('nope')).rejects.toBeInstanceOf(MetadataPackNotFoundError);
    await expect(service.removePack('public-labels')).rejects.toBeInstanceOf(
      MetadataPackNotInstalledError,
    );
  });

  it('removes only the pack rows for public-labels', async () => {
    await db.insert(schema.addressLabels).values([
      { chainId: 1, address: A3, label: 'User', note: null, source: 'user' },
      { chainId: 1, address: A4, label: 'Builtin', note: null, source: 'builtin' },
    ]);
    const csv = [ETH_HEADER, `${A1},1,exchange,Pack`].join('\n');
    const service = makeService({
      fetchImpl: makeFetch({ [ETH_LABELS_DATASET.url]: () => textResponse(csv) }),
    });
    await service.installPack('public-labels');

    await service.removePack('public-labels');

    const rows = await db.select().from(schema.addressLabels);
    expect(rows.map(row => row.address).sort()).toEqual([A3, A4].sort());
    expect(await db.select().from(schema.metadataPacks)).toHaveLength(0);
    await expect(service.removePack('public-labels')).rejects.toBeInstanceOf(
      MetadataPackNotInstalledError,
    );
  });

  it('removes phishing rows and the install record', async () => {
    const csv = [FORTA_HEADER, `${A1},tag,labels,false`].join('\n');
    const service = makeService({
      fetchImpl: makeFetch({ [FORTA_DATASET.url]: () => textResponse(csv) }),
    });
    await service.installPack('phishing-addresses');
    await service.removePack('phishing-addresses');

    expect(await db.select().from(schema.phishingAddresses)).toHaveLength(0);
    expect(await service.lookupPhishing(A1)).toBeNull();
    expect(await db.select().from(schema.metadataPacks)).toHaveLength(0);
  });

  it('removes token rows and the logo cache directory', async () => {
    const service = makeService({ fetchImpl: makeFetch(tokenRoutes()) });
    await service.installPack('token-logos');
    mkdirSync(join(logoCacheDir, '1'), { recursive: true });
    writeFileSync(join(logoCacheDir, '1', `${A1}.img`), PNG_BYTES);

    await service.removePack('token-logos');

    expect(await db.select().from(schema.tokenLogoIndex)).toHaveLength(0);
    expect(await db.select().from(schema.metadataPacks)).toHaveLength(0);
    expect(existsSync(logoCacheDir)).toBe(false);
  });

  it('refuses to delete a cache directory that is not the metadata/token-logo-cache layout', async () => {
    const service = makeService({
      fetchImpl: makeFetch(tokenRoutes()),
      cacheDir: () => join(cacheRoot, 'not-the-cache-layout'),
    });
    await service.installPack('token-logos');
    const foreignDir = join(cacheRoot, 'not-the-cache-layout');
    mkdirSync(foreignDir, { recursive: true });
    writeFileSync(join(foreignDir, 'keep.txt'), 'keep');

    await service.removePack('token-logos');

    expect(existsSync(join(foreignDir, 'keep.txt'))).toBe(true);
    expect(await db.select().from(schema.tokenLogoIndex)).toHaveLength(0);
    expect(await db.select().from(schema.metadataPacks)).toHaveLength(0);
    rmSync(foreignDir, { recursive: true, force: true });
  });
});

describe('MetadataPackService.resolveTokenLogo', () => {
  const LOGO_URL = 'https://assets-cdn.trustwallet.com/ethereum/assets/logo.png';

  const seedToken = async (address: `0x${string}` = A1, logoUri = LOGO_URL) => {
    await db.insert(schema.tokenLogoIndex).values({ chainId: 1, address, logoUri });
  };

  it('returns null without fetching when no logo source is indexed', async () => {
    const fetchImpl = makeFetch({});
    const service = makeService({ fetchImpl });
    expect(await service.resolveTokenLogo(1, A1)).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('returns null for invalid chain or address without touching the database', async () => {
    const fetchImpl = makeFetch({});
    const service = makeService({ fetchImpl });
    expect(await service.resolveTokenLogo(0, A1)).toBeNull();
    expect(await service.resolveTokenLogo(1.5, A1)).toBeNull();
    expect(await service.resolveTokenLogo(1, '../etc/passwd')).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('fetches the logo, sniffs its type, caches the file and serves later calls from disk', async () => {
    await seedToken();
    const fetchImpl = makeFetch({ [LOGO_URL]: () => new Response(PNG_BYTES, { status: 200 }) });
    const service = makeService({ fetchImpl });

    const first = await service.resolveTokenLogo(1, `0x${A1.slice(2).toUpperCase()}`);
    expect(first?.contentType).toBe('image/png');
    expect(first?.bytes).toEqual(PNG_BYTES);
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    const cacheFile = join(logoCacheDir, '1', `${A1}.img`);
    expect(readFileSync(cacheFile)).toEqual(Buffer.from(PNG_BYTES));

    const second = await service.resolveTokenLogo(1, A1);
    expect(second?.contentType).toBe('image/png');
    expect(second?.bytes).toEqual(PNG_BYTES);
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    // A fresh service instance also reads the file instead of refetching.
    const diskFetch = vi.fn<typeof fetch>(async () => {
      throw new Error('must not fetch');
    });
    const otherService = makeService({ fetchImpl: diskFetch });
    const third = await otherService.resolveTokenLogo(1, A1);
    expect(third?.contentType).toBe('image/png');
    expect(diskFetch).not.toHaveBeenCalled();
  });

  it.each([
    ['jpeg', JPEG_BYTES, 'image/jpeg'],
    ['gif', GIF_BYTES, 'image/gif'],
    ['webp', WEBP_BYTES, 'image/webp'],
  ])('accepts %s image bytes', async (_name, bytes, contentType) => {
    await seedToken();
    const service = makeService({
      fetchImpl: makeFetch({ [LOGO_URL]: () => new Response(bytes, { status: 200 }) }),
    });
    const resolved = await service.resolveTokenLogo(1, A1);
    expect(resolved?.contentType).toBe(contentType);
    expect(resolved?.bytes).toEqual(bytes);
  });

  it('ignores and replaces a corrupt cache file', async () => {
    await seedToken();
    mkdirSync(join(logoCacheDir, '1'), { recursive: true });
    writeFileSync(join(logoCacheDir, '1', `${A1}.img`), 'not an image');
    const fetchImpl = makeFetch({ [LOGO_URL]: () => new Response(JPEG_BYTES, { status: 200 }) });
    const service = makeService({ fetchImpl });

    const resolved = await service.resolveTokenLogo(1, A1);

    expect(resolved?.contentType).toBe('image/jpeg');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(readFileSync(join(logoCacheDir, '1', `${A1}.img`))).toEqual(Buffer.from(JPEG_BYTES));
  });

  it('returns null, caches the failure and refetches only after the 10 minute TTL', async () => {
    await seedToken();
    const fetchImpl = makeFetch({ [LOGO_URL]: () => textResponse('unavailable', 503) });
    const service = makeService({ fetchImpl });

    expect(await service.resolveTokenLogo(1, A1)).toBeNull();
    expect(await service.resolveTokenLogo(1, A1)).toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    clockMs += 9 * 60_000;
    expect(await service.resolveTokenLogo(1, A1)).toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    clockMs += 60_000 + 1;
    expect(await service.resolveTokenLogo(1, A1)).toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('retries a network-level logo failure once and then serves the image', async () => {
    await seedToken();
    let attempts = 0;
    const fetchImpl = vi.fn<typeof fetch>(async () => {
      attempts += 1;
      if (attempts === 1) {
        throw new TypeError('fetch failed', { cause: new Error('Connect Timeout Error') });
      }
      return new Response(PNG_BYTES, { status: 200 });
    });
    const service = makeService({ fetchImpl, retryDelayMs: 0 });

    const resolved = await service.resolveTokenLogo(1, A1);
    expect(resolved?.contentType).toBe('image/png');
    expect(attempts).toBe(2);
    expect(existsSync(join(logoCacheDir, '1', `${A1}.img`))).toBe(true);
  });

  it('caches the failure after both network attempts fail', async () => {
    await seedToken();
    const fetchImpl = vi.fn<typeof fetch>(async () => {
      throw new TypeError('fetch failed', { cause: new Error('Connect Timeout Error') });
    });
    const service = makeService({ fetchImpl, retryDelayMs: 0 });

    expect(await service.resolveTokenLogo(1, A1)).toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(await service.resolveTokenLogo(1, A1)).toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('rejects non-image responses and caches the failure', async () => {
    await seedToken();
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"></svg>';
    const fetchImpl = makeFetch({ [LOGO_URL]: () => textResponse(svg) });
    const service = makeService({ fetchImpl });

    expect(await service.resolveTokenLogo(1, A1)).toBeNull();
    expect(await service.resolveTokenLogo(1, A1)).toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(existsSync(join(logoCacheDir, '1', `${A1}.img`))).toBe(false);
  });

  it('rejects a logo body larger than 1 MB', async () => {
    await seedToken();
    const header = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const fetchImpl = makeFetch({
      [LOGO_URL]: () =>
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(header);
              controller.enqueue(new Uint8Array(1_000_000));
              controller.close();
            },
          }),
        ),
    });
    const service = makeService({ fetchImpl });

    expect(await service.resolveTokenLogo(1, A1)).toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(await service.resolveTokenLogo(1, A1)).toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('refuses to fetch a non-https logo URL stored in the index', async () => {
    await seedToken(A1, 'http://assets-cdn.trustwallet.com/logo.png');
    const fetchImpl = makeFetch({});
    const service = makeService({ fetchImpl });

    expect(await service.resolveTokenLogo(1, A1)).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('shares one in-flight fetch between concurrent requests for the same key', async () => {
    await seedToken();
    let release!: () => void;
    const gate = new Promise<void>(resolve => {
      release = resolve;
    });
    const fetchImpl = vi.fn<typeof fetch>(async () => {
      await gate;
      return new Response(PNG_BYTES, { status: 200 });
    });
    const service = makeService({ fetchImpl });

    const pending = Promise.all([service.resolveTokenLogo(1, A1), service.resolveTokenLogo(1, A1)]);
    release();
    const [first, second] = await pending;

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(first?.contentType).toBe('image/png');
    expect(second?.contentType).toBe('image/png');
  });

  it('propagates database lookup failures instead of reporting "no logo"', async () => {
    const service = makeService();
    await db.execute(sql.raw('ALTER TABLE token_logo_index RENAME TO token_logo_index_off'));
    try {
      await expect(service.resolveTokenLogo(1, A1)).rejects.toThrow();
    } finally {
      await db.execute(sql.raw('ALTER TABLE token_logo_index_off RENAME TO token_logo_index'));
    }
  });

  it('still serves fetched bytes when the cache directory cannot be written', async () => {
    await seedToken();
    const blocked = join(cacheRoot, 'blocked');
    writeFileSync(blocked, 'file blocking the directory');
    const service = makeService({
      cacheDir: () => blocked,
      fetchImpl: makeFetch({ [LOGO_URL]: () => new Response(PNG_BYTES, { status: 200 }) }),
    });

    const resolved = await service.resolveTokenLogo(1, A1);
    expect(resolved?.contentType).toBe('image/png');
    expect(resolved?.bytes).toEqual(PNG_BYTES);
  });

  it('caps the negative cache at 500 entries and evicts the oldest key', async () => {
    const addresses: Array<`0x${string}`> = [];
    for (let index = 0; index < 501; index += 1) {
      const address = addressOf(0x90000 + index);
      addresses.push(address);
      await db.insert(schema.tokenLogoIndex).values({
        chainId: 1,
        address,
        logoUri: `https://assets-cdn.trustwallet.com/${index}.png`,
      });
    }
    const fetchImpl = vi.fn<typeof fetch>(async () => textResponse('down', 500));
    const service = makeService({ fetchImpl });

    for (const address of addresses) {
      expect(await service.resolveTokenLogo(1, address)).toBeNull();
    }
    expect(fetchImpl).toHaveBeenCalledTimes(501);

    // The oldest key (index 0) was evicted by the 501st failure and refetches; remembering
    // that new failure evicts index 1 (the then-oldest) but keeps index 2.
    expect(await service.resolveTokenLogo(1, addresses[0])).toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(502);
    expect(await service.resolveTokenLogo(1, addresses[2])).toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(502);
  });
});
