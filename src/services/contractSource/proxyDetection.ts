import type { Address } from 'viem';
import type { DetectedProxyKind, DetectedProxySignal } from '@/util/proxyDetection';
import type { ProxyType } from '@/types/contractSource';

export const MAX_PROXY_RESOLUTION_DEPTH = 5;

export type ProxyInfoExtras = {
  implementationAddresses?: Address[];
  conflictingImplementations?: DetectedProxySignal[];
};

export type ProxyInfo = {
  isProxy: boolean;
  proxyType?: ProxyType;
  implementationAddress?: Address;
} & ProxyInfoExtras;

const PROXY_TYPE_BY_KIND: Record<DetectedProxyKind, ProxyType> = {
  'eip1967': 'transparent',
  'eip1822': 'uups',
  'beacon': 'beacon',
  'eip1167': 'eip1167',
  'diamond': 'diamond',
  'gnosis-safe': 'gnosis-safe',
  'zeppelinos': 'zeppelinos',
  'eip7702': 'eip7702',
  'implementation-getter': 'unknown',
};

export const proxyTypeForKind = (kind: DetectedProxyKind): ProxyType => PROXY_TYPE_BY_KIND[kind];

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
