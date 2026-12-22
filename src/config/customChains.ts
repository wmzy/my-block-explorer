import type { Chain } from 'viem';

export type CustomChain = {
  chainId: number;
  name: string;
  symbol: string;
  decimals: number;
  rpcUrl: string;
};

const registry = new Map<number, CustomChain>();

export function registerCustomChain(chain: CustomChain): void {
  registry.set(chain.chainId, { ...chain });
}

export function removeCustomChain(chainId: number): boolean {
  return registry.delete(chainId);
}

export function getCustomChain(chainId: number): CustomChain | undefined {
  return registry.get(chainId);
}

export function listCustomChains(): CustomChain[] {
  return [...registry.values()].sort((a, b) => a.chainId - b.chainId);
}

export function listCustomChainIds(): number[] {
  return [...registry.keys()].sort((a, b) => a - b);
}

export function toViemChain(custom: CustomChain): Chain {
  return {
    id: custom.chainId,
    name: custom.name,
    nativeCurrency: {
      name: custom.name,
      symbol: custom.symbol,
      decimals: custom.decimals,
    },
    rpcUrls: {
      default: { http: [custom.rpcUrl] },
    },
  };
}

export function resetCustomChainsForTests(): void {
  registry.clear();
}
