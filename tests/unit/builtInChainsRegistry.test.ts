import { describe, it, expect, vi } from 'vitest';
import {
  SUPPORTED_CHAINS,
  getBuiltInChainInfo,
  getBuiltInChainsVersion,
  getChainInfo,
  getChainSymbol,
  getChainType,
  getSortedChains,
  isBuiltInChainProtected,
  subscribeBuiltInChains,
  ensureBuiltInChainsLoaded,
} from '@/config/chains';

const barrel = vi.hoisted(() => ({ instantiations: 0 }));
vi.mock('viem/chains', async importOriginal => {
  barrel.instantiations += 1;
  return importOriginal<typeof import('viem/chains')>();
});

const ZORA_ID = 7777777;

describe('lazy built-in chains registry', () => {
  it('serves the curated subset with NO registry load', () => {
    expect(barrel.instantiations).toBe(1);
    expect(getBuiltInChainsVersion()).toBe(0);

    expect(getChainInfo(1)?.name).toBe('Ethereum');
    expect(getChainInfo(137)?.nativeCurrency.symbol).toBe('POL');
    expect(getChainInfo(31337)?.name).toBe('Anvil');
    expect(getChainType(11155420)).toBe('testnet');
    expect(getChainSymbol(5000)).toBe('MNT');

    expect(isBuiltInChainProtected(1)).toBe(true);
    expect(isBuiltInChainProtected(31337)).toBe(false);

    expect(getBuiltInChainInfo(ZORA_ID)).toBeNull();
    expect(getChainType(ZORA_ID)).toBe('unknown');

    expect(new Set(SUPPORTED_CHAINS.map(chain => chain.id)).size).toBe(SUPPORTED_CHAINS.length);
  });

  it('loads the barrel once, rebuilds, and notifies listeners', async () => {
    const notified: number[] = [];
    const unsubscribe = subscribeBuiltInChains(() =>
      notified.push(getBuiltInChainsVersion()),
    );
    const versionBefore = getBuiltInChainsVersion();

    const first = ensureBuiltInChainsLoaded();
    expect(ensureBuiltInChainsLoaded()).toBe(first);
    await first;
    expect(ensureBuiltInChainsLoaded()).toBe(first);

    expect(getBuiltInChainsVersion()).toBe(versionBefore + 1);
    expect(notified).toEqual([versionBefore + 1]);
    expect(barrel.instantiations).toBe(1);
    unsubscribe();
  });

  it('serves the full viem registry after the load', () => {
    expect(SUPPORTED_CHAINS.length).toBeGreaterThan(500);
    expect(getBuiltInChainInfo(ZORA_ID)?.id).toBe(ZORA_ID);
    expect(getChainInfo(ZORA_ID)?.name).toMatch(/Zora/);
    expect(getChainType(ZORA_ID)).toBe('mainnet');

    const sorted = getSortedChains();
    const ids = sorted.map(chain => chain.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBe(new Set(SUPPORTED_CHAINS.map(chain => chain.id)).size);

    expect(isBuiltInChainProtected(ZORA_ID)).toBe(true);

    expect(getBuiltInChainInfo(31337)?.name).toBe('Anvil');
  });
});
