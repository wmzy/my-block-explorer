import { getAddress } from 'viem';

import type { Address, Hex } from 'viem';

export const EIP1967_IMPLEMENTATION_SLOT =
  '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';

export const EIP1967_BEACON_SLOT =
  '0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50';

export const EIP1822_PROXIABLE_SLOT =
  '0xc5f16f0fcc639fa48a6947836d9850f504798523bf8c9a3a87d5876cf622bcf7';

const MINIMAL_PROXY_PATTERN =
  /^0x363d3d373d3d3d363d73([0-9a-fA-F]{40})5af43d82803e903d91602b57fd5bf3$/i;

const RAW_HEX_PATTERN = /^0x[0-9a-fA-F]*$/;

export function decodeMinimalProxy(code: Hex): Address | null {
  const match = MINIMAL_PROXY_PATTERN.exec(code);
  if (!match) {
    return null;
  }
  return getAddress(`0x${match[1].toLowerCase()}`);
}

const BEACON_PROXY_BYTECODE_PREFIX = '0x60806040526040523615600b5760e01c8063';

function decodeBeaconProxyPrefix(code: Hex): boolean {
  return code.toLowerCase().startsWith(BEACON_PROXY_BYTECODE_PREFIX);
}

export function slotValueToAddress(value: Hex): Address | null {
  if (!RAW_HEX_PATTERN.test(value) || value.length < 42 || (value.length - 2) % 2 !== 0) {
    return null;
  }
  const addressPart = value.slice(-40);
  if (/^0+$/.test(addressPart)) {
    return null;
  }
  return getAddress(`0x${addressPart.toLowerCase()}`);
}

export type DetectedProxy = {
  kind: 'eip1967' | 'eip1822' | 'beacon' | 'eip1167';
  implementation: Address | null;
  via: 'bytecode' | 'storage-slot' | 'beacon-slot';
  slot?: Hex;
};

export function classifyProxyCode(code: Hex): { kind: 'eip1167' | 'beacon' } | null {
  if (decodeMinimalProxy(code) !== null) {
    return { kind: 'eip1167' };
  }
  if (decodeBeaconProxyPrefix(code)) {
    return { kind: 'beacon' };
  }
  return null;
}
