import type { Address } from 'viem';
import { HEX_ADDRESS_RE } from '../../util/address';
import type { ProxyType } from '@/types/contractSource';

export const IMPLEMENTATION_ABI = [
  {
    inputs: [],
    name: 'implementation',
    outputs: [{ internalType: 'address', name: '', type: 'address' }],
    stateMutability: 'view',
    type: 'function',
  },
] as const;

export const MASTER_COPY_ABI = [
  {
    inputs: [],
    name: 'masterCopy',
    outputs: [{ internalType: 'address', name: '', type: 'address' }],
    stateMutability: 'view',
    type: 'function',
  },
] as const;

export const isValidResultAddress = (value: unknown): value is `0x${string}` =>
  typeof value === 'string' && HEX_ADDRESS_RE.test(value) && !/^0x0{40}$/i.test(value);

export const MAX_PROXY_RESOLUTION_DEPTH = 5;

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
