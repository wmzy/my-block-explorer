import { useEffect, useState } from 'react';
import { parseAbi, type Address } from 'viem';

import { createRpcClient } from '@/util/realTimeData';
import { createTtlLruCache } from '@/util/ttlLruCache';
import { fetchJson as fetchJsonWithBudget } from '@/util/fetchJson';
import { isRecord } from '@/util/isRecord';
import { flattenErrorMessage } from '@/util/errorHandler';
import { IPFS_GATEWAY_STORAGE_KEY } from '@/util/storageKeys';
import { readStorageItem, removeStorageItem, writeStorageItem } from '@/util/storageAccess';

export { IPFS_GATEWAY_STORAGE_KEY };

export const DEFAULT_IPFS_GATEWAY = 'https://ipfs.io';

export const NFT_METADATA_CACHE_TTL_MS = 60 * 60 * 1000;

const NFT_METADATA_FETCH_TIMEOUT_MS = 5_000;

export type NftMetadataStandard = 'erc721' | 'erc1155';

export type NftMetadataItem = {
  contract: string;
  tokenId: string;
  standard: NftMetadataStandard;
};

export type NftMetadataOutcome =
  | { status: 'ok'; name: string | null; image: string | null; description: string | null }
  | { status: 'none' }
  | { status: 'unavailable' };

export function nftMetadataKey(
  contract: string,
  tokenId: string,
  standard: NftMetadataStandard,
): string {
  return `${contract.toLowerCase()}:${tokenId}:${standard}`;
}

const DECIMAL_TOKEN_ID = /^\d+$/;

const parseTokenId = (tokenId: string): bigint | null => {
  if (!DECIMAL_TOKEN_ID.test(tokenId)) return null;
  try {
    return BigInt(tokenId);
  } catch {
    return null;
  }
};

const tokenIdToHex64 = (tokenId: string): string | null => {
  const parsed = parseTokenId(tokenId);
  return parsed === null ? null : parsed.toString(16).padStart(64, '0');
};

export function substituteUriId(uri: string, tokenId: string): string | null {
  if (!uri.includes('{id}')) return uri;
  const hex = tokenIdToHex64(tokenId);
  return hex === null ? null : uri.replaceAll('{id}', hex);
}

const CIDV0_PATTERN = /^Qm[1-9A-HJ-NP-Za-km-z]{44}$/;
const CIDV1_PATTERN = /^baf[a-z0-9]{10,}$/;

export function resolveIpfsUri(uri: string, gateway: string): string | null {
  if (uri.startsWith('http://') || uri.startsWith('https://') || uri.startsWith('data:')) {
    return uri;
  }

  if (uri.startsWith('ipfs://')) {
    let rest = uri.slice('ipfs://'.length);
    if (rest.startsWith('ipfs/')) rest = rest.slice('ipfs/'.length);
    return rest === '' ? null : `${gateway}/ipfs/${rest}`;
  }

  const pathForm = uri.startsWith('/') ? uri.slice(1) : uri;
  if (pathForm.startsWith('ipfs/')) {
    const rest = pathForm.slice('ipfs/'.length);
    return rest === '' ? null : `${gateway}/ipfs/${rest}`;
  }

  if (CIDV0_PATTERN.test(uri) || CIDV1_PATTERN.test(uri)) {
    return `${gateway}/ipfs/${uri}`;
  }

  return null;
}

export function normalizeIpfsGateway(value: string): string {
  const trimmed = value.trim();
  if (trimmed === '') return '';
  const bare = trimmed.replace(/\/+$/, '');
  if (bare === '') return '';
  return bare.includes('://') ? bare : `https://${bare}`;
}

export function getIpfsGateway(): string {
  const stored = readStorageItem(IPFS_GATEWAY_STORAGE_KEY);
  const normalized = stored === null ? '' : normalizeIpfsGateway(stored);
  return normalized === '' ? DEFAULT_IPFS_GATEWAY : normalized;
}

export function setIpfsGateway(value: string): void {
  const normalized = normalizeIpfsGateway(value);
  if (normalized === '') {
    removeStorageItem(IPFS_GATEWAY_STORAGE_KEY);
  } else {
    writeStorageItem(IPFS_GATEWAY_STORAGE_KEY, normalized);
  }
}

type NftMetadataFields = {
  name: string | null;
  image: string | null;
  description: string | null;
};

const readTrimmedField = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : null;

const IMAGE_FIELDS = ['image', 'image_url', 'image_data'] as const;

export function pickNftMetadataFields(json: unknown): NftMetadataFields | null {
  if (!isRecord(json)) {
    return null;
  }
  const record = json;
  const image = IMAGE_FIELDS.map(field => record[field]).find(
    value => typeof value === 'string' && value.trim() !== '',
  );
  return {
    name: readTrimmedField(record.name),
    image: typeof image === 'string' ? image : null,
    description: readTrimmedField(record.description),
  };
}

export function isContractRevertError(error: unknown): boolean {
  return /revert/i.test(flattenErrorMessage(error));
}

export type NftUriReader = (call: {
  address: string;
  functionName: 'tokenURI' | 'uri';
  tokenId: bigint;
}) => Promise<unknown>;

export type NftJsonFetcher = (url: string) => Promise<unknown>;

type NftMetadataDeps = {
  readUri?: NftUriReader;
  fetchJson?: NftJsonFetcher;
};

const tokenUriAbi = parseAbi(['function tokenURI(uint256 tokenId) view returns (string)']);
const uriAbi = parseAbi(['function uri(uint256 id) view returns (string)']);

type RpcClient = Awaited<ReturnType<typeof createRpcClient>>;

const makeDefaultReadUri = (chainId: number): NftUriReader => {
  let clientPromise: Promise<RpcClient> | undefined;
  return async call => {
    clientPromise ??= createRpcClient(chainId);
    const client = await clientPromise;
    if (call.functionName === 'tokenURI') {
      return client.readContract({
        address: call.address as Address,
        abi: tokenUriAbi,
        functionName: 'tokenURI',
        args: [call.tokenId],
      });
    }
    return client.readContract({
      address: call.address as Address,
      abi: uriAbi,
      functionName: 'uri',
      args: [call.tokenId],
    });
  };
};

const defaultFetchJson = (url: string): Promise<unknown> =>
  fetchJsonWithBudget(url, NFT_METADATA_FETCH_TIMEOUT_MS);

const NONE_OUTCOME: NftMetadataOutcome = Object.freeze({ status: 'none' });
const UNAVAILABLE_OUTCOME: NftMetadataOutcome = Object.freeze({
  status: 'unavailable',
});

const NFT_METADATA_CACHE_MAX_ENTRIES = 2_000;
const metadataCache = createTtlLruCache<NftMetadataOutcome>({
  ttlMs: NFT_METADATA_CACHE_TTL_MS,
  maxEntries: NFT_METADATA_CACHE_MAX_ENTRIES,
});

const inflight = new Map<string, Promise<NftMetadataOutcome>>();

const outcomeCacheKey = (gateway: string, chainId: number, itemKey: string): string =>
  `${gateway}|${chainId}:${itemKey}`;

export function resetNftMetadataCacheForTests(): void {
  metadataCache.clear();
  inflight.clear();
}

const resolveOne = async (
  item: NftMetadataItem,
  gateway: string,
  readUri: NftUriReader,
  fetchJson: NftJsonFetcher,
): Promise<NftMetadataOutcome> => {
  const tokenId = parseTokenId(item.tokenId);
  if (tokenId === null) return NONE_OUTCOME;

  let rawUri: unknown;
  try {
    rawUri = await readUri({
      address: item.contract,
      functionName: item.standard === 'erc1155' ? 'uri' : 'tokenURI',
      tokenId,
    });
  } catch (error) {
    return isContractRevertError(error) ? NONE_OUTCOME : UNAVAILABLE_OUTCOME;
  }
  if (typeof rawUri !== 'string') return NONE_OUTCOME;

  const substituted = substituteUriId(rawUri, item.tokenId);
  if (substituted === null) return NONE_OUTCOME;

  const url = resolveIpfsUri(substituted, gateway);
  if (url === null || (!url.startsWith('http://') && !url.startsWith('https://'))) {
    return NONE_OUTCOME;
  }

  let json: unknown;
  try {
    json = await fetchJson(url);
  } catch {
    return UNAVAILABLE_OUTCOME;
  }

  const fields = pickNftMetadataFields(json);
  if (fields === null) return UNAVAILABLE_OUTCOME;

  return {
    status: 'ok',
    name: fields.name,
    description: fields.description,
    image: fields.image === null ? null : resolveIpfsUri(fields.image, gateway),
  };
};

const launchOne = (
  entryKey: string,
  work: () => Promise<NftMetadataOutcome>,
): Promise<NftMetadataOutcome> => {
  const promise = work()
    .then(outcome => {
      if (outcome.status !== 'unavailable') {
        metadataCache.set(entryKey, outcome);
      }
      return outcome;
    })
    .catch(() => UNAVAILABLE_OUTCOME)
    .finally(() => {
      inflight.delete(entryKey);
    });
  inflight.set(entryKey, promise);
  return promise;
};

export async function fetchNftMetadataBatch(
  chainId: number,
  items: readonly NftMetadataItem[],
  deps?: NftMetadataDeps,
): Promise<Map<string, NftMetadataOutcome>> {
  const out = new Map<string, NftMetadataOutcome>();
  if (items.length === 0 || !(chainId > 0)) return out;

  const gateway = getIpfsGateway();

  const unique = new Map<string, NftMetadataItem>();
  for (const item of items) {
    const itemKey = nftMetadataKey(item.contract, item.tokenId, item.standard);
    if (!unique.has(itemKey)) unique.set(itemKey, item);
  }

  const readUri = deps?.readUri ?? makeDefaultReadUri(chainId);
  const fetchJson = deps?.fetchJson ?? defaultFetchJson;

  const pending: Array<{ itemKey: string; promise: Promise<NftMetadataOutcome> }> = [];
  for (const [itemKey, item] of unique) {
    const entryKey = outcomeCacheKey(gateway, chainId, itemKey);
    const cached = metadataCache.get(entryKey);
    if (cached !== undefined) {
      out.set(itemKey, cached);
      continue;
    }
    const existing = inflight.get(entryKey);
    if (existing !== undefined) {
      pending.push({ itemKey, promise: existing });
      continue;
    }
    pending.push({
      itemKey,
      promise: launchOne(entryKey, () => resolveOne(item, gateway, readUri, fetchJson)),
    });
  }

  await Promise.all(
    pending.map(async ({ itemKey, promise }) => {
      out.set(itemKey, await promise);
    }),
  );
  return out;
}

const nftItemsKey = (items: readonly NftMetadataItem[]): string =>
  [...items]
    .map(item => nftMetadataKey(item.contract, item.tokenId, item.standard))
    .sort()
    .join('|');

const itemsFromKey = (key: string): NftMetadataItem[] =>
  key
    .split('|')
    .filter(entry => entry !== '')
    .map(entry => {
      const standardSeparator = entry.lastIndexOf(':');
      const idSeparator = entry.indexOf(':');
      return {
        contract: entry.slice(0, idSeparator),
        tokenId: entry.slice(idSeparator + 1, standardSeparator),
        standard: entry.slice(standardSeparator + 1) === 'erc1155' ? 'erc1155' : 'erc721',
      };
    });

const EMPTY_NFT_METADATA_MAP = new Map<string, NftMetadataOutcome>();

export function useNftMetadata(
  chainId: number,
  items: readonly NftMetadataItem[],
): Map<string, NftMetadataOutcome> | undefined {
  const key = nftItemsKey(items);
  const gateway = getIpfsGateway();

  const [metadata, setMetadata] = useState<Map<string, NftMetadataOutcome> | undefined>(() =>
    key === '' ? EMPTY_NFT_METADATA_MAP : undefined,
  );

  useEffect(() => {
    if (key === '') return;
    setMetadata(undefined);
    let cancelled = false;
    void fetchNftMetadataBatch(chainId, itemsFromKey(key)).then(fetched => {
      if (!cancelled) setMetadata(fetched);
    });
    return () => {
      cancelled = true;
    };
  }, [chainId, key, gateway]);

  return key === '' ? EMPTY_NFT_METADATA_MAP : metadata;
}
