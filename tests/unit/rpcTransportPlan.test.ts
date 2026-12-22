import { describe, it, expect } from 'vitest';
import { planRpcTransport } from '@/config/rpcTransport';
import { getDefaultRpcUrl } from '@/config/chains';

describe('planRpcTransport', () => {
  it('lets a user RPC config win over a custom-chain registration', () => {
    const plan = planRpcTransport({
      chainId: 31337,
      userConfiguredUrl: 'http://user-node:8546',
      customChainRpcUrl: 'http://anvil:8545',
    });
    expect(plan).toEqual({
      primaryUrl: 'http://user-node:8546',
      fallbackUrls: [],
      source: 'user-config',
    });
  });

  it('honors a custom-chain registration verbatim, without failovers', () => {
    const plan = planRpcTransport({
      chainId: 31337,
      customChainRpcUrl: 'http://anvil:8545',
    });
    expect(plan.primaryUrl).toBe('http://anvil:8545');
    expect(plan.fallbackUrls).toEqual([]);
    expect(plan.source).toBe('custom-chain');
  });

  it('defaults to the chain endpoint plus its keyless fallbacks', () => {
    const plan = planRpcTransport({ chainId: 1 });
    expect(plan.primaryUrl).toBe(getDefaultRpcUrl(1));
    expect(plan.fallbackUrls.length).toBeGreaterThan(0);
    expect(plan.source).toBe('default');
  });

  it('gives a non-popular default chain no failovers (none are curated)', () => {
    const plan = planRpcTransport({ chainId: 999_999 });
    expect(plan.source).toBe('default');
    expect(plan.fallbackUrls).toEqual([]);
  });
});
