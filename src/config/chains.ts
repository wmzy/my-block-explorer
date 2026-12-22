import type { Chain } from 'viem';
import {
  anvil,
  arbitrum,
  arbitrumSepolia,
  avalanche,
  avalancheFuji,
  base,
  baseSepolia,
  berachain,
  bsc,
  bscTestnet,
  celo,
  fantom,
  gnosis,
  holesky,
  linea,
  mainnet,
  mantle,
  optimism,
  optimismSepolia,
  polygon,
  polygonAmoy,
  scroll,
  sepolia,
  unichain,
  zksync,
} from 'viem/chains';
import { getCustomChain, toViemChain } from './customChains';
import { parseStrictInteger } from '../util/strictInteger';

const STATIC_BUILT_IN_CHAINS: readonly Chain[] = [
  mainnet,
  polygon,
  bsc,
  arbitrum,
  base,
  optimism,
  avalanche,
  fantom,
  celo,
  gnosis,
  sepolia,
  holesky,
  baseSepolia,
  arbitrumSepolia,
  polygonAmoy,
  optimismSepolia,
  avalancheFuji,
  bscTestnet,
  anvil,
  scroll,
  linea,
  mantle,
  zksync,
  unichain,
  berachain,
];

export const SUPPORTED_CHAINS: Chain[] = [];

export const POPULAR_CHAINS: Chain[] = [
  mainnet,
  polygon,
  bsc,
  arbitrum,
  base,
  optimism,
  avalanche,
  fantom,
  celo,
  gnosis,
];

export function getBuiltInChainInfo(chainId: number): Chain | null {
  return SUPPORTED_CHAINS.find(chain => chain.id === chainId) ?? null;
}

function isLoopbackHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:') return false;
    return (
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === 'localhost' ||
      parsed.hostname === '[::1]' ||
      parsed.hostname === '::1'
    );
  } catch {
    return false;
  }
}

function isPlaceholderChain(chain: Chain): boolean {
  const httpUrls = chain.rpcUrls.default.http;
  return httpUrls.length > 0 && httpUrls.every(isLoopbackHttpUrl);
}

export function isBuiltInChainProtected(chainId: number): boolean {
  const candidates = chainsById.get(chainId) ?? [];
  return candidates.some(chain => !isPlaceholderChain(chain));
}

export function getChainInfo(chainId: number): Chain | null {
  const custom = getCustomChain(chainId);
  if (custom) return toViemChain(custom);
  return getBuiltInChainInfo(chainId);
}

export function getChainName(chainId: number): string {
  const chain = getChainInfo(chainId);
  return chain?.name ?? `Chain ${chainId}`;
}

export function getChainSymbol(chainId: number): string {
  const chain = getChainInfo(chainId);
  return chain?.nativeCurrency.symbol ?? 'ETH';
}

export function getNativeDecimals(chainId: number): number {
  return getChainInfo(chainId)?.nativeCurrency.decimals ?? 18;
}

export function getDefaultRpcUrl(chainId: number): string {
  const chain = getChainInfo(chainId);
  return chain?.rpcUrls.default.http[0] ?? '';
}

export function getSupportedChainIds(): number[] {
  return SUPPORTED_CHAINS.map(chain => chain.id);
}

export function isChainSupported(chainId: number): boolean {
  return getCustomChain(chainId) !== undefined || getSupportedChainIds().includes(chainId);
}

export type UserRpcConfig = {
  chainId: number;
  customRpcUrl?: string;
  timeout?: number;
  retryCount?: number;
};

export function getEffectiveRpcUrl(chainId: number, userConfig?: UserRpcConfig): string {
  if (userConfig?.customRpcUrl) {
    return userConfig.customRpcUrl;
  }

  return getDefaultRpcUrl(chainId);
}

const POPULAR_CHAIN_IDS: Set<number> = new Set(POPULAR_CHAINS.map(chain => chain.id));

const chainsById = new Map<number, Chain[]>();

function classifyChainType(
  chainId: number,
  candidates: readonly Chain[],
): 'mainnet' | 'testnet' | 'unknown' {
  if (candidates.length === 0) return 'unknown';

  if (candidates.some(chain => chain.testnet === true)) {
    return 'testnet';
  }

  const testnetIds = [
    80001,
    97,
    421611,
    421613,
    421614,
    84531,
    84532,
    420,
    69,
    43113,
    4002,
    44787,
    62320,
    10200,
  ];

  if (testnetIds.includes(chainId)) {
    return 'testnet';
  }

  const name = candidates[0].name.toLowerCase();
  if (
    name.includes('test') ||
    name.includes('sepolia') ||
    name.includes('goerli') ||
    name.includes('holesky') ||
    name.includes('mumbai') ||
    name.includes('fuji') ||
    name.includes('chiado')
  ) {
    return 'testnet';
  }

  return 'mainnet';
}

const chainIdToType = new Map<number, 'mainnet' | 'testnet' | 'unknown'>();

export function isPopularChain(chainId: number): boolean {
  return POPULAR_CHAIN_IDS.has(chainId);
}

export function getChainType(chainId: number): 'mainnet' | 'testnet' | 'unknown' {
  return chainIdToType.get(chainId) ?? 'unknown';
}

function compareByPopularityThenTypeThenName(a: Chain, b: Chain): number {
  const aIsPopular = POPULAR_CHAIN_IDS.has(a.id);
  const bIsPopular = POPULAR_CHAIN_IDS.has(b.id);
  if (aIsPopular && !bIsPopular) return -1;
  if (!aIsPopular && bIsPopular) return 1;

  const aType = chainIdToType.get(a.id);
  const bType = chainIdToType.get(b.id);
  if (aType === 'mainnet' && bType !== 'mainnet') return -1;
  if (aType !== 'mainnet' && bType === 'mainnet') return 1;

  return a.name.localeCompare(b.name);
}

type ChainIndexEntry = {
  chain: Chain;
  lowerName: string;
  compactLowerName: string;
};

const CHAIN_INDEX: ChainIndexEntry[] = [];

const SEARCH_ORDER: ChainIndexEntry[] = [];

const SORTED_CHAINS: Chain[] = [];

function computeSortedChains(entries: readonly ChainIndexEntry[]): Chain[] {
  const seen = new Set<number>();
  const unique: Chain[] = [];
  for (const { chain } of entries) {
    if (seen.has(chain.id)) continue;
    seen.add(chain.id);
    unique.push(chain);
  }
  return unique.sort(compareByPopularityThenTypeThenName);
}

export function getSortedChains(): Chain[] {
  return SORTED_CHAINS.slice();
}

export function searchChains(query: string): Chain[] {
  if (!query.trim()) return getSortedChains();

  const lowerQuery = query.toLowerCase();
  const compactQuery = lowerQuery.replace(/\s+/g, '');
  const numericQuery = parseStrictInteger(query);
  const hasNumericQuery = numericQuery !== null;

  const matches = SEARCH_ORDER.filter(entry => {
    const { chain, lowerName, compactLowerName } = entry;

    if (hasNumericQuery && chain.id === numericQuery) return true;

    if (lowerName.includes(lowerQuery)) return true;

    if (chain.id.toString().includes(query)) return true;

    if (chain.nativeCurrency.symbol.toLowerCase().includes(lowerQuery)) return true;

    if (compactLowerName.includes(compactQuery)) return true;

    return false;
  });

  return matches
    .sort((a, b) => {
      if (hasNumericQuery) {
        if (a.chain.id === numericQuery && b.chain.id !== numericQuery) return -1;
        if (a.chain.id !== numericQuery && b.chain.id === numericQuery) return 1;
      }

      const aStartsWith = a.lowerName.startsWith(lowerQuery);
      const bStartsWith = b.lowerName.startsWith(lowerQuery);
      if (aStartsWith && !bStartsWith) return -1;
      if (!aStartsWith && bStartsWith) return 1;

      return 0;
    })
    .map(entry => entry.chain);
}

let builtInChainsVersion = 0;
const builtInChainsListeners = new Set<() => void>();
let builtInChainsLoad: Promise<void> | null = null;

export function getBuiltInChainsVersion(): number {
  return builtInChainsVersion;
}

export function subscribeBuiltInChains(listener: () => void): () => void {
  builtInChainsListeners.add(listener);
  return () => {
    builtInChainsListeners.delete(listener);
  };
}

async function importFullViemChains(): Promise<typeof import('viem/chains')> {
  if (import.meta.env?.PROD === true) {
    // @ts-expect-error query-suffixed specifier: resolved by Vite's
    return import('viem/chains?full') as Promise<typeof import('viem/chains')>;
  }
  return import('viem/chains');
}

export function ensureBuiltInChainsLoaded(): Promise<void> {
  builtInChainsLoad ??= importFullViemChains().then(
    module => {
      buildRegistryFrom(Object.values(module));
      builtInChainsVersion += 1;
      for (const listener of [...builtInChainsListeners]) {
        listener();
      }
    },
    error => {
      console.warn(
        'Failed to load the full viem chain registry; the curated subset keeps serving.',
        error,
      );
    },
  );
  return builtInChainsLoad;
}

function replaceInPlace<T>(target: T[], source: readonly T[]): void {
  target.length = 0;
  target.push(...source);
}

function buildRegistryFrom(source: readonly Chain[]): void {
  replaceInPlace(SUPPORTED_CHAINS, source);

  chainsById.clear();
  for (const chain of SUPPORTED_CHAINS) {
    const group = chainsById.get(chain.id);
    if (group) {
      group.push(chain);
    } else {
      chainsById.set(chain.id, [chain]);
    }
  }

  chainIdToType.clear();
  for (const [chainId, candidates] of chainsById) {
    chainIdToType.set(chainId, classifyChainType(chainId, candidates));
  }

  replaceInPlace(
    CHAIN_INDEX,
    SUPPORTED_CHAINS.map(chain => ({
      chain,
      lowerName: chain.name.toLowerCase(),
      compactLowerName: chain.name.toLowerCase().replace(/\s+/g, ''),
    })),
  );

  replaceInPlace(
    SEARCH_ORDER,
    CHAIN_INDEX.slice().sort((a, b) => compareByPopularityThenTypeThenName(a.chain, b.chain)),
  );

  replaceInPlace(SORTED_CHAINS, computeSortedChains(CHAIN_INDEX));
}

buildRegistryFrom(STATIC_BUILT_IN_CHAINS);
