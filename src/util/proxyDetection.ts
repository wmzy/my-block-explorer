import { getAddress } from 'viem';

import type { Address, Hex, PublicClient } from 'viem';
import { isAddressShape } from './address';

export const EIP1967_IMPLEMENTATION_SLOT =
  '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';

export const EIP1967_BEACON_SLOT =
  '0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50';

export const EIP1822_PROXIABLE_SLOT =
  '0xc5f16f0fcc639fa48a6947836d9850f504798523bf8c9a3a87d5876cf622bcf7';

export const ZEPPELINOS_IMPLEMENTATION_SLOT =
  '0x7050c9e0f4ca769c69bd3a8ef740bc37934f8e2c036e5a723fd8ee048ed3f8c3';

export const SAFE_SINGLETON_SLOT: Hex = `0x${'0'.repeat(64)}`;

// keccak256("implementation()").slice(0, 4)
export const IMPLEMENTATION_SELECTOR = '0x5c60da1b';
// keccak256("masterCopy()").slice(0, 4)
export const MASTER_COPY_SELECTOR = '0xa619486e';
// keccak256("facetAddresses()").slice(0, 4)
export const FACET_ADDRESSES_SELECTOR = '0x52ef6b2c';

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

export const DIAMOND_FACET_ADDRESSES_ABI = [
  {
    inputs: [],
    name: 'facetAddresses',
    outputs: [{ internalType: 'address[]', name: '', type: 'address[]' }],
    stateMutability: 'view',
    type: 'function',
  },
] as const;

const MINIMAL_PROXY_PATTERN =
  /^0x363d3d373d3d3d363d73([0-9a-fA-F]{40})5af43d82803e903d91602b57fd5bf3$/i;

// OpenZeppelin 5.1+ cloneWithImmutableArgs: EIP-1167 runtime + trailing args.
const OZ_CLONE_WITH_ARGS_PATTERN =
  /^0x363d3d373d3d3d363d73([0-9a-fA-F]{40})5af43d82803e903d91602b57fd5bf3[0-9a-fA-F]{2,}$/i;

// Solady LibClone cloneWithImmutableArgs.
const SOLADY_CLONE_WITH_ARGS_PATTERN =
  /^0x363d3d373d3d3d363d73([0-9a-fA-F]{40})5af43d3d93803e602a57fd5bf3([0-9a-fA-F]{2,})?$/i;

// wighawag clones-with-immutable-args runtime.
const WIGHAWAG_CLONE_WITH_ARGS_PATTERN =
  /^0x3d3d3d3d363d3d3761[0-9a-fA-F]{4}603736393661[0-9a-fA-F]{4}013d73([0-9a-fA-F]{40})[0-9a-fA-F]*$/i;

const SAFE_PROXY_PREFIX = '0x608060405273ffffffffffffffffffffffffffffffffffffffff60005416';

const RAW_HEX_PATTERN = /^0x[0-9a-fA-F]*$/;

export const decodeMinimalProxy = (code: Hex): Address | null => {
  const match = MINIMAL_PROXY_PATTERN.exec(code);
  if (!match) {
    return null;
  }
  return getAddress(`0x${match[1].toLowerCase()}`);
};

export type CloneWithArgsVariant = 'openzeppelin' | 'solady' | 'wighawag';

export type DecodedCloneWithArgs = {
  implementation: Address;
  variant: CloneWithArgsVariant;
};

export function decodeCloneWithArgs(code: Hex): DecodedCloneWithArgs | null {
  if (code.length % 2 !== 0 || !RAW_HEX_PATTERN.test(code)) {
    return null;
  }
  const openzeppelin = OZ_CLONE_WITH_ARGS_PATTERN.exec(code);
  if (openzeppelin) {
    return {
      implementation: getAddress(`0x${openzeppelin[1].toLowerCase()}`),
      variant: 'openzeppelin',
    };
  }
  const solady = SOLADY_CLONE_WITH_ARGS_PATTERN.exec(code);
  if (solady) {
    return { implementation: getAddress(`0x${solady[1].toLowerCase()}`), variant: 'solady' };
  }
  const wighawag = WIGHAWAG_CLONE_WITH_ARGS_PATTERN.exec(code);
  if (wighawag) {
    return { implementation: getAddress(`0x${wighawag[1].toLowerCase()}`), variant: 'wighawag' };
  }
  return null;
}

export function decodeEip7702Delegate(code: Hex): Address | null {
  if (code.length !== '0xef0100'.length + 40) {
    return null;
  }
  const normalized = code.toLowerCase();
  if (!normalized.startsWith('0xef0100')) {
    return null;
  }
  const body = normalized.slice('0xef0100'.length);
  if (!/^[0-9a-f]{40}$/.test(body)) {
    return null;
  }
  return getAddress(`0x${body}`);
}

export function looksLikeSafeProxy(code: Hex | undefined): boolean {
  if (!code) return false;
  const lower = code.toLowerCase();
  return lower.startsWith(SAFE_PROXY_PREFIX) || lower.includes(MASTER_COPY_SELECTOR.slice(2));
}

export function bytecodeContainsSelector(code: Hex | undefined, selector: Hex): boolean {
  if (!code || code === '0x') return false;
  return code.toLowerCase().includes(selector.slice(2).toLowerCase());
}

export const MAX_PROXY_FACETS = 100;

export function normalizeFacetAddresses(value: unknown): Address[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const out: Address[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== 'string' || !isAddressShape(item)) return null;
    if (/^0x0{40}$/i.test(item)) continue;
    const checksummed = getAddress(item);
    const key = checksummed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(checksummed);
    if (out.length >= MAX_PROXY_FACETS) break;
  }
  return out.length > 0 ? out : null;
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

export type DetectedProxyKind =
  | 'eip1967'
  | 'eip1822'
  | 'beacon'
  | 'eip1167'
  | 'diamond'
  | 'gnosis-safe'
  | 'zeppelinos'
  | 'eip7702'
  | 'implementation-getter';

export type DetectedProxyVia =
  'bytecode' | 'storage-slot' | 'beacon-slot' | 'getter' | 'loupe' | 'slot-zero';

export type DetectedProxySignal = {
  kind: DetectedProxyKind;
  via: DetectedProxyVia;
  implementation: Address;
  slot?: Hex;
  inferred?: boolean;
};

export type DetectedProxy = {
  kind: DetectedProxyKind;
  implementation: Address | null;
  via: DetectedProxyVia;
  slot?: Hex;
  inferred?: boolean;
  facets?: Address[];
  conflicts?: DetectedProxySignal[];
};

export type ProxySignalDraft = {
  kind: DetectedProxyKind;
  via: DetectedProxyVia;
  implementation: Address | null;
  slot?: Hex;
  inferred?: boolean;
  facets?: Address[];
};

const KIND_PRIORITY: Record<DetectedProxyKind, number> = {
  'eip1167': 0,
  'eip1967': 1,
  'eip1822': 2,
  'beacon': 3,
  'zeppelinos': 4,
  'eip7702': 5,
  'implementation-getter': 6,
  'gnosis-safe': 7,
  'diamond': 8,
};

function signalPriority(signal: ProxySignalDraft): number {
  const base = KIND_PRIORITY[signal.kind];
  if (signal.kind === 'beacon' && signal.via === 'bytecode') return base + 0.5;
  if (signal.kind === 'eip1167' && signal.inferred) return base + 0.1;
  return base;
}

function signalAddressSet(signal: ProxySignalDraft): Set<string> {
  const addresses =
    signal.facets && signal.facets.length > 0
      ? signal.facets
      : signal.implementation
        ? [signal.implementation]
        : [];
  return new Set(addresses.map(entry => entry.toLowerCase()));
}

function signalsDisagree(a: Set<string>, b: Set<string>): boolean {
  if (a.size === 0 || b.size === 0) return false;
  for (const entry of a) {
    if (b.has(entry)) return false;
  }
  return true;
}

/**
 * Decide the proxy detection result from every signal found on-chain.
 * Signals are ranked so the result is identical to the old first-hit order when
 * there is no conflict; disagreeing implementation addresses yield `conflicts`.
 */
export function resolveProxySignals(signals: readonly ProxySignalDraft[]): DetectedProxy | null {
  if (signals.length === 0) return null;
  const ranked = [...signals].sort((a, b) => signalPriority(a) - signalPriority(b));
  const resolved = ranked.filter(signal => signalAddressSet(signal).size > 0);

  let hasConflict = false;
  for (let i = 0; i < resolved.length && !hasConflict; i += 1) {
    const left = signalAddressSet(resolved[i]);
    for (let j = i + 1; j < resolved.length; j += 1) {
      if (signalsDisagree(left, signalAddressSet(resolved[j]))) {
        hasConflict = true;
        break;
      }
    }
  }

  let conflicts: DetectedProxySignal[] | undefined;
  if (hasConflict) {
    const seen = new Set<string>();
    conflicts = [];
    for (const signal of resolved) {
      const implementation = signal.implementation ?? signal.facets?.[0];
      if (!implementation) continue;
      const key = `${signal.kind}|${signal.via}|${implementation.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      conflicts.push({
        kind: signal.kind,
        via: signal.via,
        implementation,
        ...(signal.slot !== undefined ? { slot: signal.slot } : {}),
        ...(signal.inferred ? { inferred: true } : {}),
      });
    }
  }

  const primary = resolved[0] ?? ranked[0];
  const implementation =
    primary.implementation ??
    (primary.facets && primary.facets.length > 0 ? primary.facets[0] : null);

  const result: DetectedProxy = {
    kind: primary.kind,
    implementation,
    via: primary.via,
  };
  if (primary.slot !== undefined) result.slot = primary.slot;
  if (primary.inferred) result.inferred = true;
  if (primary.facets && primary.facets.length > 0) result.facets = primary.facets;
  if (conflicts && conflicts.length > 0) result.conflicts = conflicts;
  return result;
}

/** Every implementation address a detection result attests (conflicts, facets, or the single one). */
export function detectedProxyImplementations(
  detected: DetectedProxy | null | undefined,
): Address[] {
  if (!detected) return [];
  const out: Address[] = [];
  const seen = new Set<string>();
  const push = (value: Address | null | undefined): void => {
    if (!value) return;
    const key = value.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(value);
  };
  if (detected.conflicts && detected.conflicts.length > 0) {
    for (const signal of detected.conflicts) push(signal.implementation);
    return out;
  }
  for (const facet of detected.facets ?? []) push(facet);
  push(detected.implementation);
  return out;
}

export function classifyProxyCode(code: Hex): { kind: 'eip1167' | 'beacon' } | null {
  if (decodeMinimalProxy(code) !== null) {
    return { kind: 'eip1167' };
  }
  if (decodeBeaconProxyPrefix(code)) {
    return { kind: 'beacon' };
  }
  return null;
}

type ProxyDetectionClient = Pick<PublicClient, 'getCode' | 'getStorageAt' | 'readContract'>;

export type ProxyDetectionOptions = {
  /** Bytecode already fetched by the caller; skips the extra getCode request. */
  code?: Hex;
  /** Validate every candidate implementation address (backend contract check). */
  isContract?: (address: Address) => Promise<boolean>;
  /** Report the beacon contract itself as the implementation when beacon.implementation() fails. */
  beaconFallbackToBeaconAddress?: boolean;
};

const ZERO_ADDRESS_PATTERN = /^0x0{40}$/i;

const isNonZeroAddress = (value: unknown): value is Address =>
  typeof value === 'string' && isAddressShape(value) && !ZERO_ADDRESS_PATTERN.test(value);

const ZERO_SLOT_VALUE: Hex = `0x${'0'.repeat(64)}`;

/**
 * Collect every proxy signal the RPC can answer and decide the result once.
 * Never throws: a failing probe is simply no signal.
 */
export async function detectProxyOnChain(
  client: ProxyDetectionClient,
  address: Address,
  options: ProxyDetectionOptions = {},
): Promise<DetectedProxy | null> {
  let code: Hex | undefined = options.code;
  if (code === undefined) {
    try {
      code = (await client.getCode({ address })) ?? '0x';
    } catch {
      code = undefined;
    }
  }
  if (code === '0x') return null;

  const validImplementation = async (candidate: Address | null): Promise<Address | null> => {
    if (!candidate) return null;
    if (!options.isContract) return candidate;
    try {
      return (await options.isContract(candidate)) ? candidate : null;
    } catch {
      return null;
    }
  };

  const readSlotAddress = async (slot: Hex): Promise<Address | null> => {
    try {
      const value = (await client.getStorageAt({ address, slot })) ?? ZERO_SLOT_VALUE;
      return slotValueToAddress(value);
    } catch {
      return null;
    }
  };

  const readAddressGetter = async (
    target: Address,
    getter: 'implementation' | 'masterCopy',
  ): Promise<Address | null> => {
    try {
      const result = await client.readContract({
        address: target,
        abi: getter === 'implementation' ? IMPLEMENTATION_ABI : MASTER_COPY_ABI,
        functionName: getter,
      });
      return isNonZeroAddress(result) ? getAddress(result) : null;
    } catch {
      return null;
    }
  };

  const readFacetAddresses = async (): Promise<Address[] | null> => {
    try {
      const result = await client.readContract({
        address,
        abi: DIAMOND_FACET_ADDRESSES_ABI,
        functionName: 'facetAddresses',
      });
      return normalizeFacetAddresses(result);
    } catch {
      return null;
    }
  };

  const [impl1967Raw, beaconSlotAddress, zeppelinRaw, impl1822Raw] = await Promise.all([
    readSlotAddress(EIP1967_IMPLEMENTATION_SLOT),
    readSlotAddress(EIP1967_BEACON_SLOT),
    readSlotAddress(ZEPPELINOS_IMPLEMENTATION_SLOT),
    readSlotAddress(EIP1822_PROXIABLE_SLOT),
  ]);

  const [impl1967, zeppelin, impl1822] = await Promise.all([
    validImplementation(impl1967Raw),
    validImplementation(zeppelinRaw),
    validImplementation(impl1822Raw),
  ]);

  const hasImplementationSelector = bytecodeContainsSelector(code, IMPLEMENTATION_SELECTOR);
  const hasMasterCopySelector = bytecodeContainsSelector(code, MASTER_COPY_SELECTOR);
  const safeLike = looksLikeSafeProxy(code);

  const beaconImplPromise = beaconSlotAddress
    ? readAddressGetter(beaconSlotAddress, 'implementation')
    : Promise.resolve(null);
  const implementationGetterPromise = hasImplementationSelector
    ? readAddressGetter(address, 'implementation')
    : Promise.resolve(null);
  const masterCopyGetterPromise = hasMasterCopySelector
    ? readAddressGetter(address, 'masterCopy')
    : Promise.resolve(null);
  const facetsPromise = readFacetAddresses();

  const [beaconImpl, implementationGetterRaw, masterCopyGetterRaw, facets] = await Promise.all([
    beaconImplPromise,
    implementationGetterPromise,
    masterCopyGetterPromise,
    facetsPromise,
  ]);

  const implementationGetter = await validImplementation(implementationGetterRaw);
  const masterCopyGetter = await validImplementation(masterCopyGetterRaw);

  const getterFailed =
    (hasImplementationSelector && implementationGetter === null) ||
    (hasMasterCopySelector && masterCopyGetter === null);
  const shouldReadSingletonSlot = getterFailed || (safeLike && masterCopyGetter === null);
  let slotSingleton: Address | null = null;
  if (shouldReadSingletonSlot) {
    slotSingleton = await validImplementation(await readSlotAddress(SAFE_SINGLETON_SLOT));
  }

  const signals: ProxySignalDraft[] = [];

  if (code) {
    const minimal = decodeMinimalProxy(code);
    if (minimal !== null) {
      signals.push({ kind: 'eip1167', via: 'bytecode', implementation: minimal });
    } else {
      const cloneWithArgs = decodeCloneWithArgs(code);
      if (cloneWithArgs !== null) {
        signals.push({
          kind: 'eip1167',
          via: 'bytecode',
          implementation: cloneWithArgs.implementation,
          inferred: true,
        });
      }
    }
    const delegate = decodeEip7702Delegate(code);
    if (delegate !== null) {
      signals.push({ kind: 'eip7702', via: 'bytecode', implementation: delegate });
    }
    if (classifyProxyCode(code)?.kind === 'beacon') {
      signals.push({ kind: 'beacon', via: 'bytecode', implementation: null });
    }
  }

  if (impl1967) {
    signals.push({
      kind: 'eip1967',
      via: 'storage-slot',
      implementation: impl1967,
      slot: EIP1967_IMPLEMENTATION_SLOT,
    });
  }
  if (impl1822) {
    signals.push({
      kind: 'eip1822',
      via: 'storage-slot',
      implementation: impl1822,
      slot: EIP1822_PROXIABLE_SLOT,
    });
  }
  if (beaconSlotAddress) {
    const implementation =
      beaconImpl ?? (options.beaconFallbackToBeaconAddress ? beaconSlotAddress : null);
    signals.push({
      kind: 'beacon',
      via: 'beacon-slot',
      implementation,
      slot: EIP1967_BEACON_SLOT,
    });
  }
  if (zeppelin) {
    signals.push({
      kind: 'zeppelinos',
      via: 'storage-slot',
      implementation: zeppelin,
      slot: ZEPPELINOS_IMPLEMENTATION_SLOT,
    });
  }
  if (implementationGetter) {
    signals.push({
      kind: 'implementation-getter',
      via: 'getter',
      implementation: implementationGetter,
    });
  }
  if (masterCopyGetter) {
    signals.push({ kind: 'gnosis-safe', via: 'getter', implementation: masterCopyGetter });
  }
  if (slotSingleton) {
    signals.push({
      kind: safeLike ? 'gnosis-safe' : 'implementation-getter',
      via: 'slot-zero',
      implementation: slotSingleton,
      slot: SAFE_SINGLETON_SLOT,
    });
  }
  if (facets && facets.length > 0) {
    signals.push({ kind: 'diamond', via: 'loupe', implementation: facets[0], facets });
  }

  return resolveProxySignals(signals);
}
