import { getAddress, keccak256, toBytes, toFunctionSelector, toHex } from 'viem';
import { describe, expect, it } from 'vitest';

import {
  EIP1822_PROXIABLE_SLOT,
  EIP1967_BEACON_SLOT,
  EIP1967_IMPLEMENTATION_SLOT,
  FACET_ADDRESSES_SELECTOR,
  IMPLEMENTATION_SELECTOR,
  MASTER_COPY_SELECTOR,
  SAFE_SINGLETON_SLOT,
  ZEPPELINOS_IMPLEMENTATION_SLOT,
  bytecodeContainsSelector,
  classifyProxyCode,
  decodeCloneWithArgs,
  decodeEip7702Delegate,
  decodeMinimalProxy,
  detectedProxyImplementations,
  looksLikeSafeProxy,
  normalizeFacetAddresses,
  resolveProxySignals,
  slotValueToAddress,
} from '@/util/proxyDetection';

const asHex = (payload: string): `0x${string}` => `0x${payload}`;

const IMPL_ADDRESS = '0x1234567890abcdef1234567890abcdef123456cd';
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const MINIMAL_PROXY_PREFIX = '363d3d373d3d3d363d73';
const MINIMAL_PROXY_SUFFIX = '5af43d82803e903d91602b57fd5bf3';
const BEACON_PROXY_PREFIX = '0x60806040526040523615600b5760e01c8063';

const buildMinimalProxyRuntime = (impl: string) =>
  asHex(`${MINIMAL_PROXY_PREFIX}${impl.slice(2).toLowerCase()}${MINIMAL_PROXY_SUFFIX}`);

const deriveEip1967Slot = (label: string) =>
  toHex(BigInt(keccak256(toBytes(label))) - 1n, { size: 32 });

describe('proxyDetection', () => {
  describe('storage slot constants', () => {
    it('pins EIP-1967 implementation slot to keccak256(label) - 1', () => {
      expect(EIP1967_IMPLEMENTATION_SLOT).toBe(deriveEip1967Slot('eip1967.proxy.implementation'));
    });

    it('pins EIP-1967 beacon slot to keccak256(label) - 1', () => {
      expect(EIP1967_BEACON_SLOT).toBe(deriveEip1967Slot('eip1967.proxy.beacon'));
    });

    it('pins EIP-1822 proxiable slot to keccak256 of the uppercase label without decrement', () => {
      expect(EIP1822_PROXIABLE_SLOT).toBe(keccak256(toBytes('PROXIABLE')));
    });
  });

  describe('decodeMinimalProxy', () => {
    it('decodes canonical EIP-1167 runtime bytecode to the checksummed implementation', () => {
      const runtime = buildMinimalProxyRuntime(IMPL_ADDRESS);
      expect(decodeMinimalProxy(runtime)).toBe(getAddress(IMPL_ADDRESS));
    });

    it('decodes uppercased runtime bytecode identically', () => {
      const runtime = asHex(
        `${MINIMAL_PROXY_PREFIX}${IMPL_ADDRESS.slice(2)}${MINIMAL_PROXY_SUFFIX}`.toUpperCase(),
      );
      expect(decodeMinimalProxy(runtime)).toBe(getAddress(IMPL_ADDRESS));
    });

    it('decodes a zero embedded address to the zero address, not null', () => {
      const runtime = buildMinimalProxyRuntime(ZERO_ADDRESS);
      expect(decodeMinimalProxy(runtime)).toBe(ZERO_ADDRESS);
    });

    it('returns null when one suffix nibble is corrupted', () => {
      const runtime = buildMinimalProxyRuntime(IMPL_ADDRESS);
      expect(decodeMinimalProxy(asHex(`${runtime.slice(2, -1)}2`))).toBeNull();
    });

    it('returns null for the clone-with-args shape (one extra byte appended)', () => {
      const runtime = buildMinimalProxyRuntime(IMPL_ADDRESS);
      expect(decodeMinimalProxy(asHex(`${runtime.slice(2)}ff`))).toBeNull();
    });

    it('returns null when garbage precedes the pattern', () => {
      const runtime = buildMinimalProxyRuntime(IMPL_ADDRESS);
      expect(decodeMinimalProxy(asHex(`1234${runtime.slice(2)}`))).toBeNull();
    });

    it('returns null for empty bytecode', () => {
      expect(decodeMinimalProxy('0x')).toBeNull();
    });
  });

  describe('slotValueToAddress', () => {
    it('decodes a left-padded 32-byte slot to the checksummed address', () => {
      const slotValue = asHex('00'.repeat(12) + IMPL_ADDRESS.slice(2));
      expect(slotValueToAddress(slotValue)).toBe(getAddress(IMPL_ADDRESS));
    });

    it('ignores dirty nonzero high bytes and still returns the last 20 bytes', () => {
      const slotValue = asHex('ff'.repeat(12) + IMPL_ADDRESS.slice(2));
      expect(slotValueToAddress(slotValue)).toBe(getAddress(IMPL_ADDRESS));
    });

    it('decodes an exact 20-byte value to the checksummed address', () => {
      expect(slotValueToAddress(asHex(IMPL_ADDRESS.slice(2)))).toBe(getAddress(IMPL_ADDRESS));
    });

    it('returns null for an all-zero 32-byte slot', () => {
      expect(slotValueToAddress(asHex('00'.repeat(32)))).toBeNull();
    });

    it('returns null for odd-length hex', () => {
      expect(slotValueToAddress('0x123')).toBeNull();
    });

    it('returns null for the empty value', () => {
      expect(slotValueToAddress('0x')).toBeNull();
    });
  });

  describe('beacon prefix (via classifyProxyCode)', () => {
    it('matches the fully uppercased prefix form', () => {
      const code = asHex(`${BEACON_PROXY_PREFIX.slice(2).toUpperCase()}515afa`);
      expect(classifyProxyCode(code)).toEqual({ kind: 'beacon' });
    });

    it('does not match when one early nibble differs', () => {
      const code = asHex('70806040526040523615600b5760e01c8063515afa');
      expect(classifyProxyCode(code)).toBeNull();
    });
  });

  describe('classifyProxyCode', () => {
    it('classifies an EIP-1167 runtime as eip1167', () => {
      expect(classifyProxyCode(buildMinimalProxyRuntime(IMPL_ADDRESS))).toEqual({
        kind: 'eip1167',
      });
    });

    it('classifies beacon-prefixed bytecode as beacon', () => {
      const code = asHex(`${BEACON_PROXY_PREFIX.slice(2)}515afa`);
      expect(classifyProxyCode(code)).toEqual({ kind: 'beacon' });
    });

    it('returns null for a plain (non-proxy) contract bytecode', () => {
      expect(classifyProxyCode('0x608060405234801561001157600080fd5b50')).toBeNull();
    });

    it('returns null for empty bytecode', () => {
      expect(classifyProxyCode('0x')).toBeNull();
    });
  });

  describe('new slot and selector constants', () => {
    it('pins the ZeppelinOS implementation slot to keccak256(label)', () => {
      expect(ZEPPELINOS_IMPLEMENTATION_SLOT).toBe(
        keccak256(toBytes('org.zeppelinos.proxy.implementation')),
      );
    });

    it('pins the Safe singleton slot to zero', () => {
      expect(SAFE_SINGLETON_SLOT).toBe(asHex('00'.repeat(32)));
    });

    it('pins the getter/loupe selectors to their keccak preimages', () => {
      expect(IMPLEMENTATION_SELECTOR).toBe(toFunctionSelector('implementation()'));
      expect(MASTER_COPY_SELECTOR).toBe(toFunctionSelector('masterCopy()'));
      expect(FACET_ADDRESSES_SELECTOR).toBe(toFunctionSelector('facetAddresses()'));
    });
  });

  describe('decodeCloneWithArgs', () => {
    const solady = (impl: string, args = '') =>
      asHex(
        `${MINIMAL_PROXY_PREFIX}${impl.slice(2).toLowerCase()}5af43d3d93803e602a57fd5bf3${args}`,
      );
    const wighawag = (impl: string, tail = '') =>
      asHex(`3d3d3d3d363d3d3761aabb603736393661ccdd013d73${impl.slice(2).toLowerCase()}${tail}`);

    it('decodes an OpenZeppelin clone with immutable args (EIP-1167 stub + trailing bytes)', () => {
      const code = asHex(`${buildMinimalProxyRuntime(IMPL_ADDRESS).slice(2)}ff`);
      expect(decodeCloneWithArgs(code)).toEqual({
        implementation: getAddress(IMPL_ADDRESS),
        variant: 'openzeppelin',
      });
    });

    it('decodes a Solady LibClone CWIA runtime', () => {
      expect(decodeCloneWithArgs(solady(IMPL_ADDRESS, 'deadbeef'))).toEqual({
        implementation: getAddress(IMPL_ADDRESS),
        variant: 'solady',
      });
      expect(decodeCloneWithArgs(solady(IMPL_ADDRESS))).toEqual({
        implementation: getAddress(IMPL_ADDRESS),
        variant: 'solady',
      });
    });

    it('decodes a wighawag CWIA runtime', () => {
      expect(decodeCloneWithArgs(wighawag(IMPL_ADDRESS, '5af43d3d93803e6057fd5bf3'))).toEqual({
        implementation: getAddress(IMPL_ADDRESS),
        variant: 'wighawag',
      });
    });

    it('does not claim a plain EIP-1167 clone with no trailing args', () => {
      expect(decodeCloneWithArgs(buildMinimalProxyRuntime(IMPL_ADDRESS))).toBeNull();
    });

    it('rejects malformed bytecode (garbage, odd length, empty)', () => {
      expect(decodeCloneWithArgs(asHex(`1234${solady(IMPL_ADDRESS).slice(2)}`))).toBeNull();
      expect(decodeCloneWithArgs(asHex(`${solady(IMPL_ADDRESS).slice(2)}f`))).toBeNull();
      expect(decodeCloneWithArgs('0x')).toBeNull();
      expect(decodeCloneWithArgs('0x60806040526040523615600b5760e01c8063')).toBeNull();
    });
  });

  describe('decodeEip7702Delegate', () => {
    it('extracts the checksummed delegate from a 0xef0100 designator', () => {
      expect(decodeEip7702Delegate(asHex(`ef0100${IMPL_ADDRESS.slice(2).toLowerCase()}`))).toBe(
        getAddress(IMPL_ADDRESS),
      );
    });

    it('accepts uppercased designators', () => {
      expect(decodeEip7702Delegate(asHex(`EF0100${IMPL_ADDRESS.slice(2)}`))).toBe(
        getAddress(IMPL_ADDRESS),
      );
    });

    it('rejects wrong prefixes and lengths', () => {
      expect(decodeEip7702Delegate(asHex(`ef0101${IMPL_ADDRESS.slice(2)}`))).toBeNull();
      expect(decodeEip7702Delegate(asHex(`ef0100${IMPL_ADDRESS.slice(2)}ff`))).toBeNull();
      expect(decodeEip7702Delegate(asHex('ef0100'))).toBeNull();
      expect(decodeEip7702Delegate('0x')).toBeNull();
    });
  });

  describe('looksLikeSafeProxy', () => {
    it('matches the Safe v1.0.0 minimal-singleton prefix', () => {
      expect(
        looksLikeSafeProxy(asHex('608060405273ffffffffffffffffffffffffffffffffffffffff60005416ff')),
      ).toBe(true);
    });

    it('matches bytecode that carries the masterCopy() selector', () => {
      expect(looksLikeSafeProxy(asHex('608060405263a619486e60003514'))).toBe(true);
    });

    it('rejects plain runtime and missing code', () => {
      expect(looksLikeSafeProxy(asHex('608060405234801561001157600080fd5b50'))).toBe(false);
      expect(looksLikeSafeProxy(undefined)).toBe(false);
    });
  });

  describe('bytecodeContainsSelector', () => {
    it('finds a selector regardless of case', () => {
      expect(bytecodeContainsSelector(asHex('608060405263A619486E'), MASTER_COPY_SELECTOR)).toBe(
        true,
      );
      expect(bytecodeContainsSelector(asHex('6080604052'), MASTER_COPY_SELECTOR)).toBe(false);
      expect(bytecodeContainsSelector('0x', MASTER_COPY_SELECTOR)).toBe(false);
      expect(bytecodeContainsSelector(undefined, MASTER_COPY_SELECTOR)).toBe(false);
    });
  });

  describe('normalizeFacetAddresses', () => {
    const A = '0x00000000000000000000000000000000000000aa';
    const B = '0x00000000000000000000000000000000000000bb';

    it('checksums, de-duplicates, and drops zero addresses', () => {
      expect(normalizeFacetAddresses([A, ZERO_ADDRESS, A, B])).toEqual([
        getAddress(A),
        getAddress(B),
      ]);
    });

    it('returns null for non-arrays, malformed entries, and all-zero input', () => {
      expect(normalizeFacetAddresses('0xdeadbeef')).toBeNull();
      expect(normalizeFacetAddresses([])).toBeNull();
      expect(normalizeFacetAddresses([ZERO_ADDRESS])).toBeNull();
      expect(normalizeFacetAddresses([A, 'not-an-address'])).toBeNull();
    });

    it('caps the facet list at 100 entries', () => {
      const many = Array.from(
        { length: 120 },
        (_, index) => `0x${(index + 1).toString(16).padStart(40, '0')}`,
      );
      expect(normalizeFacetAddresses(many)).toHaveLength(100);
    });
  });

  describe('resolveProxySignals', () => {
    const A = getAddress(IMPL_ADDRESS);
    const B = getAddress('0x9999999999999999999999999999999999999999');

    it('returns null for no signals', () => {
      expect(resolveProxySignals([])).toBeNull();
    });

    it('returns the single EIP-1967 signal unchanged (no conflicts/inferred keys)', () => {
      expect(
        resolveProxySignals([
          {
            kind: 'eip1967',
            via: 'storage-slot',
            implementation: A,
            slot: EIP1967_IMPLEMENTATION_SLOT,
          },
        ]),
      ).toEqual({
        kind: 'eip1967',
        implementation: A,
        via: 'storage-slot',
        slot: EIP1967_IMPLEMENTATION_SLOT,
      });
    });

    it('keeps the existing priority order when signals agree (eip1167 before eip1967)', () => {
      const result = resolveProxySignals([
        { kind: 'eip1967', via: 'storage-slot', implementation: A },
        { kind: 'eip1167', via: 'bytecode', implementation: A },
      ]);
      expect(result).toEqual({ kind: 'eip1167', implementation: A, via: 'bytecode' });
    });

    it('marks disagreeing implementation addresses as conflicts, primary first', () => {
      const result = resolveProxySignals([
        { kind: 'eip1822', via: 'storage-slot', implementation: B },
        { kind: 'eip1967', via: 'storage-slot', implementation: A },
      ]);
      expect(result?.kind).toBe('eip1967');
      expect(result?.implementation).toBe(A);
      expect(result?.conflicts).toEqual([
        { kind: 'eip1967', via: 'storage-slot', implementation: A },
        { kind: 'eip1822', via: 'storage-slot', implementation: B },
      ]);
    });

    it('treats an EIP-1167 bytecode signal clashing with a slot as a conflict', () => {
      const result = resolveProxySignals([
        { kind: 'eip1967', via: 'storage-slot', implementation: B },
        { kind: 'eip1167', via: 'bytecode', implementation: A },
      ]);
      expect(result?.kind).toBe('eip1167');
      expect(result?.conflicts).toHaveLength(2);
    });

    it('propagates inferred for clone-with-immutable-args bytecode', () => {
      expect(
        resolveProxySignals([
          { kind: 'eip1167', via: 'bytecode', implementation: A, inferred: true },
        ]),
      ).toEqual({ kind: 'eip1167', implementation: A, via: 'bytecode', inferred: true });
    });

    it('exposes diamond facets without reporting a conflict', () => {
      const result = resolveProxySignals([
        { kind: 'diamond', via: 'loupe', implementation: A, facets: [A, B] },
      ]);
      expect(result).toEqual({
        kind: 'diamond',
        implementation: A,
        via: 'loupe',
        facets: [A, B],
      });
    });

    it('does not conflict when another signal overlaps the diamond facets', () => {
      const result = resolveProxySignals([
        { kind: 'diamond', via: 'loupe', implementation: A, facets: [A, B] },
        { kind: 'eip1967', via: 'storage-slot', implementation: A },
      ]);
      expect(result?.conflicts).toBeUndefined();
    });

    it('reports a conflict when another signal points outside the facets', () => {
      const C = getAddress('0x7777777777777777777777777777777777777777');
      const result = resolveProxySignals([
        { kind: 'diamond', via: 'loupe', implementation: A, facets: [A, B] },
        { kind: 'eip1967', via: 'storage-slot', implementation: C },
      ]);
      expect(result?.conflicts).toHaveLength(2);
    });

    it('keeps a beacon bytecode signal with no implementation as the fallback primary', () => {
      expect(
        resolveProxySignals([{ kind: 'beacon', via: 'bytecode', implementation: null }]),
      ).toEqual({ kind: 'beacon', implementation: null, via: 'bytecode' });
    });

    it('prefers a resolved signal over the unresolved beacon bytecode marker', () => {
      const result = resolveProxySignals([
        { kind: 'beacon', via: 'bytecode', implementation: null },
        { kind: 'eip1967', via: 'storage-slot', implementation: A },
      ]);
      expect(result).toEqual({ kind: 'eip1967', implementation: A, via: 'storage-slot' });
    });

    it('orders beacon slot ahead of the beacon bytecode marker', () => {
      const result = resolveProxySignals([
        { kind: 'beacon', via: 'bytecode', implementation: null },
        { kind: 'beacon', via: 'beacon-slot', implementation: A, slot: EIP1967_BEACON_SLOT },
      ]);
      expect(result?.via).toBe('beacon-slot');
      expect(result?.implementation).toBe(A);
    });
  });

  describe('detectedProxyImplementations', () => {
    const A = getAddress(IMPL_ADDRESS);
    const B = getAddress('0x9999999999999999999999999999999999999999');

    it('returns the conflicts in order when signals disagree', () => {
      expect(
        detectedProxyImplementations({
          kind: 'eip1967',
          implementation: A,
          via: 'storage-slot',
          conflicts: [
            { kind: 'eip1967', via: 'storage-slot', implementation: A },
            { kind: 'eip1822', via: 'storage-slot', implementation: B },
          ],
        }),
      ).toEqual([A, B]);
    });

    it('returns facets then the primary implementation for diamonds (deduped)', () => {
      expect(
        detectedProxyImplementations({
          kind: 'diamond',
          implementation: A,
          via: 'loupe',
          facets: [A, B],
        }),
      ).toEqual([A, B]);
    });

    it('handles null and single-implementation detections', () => {
      expect(detectedProxyImplementations(null)).toEqual([]);
      expect(
        detectedProxyImplementations({ kind: 'eip1967', implementation: A, via: 'storage-slot' }),
      ).toEqual([A]);
    });
  });
});
