import type { Address } from 'viem';
import { HEX_ADDRESS_RE } from '../../util/address';
import type { ProxyType } from './types';

// ABI for the implementation() view function exposed by beacon contracts
export const IMPLEMENTATION_ABI = [
  {
    inputs: [],
    name: 'implementation',
    outputs: [{ internalType: 'address', name: '', type: 'address' }],
    stateMutability: 'view',
    type: 'function',
  },
] as const;

// ABI for the masterCopy() view function exposed by Gnosis Safe proxies
export const MASTER_COPY_ABI = [
  {
    inputs: [],
    name: 'masterCopy',
    outputs: [{ internalType: 'address', name: '', type: 'address' }],
    stateMutability: 'view',
    type: 'function',
  },
] as const;

// Guard for readContract() results: must be a non-zero 0x-prefixed 20-byte address
export const isValidResultAddress = (value: unknown): value is `0x${string}` =>
  typeof value === 'string' && HEX_ADDRESS_RE.test(value) && !/^0x0{40}$/i.test(value);

// Proxy-resolution recursion guard. A cyclic implementation() pointer — a
// proxy whose slot points back at itself or at an earlier link in the
// resolution chain — is fully constructible on-chain (it is just a storage
// slot), and without a guard getContractSource recursed into itself
// forever, one Sourcify/Blockscan round trip per hop, until the stack
// overflowed. Resolution stops past this many proxy hops.
export const MAX_PROXY_RESOLUTION_DEPTH = 5;

// Internal per-request state threaded through the recursive implementation
// lookups. `visited` is branch-local: each recursion hop copies the parent
// set (childResolutionState), so a sibling lookup — e.g. the post-fetch
// enhance pass re-entering a just-resolved implementation through the DB
// cache — is never mistaken for a cycle.
export type ProxyResolutionState = {
  visited: Set<string>;
  depth: number;
};

export const freshResolutionState = (): ProxyResolutionState => ({
  visited: new Set<string>(),
  depth: 0,
});

export const resolutionKey = (chainId: number, address: Address): string =>
  `${chainId}:${address.toLowerCase()}`;

// State for one more hop down the proxy chain: copy the ancestor path so a
// child frame's bookkeeping never leaks back into its parent.
export const childResolutionState = (state: ProxyResolutionState): ProxyResolutionState => ({
  visited: new Set(state.visited),
  depth: state.depth + 1,
});

export function mapSourcifyProxyType(sourcifyType: string): ProxyType {
  const mapping: Record<string, ProxyType> = {
    EIP1967Proxy: 'transparent',
    ZeppelinOSProxy: 'zeppelinos',
    EIP1167Proxy: 'eip1167',
    GnosisSafeProxy: 'gnosis-safe',
    DiamondProxy: 'diamond',
    PROXIABLEProxy: 'uups',
    FixedProxy: 'minimal',
    SequenceWalletProxy: 'minimal',
  };
  return mapping[sourcifyType] || 'unknown';
}
