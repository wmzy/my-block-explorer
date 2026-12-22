import { describe, expect, it } from 'vitest';
import * as viemChains from 'viem/chains';

import { POPULAR_CHAINS } from '@/config/chains';
import { VIEM_CHAIN_EXPORTS } from '@/util/viemChainExports';

describe('VIEM_CHAIN_EXPORTS', () => {
  it('maps exactly the POPULAR_CHAINS ids — no more, no less', () => {
    expect([...VIEM_CHAIN_EXPORTS.keys()].sort((a, b) => a - b)).toEqual(
      [...POPULAR_CHAINS.map(chain => chain.id)].sort((a, b) => a - b),
    );
  });

  it('maps every id to a real viem/chains export', () => {
    for (const name of VIEM_CHAIN_EXPORTS.values()) {
      expect(viemChains).toHaveProperty(name);
    }
  });
});
