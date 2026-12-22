import { parseAbi, getAddress, type Address, type ContractFunctionParameters } from 'viem';

import { knownTokensForChain, type KnownToken } from '@/config/knownTokens';
import { classifyTokenOverview } from '@/services/tokenClassification';
import { createRpcClient } from '@/util/realTimeData';
import { MULTICALL3_ADDRESS, readMulticallBigint, readMulticallValue } from '@/util/multicall';
import { HEX_ADDRESS_RE } from '@/util/address';
import { readStorageItem, writeStorageItem } from '@/util/storageAccess';
import { VIEWED_TOKENS_STORAGE_PREFIX } from '@/util/storageKeys';
import { bindQueryFn, createQueryCache, createQueryHook } from '@/util/useQuery';

export const VIEWED_TOKENS_MAX_ENTRIES = 50;

export type ViewedTokenEntry = {
  address: string;
  symbol?: string;
  name?: string;
  firstSeen: string;
};

type ViewedTokenMeta = { symbol?: string | null; name?: string | null };

export type ViewedTokenStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const viewedTokensStorageKey = (chainId: number): string =>
  `${VIEWED_TOKENS_STORAGE_PREFIX}${chainId}`;

const nonEmpty = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
};

const toEntry = (value: unknown): ViewedTokenEntry | null => {
  if (typeof value !== 'object' || value === null) return null;
  const record = value as {
    address?: unknown;
    symbol?: unknown;
    name?: unknown;
    firstSeen?: unknown;
  };
  if (
    typeof record.address !== 'string' ||
    !HEX_ADDRESS_RE.test(record.address) ||
    typeof record.firstSeen !== 'string'
  ) {
    return null;
  }
  const symbol = nonEmpty(record.symbol);
  const name = nonEmpty(record.name);
  return {
    address: record.address,
    ...(symbol !== undefined ? { symbol } : {}),
    ...(name !== undefined ? { name } : {}),
    firstSeen: record.firstSeen,
  };
};

export function parseViewedTokens(raw: string | null): ViewedTokenEntry[] {
  if (raw === null) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return parsed
    .map(toEntry)
    .filter((entry): entry is ViewedTokenEntry => entry !== null)
    .slice(0, VIEWED_TOKENS_MAX_ENTRIES);
}

export function readViewedTokens(
  chainId: number,
  storage?: ViewedTokenStorage,
): ViewedTokenEntry[] {
  return parseViewedTokens(readStorageItem(viewedTokensStorageKey(chainId), null, storage));
}

const writeViewedTokens = (
  chainId: number,
  entries: readonly ViewedTokenEntry[],
  storage?: ViewedTokenStorage,
): ViewedTokenEntry[] => {
  writeStorageItem(viewedTokensStorageKey(chainId), JSON.stringify(entries), storage);
  return [...entries];
};

export function mergeViewedEntries(
  existing: readonly ViewedTokenEntry[],
  next: ViewedTokenEntry,
  cap: number = VIEWED_TOKENS_MAX_ENTRIES,
): ViewedTokenEntry[] {
  const lower = next.address.toLowerCase();
  const prior = existing.find(entry => entry.address.toLowerCase() === lower);
  const symbol = next.symbol ?? prior?.symbol;
  const name = next.name ?? prior?.name;
  const merged: ViewedTokenEntry = {
    address: next.address,
    ...(symbol !== undefined ? { symbol } : {}),
    ...(name !== undefined ? { name } : {}),
    firstSeen: prior?.firstSeen ?? next.firstSeen,
  };
  return [merged, ...existing.filter(entry => entry.address.toLowerCase() !== lower)].slice(0, cap);
}

export function recordViewedToken(
  chainId: number,
  address: string,
  meta: ViewedTokenMeta = {},
  storage?: ViewedTokenStorage,
): ViewedTokenEntry[] {
  let checksummed: string;
  try {
    checksummed = getAddress(address);
  } catch {
    return readViewedTokens(chainId, storage);
  }
  const symbol = nonEmpty(meta.symbol);
  const name = nonEmpty(meta.name);
  const entry: ViewedTokenEntry = {
    address: checksummed,
    ...(symbol !== undefined ? { symbol } : {}),
    ...(name !== undefined ? { name } : {}),
    firstSeen: new Date().toISOString(),
  };
  return writeViewedTokens(
    chainId,
    mergeViewedEntries(readViewedTokens(chainId, storage), entry),
    storage,
  );
}

export type TokenProvenance = 'curated' | 'viewed';

export type TokenDirectoryRow = {
  address: string;
  symbol: string | null;
  name: string | null;
  provenance: TokenProvenance;
};

export function mergeDirectory(
  known: readonly KnownToken[],
  viewed: readonly ViewedTokenEntry[],
): TokenDirectoryRow[] {
  const viewedByLower = new Map(viewed.map(entry => [entry.address.toLowerCase(), entry]));
  const curatedLowers = new Set(known.map(token => token.address.toLowerCase()));
  const rows: TokenDirectoryRow[] = known.map(token => ({
    address: token.address,
    symbol: token.symbol,
    name: viewedByLower.get(token.address.toLowerCase())?.name ?? null,
    provenance: 'curated',
  }));
  for (const entry of viewed) {
    if (curatedLowers.has(entry.address.toLowerCase())) continue;
    rows.push({
      address: entry.address,
      symbol: entry.symbol ?? null,
      name: entry.name ?? null,
      provenance: 'viewed',
    });
  }
  return rows;
}

export function filterByQuery<
  Row extends { address: string; symbol: string | null; name: string | null },
>(rows: readonly Row[], q: string | undefined): Row[] {
  const needle = (q ?? '').trim().toLowerCase();
  if (needle === '') return [...rows];
  return rows.filter(
    (row): boolean =>
      row.address.toLowerCase().includes(needle) ||
      (row.symbol?.toLowerCase().includes(needle) ?? false) ||
      (row.name?.toLowerCase().includes(needle) ?? false),
  );
}

export function directoryRowsForChain(chainId: number): TokenDirectoryRow[] {
  return mergeDirectory(knownTokensForChain(chainId), readViewedTokens(chainId));
}

const nameAbi = parseAbi(['function name() view returns (string)']);
const symbolAbi = parseAbi(['function symbol() view returns (string)']);
const decimalsAbi = parseAbi(['function decimals() view returns (uint8)']);
const totalSupplyAbi = parseAbi(['function totalSupply() view returns (uint256)']);

export type TokenDirectoryReads = {
  name: string | null;
  symbol: string | null;
  decimals: number | null;
  totalSupply: bigint | null;
};

type TokenDirectoryPage = {
  chainId: number;
  addressesKey: string;
  reads: Map<string, TokenDirectoryReads>;
};

export function tokenDirectoryAddressesKey(addresses: readonly string[]): string {
  return [...new Set(addresses.map(address => address.toLowerCase()))].sort().join(',');
}

export async function fetchTokenDirectoryReads(
  chainId: number,
  addressesKey: string,
): Promise<TokenDirectoryPage> {
  const lowers = addressesKey === '' ? [] : addressesKey.split(',');
  if (!(chainId > 0) || lowers.length === 0) {
    return { chainId, addressesKey, reads: new Map() };
  }

  const contracts: ContractFunctionParameters[] = [];
  for (const lower of lowers) {
    contracts.push(
      { address: lower as Address, abi: nameAbi, functionName: 'name' },
      { address: lower as Address, abi: symbolAbi, functionName: 'symbol' },
      { address: lower as Address, abi: decimalsAbi, functionName: 'decimals' },
      { address: lower as Address, abi: totalSupplyAbi, functionName: 'totalSupply' },
    );
  }

  let outcomes: readonly unknown[];
  try {
    const client = await createRpcClient(chainId);
    outcomes = await client.multicall({
      contracts,
      allowFailure: true,
      multicallAddress: MULTICALL3_ADDRESS,
    });
  } catch {
    throw new Error('Could not read token details from the RPC');
  }

  const reads = new Map<string, TokenDirectoryReads>();
  lowers.forEach((lower, tokenIndex) => {
    const base = tokenIndex * 4;
    const name = readMulticallValue(outcomes[base]);
    const symbol = readMulticallValue(outcomes[base + 1]);
    const decimals = readMulticallValue(outcomes[base + 2]);
    reads.set(lower, {
      name: typeof name === 'string' ? name : null,
      symbol: typeof symbol === 'string' ? symbol : null,
      decimals: typeof decimals === 'number' ? decimals : null,
      totalSupply: readMulticallBigint(outcomes[base + 3]),
    });
  });
  return { chainId, addressesKey, reads };
}

export const tokenDirectoryReadsCache = createQueryCache<TokenDirectoryPage, [number, string]>(
  'token-directory-reads',
);

const queryTokenDirectoryReads = bindQueryFn(fetchTokenDirectoryReads, tokenDirectoryReadsCache);

const useTokenDirectoryReadsQuery = createQueryHook({
  queryFn: queryTokenDirectoryReads,
});

export function useTokenDirectoryReads(chainId: number, addresses: readonly string[]) {
  return useTokenDirectoryReadsQuery([chainId, tokenDirectoryAddressesKey(addresses)]);
}

export function directoryStandardLabel(reads: TokenDirectoryReads | undefined): 'ERC-20' | null {
  return classifyTokenOverview(reads)?.isErc20 === true ? 'ERC-20' : null;
}
