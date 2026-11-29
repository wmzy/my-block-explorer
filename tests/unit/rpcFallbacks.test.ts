import { describe, it, expect } from 'vitest';

import { POPULAR_CHAINS } from '@/config/chains';
import { RPC_FALLBACKS, rpcFailoverUrls, rpcFallbackUrls } from '@/config/rpcFallbacks';

describe('RPC fallback table', () => {
  it('only covers chains the UI actually pins as popular', () => {
    const popularIds = new Set(POPULAR_CHAINS.map(chain => chain.id));
    for (const chainId of Object.keys(RPC_FALLBACKS).map(Number)) {
      expect(popularIds.has(chainId)).toBe(true);
    }
  });

  it('ships keyless https endpoints only', () => {
    for (const urls of Object.values(RPC_FALLBACKS)) {
      expect(urls.length).toBeGreaterThan(0);
      for (const url of urls) {
        expect(url.startsWith('https://')).toBe(true);
        expect(url).not.toMatch(/YOUR_|API_KEY|APIKEY/i);
      }
    }
  });

  it('never lists the same endpoint twice for one chain', () => {
    for (const urls of Object.values(RPC_FALLBACKS)) {
      expect(new Set(urls).size).toBe(urls.length);
    }
  });

  it('disables failover for a chain with an explicit endpoint', () => {
    expect(rpcFallbackUrls(1).length).toBeGreaterThan(0);
    expect(rpcFailoverUrls(1, null)).toEqual(rpcFallbackUrls(1));
    expect(rpcFailoverUrls(1, 'https://my.example/rpc')).toEqual([]);
  });
});
