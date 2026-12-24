import { contractInfo } from 'evmole';
import { describe, expect, it, vi } from 'vitest';
import type { SignatureOutcome } from '@/services/signatures';
import {
  buildInferredAbi,
  type InferredFunction,
  inferAbiFromBytecode,
  parseCanonicalSignature,
  parseCanonicalTypes,
} from '@/util/inferredAbi';
import { MINI_STORE_RUNTIME } from './helpers/miniStoreFixture';

// The real WASM-backed evmole stays in place; individual tests override its return value.
vi.mock('evmole', async importOriginal => {
  const actual = await importOriginal<typeof import('evmole')>();
  return { contractInfo: vi.fn(actual.contractInfo) };
});

const fn = (
  selector: `0x${string}`,
  inputTypes: string[] = [],
  stateMutability: InferredFunction['stateMutability'] = 'view',
): InferredFunction => ({ selector, inputTypes, stateMutability });

const resolved = (...signatures: string[]): SignatureOutcome => ({
  kind: 'function',
  signatures,
  source: 'openchain',
});

describe('inferAbiFromBytecode', () => {
  it('infers the MiniStore dispatch table from runtime bytecode', async () => {
    // evmole sees no SLOAD in poke(address), so it reports `pure` for it.
    await expect(inferAbiFromBytecode(MINI_STORE_RUNTIME)).resolves.toEqual([
      fn('0x06661abd', [], 'view'),
      fn('0x8da5cb5b', [], 'view'),
      fn('0xa9cc4718', [], 'pure'),
      fn('0xb1a997ac', ['address'], 'pure'),
      fn('0xd14e62b8', ['uint256'], 'nonpayable'),
    ]);
  });

  it('returns no functions without bytecode', async () => {
    await expect(inferAbiFromBytecode('0x')).resolves.toEqual([]);
    await expect(inferAbiFromBytecode('')).resolves.toEqual([]);
  });

  it('normalizes selectors and keeps only dispatch-table entries', async () => {
    vi.mocked(contractInfo).mockReturnValueOnce({
      functions: [
        { selector: '06661abd', dispatch: 'abi', arguments: '', stateMutability: 'view' },
        {
          selector: '0x06661ABD',
          dispatch: 'abi',
          arguments: 'uint256',
          stateMutability: 'payable',
        },
        { selector: 'nothex', dispatch: 'abi' },
        { selector: 'ffffffff', dispatch: 'fallback' },
        {
          selector: 'e2179b8e',
          dispatch: 'abi',
          arguments: 'address,uint256',
          stateMutability: 'suspicious',
        },
        { selector: '12345678', dispatch: 'abi' },
      ],
    });
    await expect(inferAbiFromBytecode('0x1234')).resolves.toEqual([
      fn('0x06661abd', [], 'view'),
      fn('0xe2179b8e', ['address', 'uint256'], 'nonpayable'),
      fn('0x12345678', [], 'nonpayable'),
    ]);
  });

  it('propagates evmole failures to the caller', async () => {
    vi.mocked(contractInfo).mockImplementationOnce(() => {
      throw new Error('wasm exploded');
    });
    await expect(inferAbiFromBytecode('0x1234')).rejects.toThrow('wasm exploded');
  });
});

describe('parseCanonicalTypes', () => {
  it('splits at top-level commas only', () => {
    expect(parseCanonicalTypes('uint256,address[]')).toEqual(['uint256', 'address[]']);
    expect(parseCanonicalTypes('(uint256,address),bytes')).toEqual(['(uint256,address)', 'bytes']);
    expect(parseCanonicalTypes('bool,address,uint256')).toEqual(['bool', 'address', 'uint256']);
    expect(parseCanonicalTypes('((uint256,(address))[2],bytes32)[]')).toEqual([
      '((uint256,(address))[2],bytes32)[]',
    ]);
  });

  it('trims, drops empty entries and handles an empty list', () => {
    expect(parseCanonicalTypes('')).toEqual([]);
    expect(parseCanonicalTypes(' uint256 , address ')).toEqual(['uint256', 'address']);
    expect(parseCanonicalTypes('uint256,,address,')).toEqual(['uint256', 'address']);
  });
});

describe('parseCanonicalSignature', () => {
  it('parses simple, empty, tuple and array signatures', () => {
    expect(parseCanonicalSignature('count()')).toEqual({ name: 'count', inputTypes: [] });
    expect(parseCanonicalSignature('transfer(address,uint256)')).toEqual({
      name: 'transfer',
      inputTypes: ['address', 'uint256'],
    });
    expect(parseCanonicalSignature('f((uint256,address)[])')).toEqual({
      name: 'f',
      inputTypes: ['(uint256,address)[]'],
    });
    expect(parseCanonicalSignature('_swap((uint256,(address)),bytes32[2])')).toEqual({
      name: '_swap',
      inputTypes: ['(uint256,(address))', 'bytes32[2]'],
    });
  });

  it('rejects malformed signatures', () => {
    expect(parseCanonicalSignature('noParens')).toBeNull();
    expect(parseCanonicalSignature('f(a')).toBeNull();
    expect(parseCanonicalSignature('f(a))')).toBeNull();
    expect(parseCanonicalSignature('f(a)(b)')).toBeNull();
    expect(parseCanonicalSignature('(uint256)')).toBeNull();
    expect(parseCanonicalSignature('1bad()')).toBeNull();
    expect(parseCanonicalSignature('with space()')).toBeNull();
    expect(parseCanonicalSignature('')).toBeNull();
  });
});

describe('buildInferredAbi', () => {
  it('names a resolved selector after its signature and marks it as a guessed read', () => {
    const bundle = buildInferredAbi(
      [fn('0x06661abd', [], 'view')],
      { '0x06661abd': resolved('count()') },
      'impl',
    );
    expect(bundle.functions).toEqual([
      {
        name: 'count',
        type: 'function',
        inputs: [],
        outputs: [],
        stateMutability: 'view',
        interactionType: 'read',
        source: 'impl',
        guessed: true,
        selector: '0x06661abd',
      },
    ]);
    expect(bundle).toMatchObject({ resolvedSelectors: 1, totalSelectors: 1 });
  });

  it('keeps the selector hex as the name when nothing resolves', () => {
    const bundle = buildInferredAbi([fn('0xd14e62b8', ['uint256'], 'nonpayable')], {}, 'impl');
    expect(bundle.functions).toEqual([
      {
        name: '0xd14e62b8',
        type: 'function',
        inputs: [{ name: 'arg0', type: 'uint256' }],
        outputs: [],
        stateMutability: 'nonpayable',
        interactionType: 'write',
        source: 'impl',
        guessed: true,
        selector: '0xd14e62b8',
      },
    ]);
    expect(bundle).toMatchObject({ resolvedSelectors: 0, totalSelectors: 1 });
  });

  it('treats unavailable, not-found and event outcomes as unresolved', () => {
    const outcomes = {
      '0x06661abd': { unavailable: true },
      '0x8da5cb5b': { kind: 'function', signatures: [], notFound: true },
      '0xa9cc4718': {
        kind: 'event',
        signatures: ['Transfer(address,address,uint256)'],
        source: 'openchain',
      },
    } satisfies Record<string, SignatureOutcome>;
    const bundle = buildInferredAbi(
      [fn('0x06661abd'), fn('0x8da5cb5b'), fn('0xa9cc4718', [], 'pure')],
      outcomes,
      'impl',
    );
    expect(bundle.functions.map(f => f.name)).toEqual(['0x06661abd', '0x8da5cb5b', '0xa9cc4718']);
    expect(bundle.resolvedSelectors).toBe(0);
  });

  it('expands tuple types into recursive components', () => {
    const bundle = buildInferredAbi(
      [fn('0x11111111', ['(uint256,address)[]'], 'view')],
      { '0x11111111': resolved('f((uint256,address)[])') },
      'proxy',
    );
    expect(bundle.functions[0]?.name).toBe('f');
    expect(bundle.functions[0]?.inputs).toEqual([
      {
        name: 'arg0',
        type: 'tuple[]',
        components: [
          { name: 'arg0', type: 'uint256' },
          { name: 'arg1', type: 'address' },
        ],
      },
    ]);
  });

  it('prefers the signature matching evmole types, then same arity, then the first parseable', () => {
    const bundle = buildInferredAbi(
      [
        fn('0xa9cc4718', ['address', 'uint256']),
        fn('0x8da5cb5b', ['address']),
        fn('0xb1a997ac', ['address']),
      ],
      {
        '0xa9cc4718': resolved('x(uint256,uint256)', 'transfer(address,uint256)', 'c(bytes)'),
        '0x8da5cb5b': resolved('x(uint256)', 'y(bytes32)'),
        '0xb1a997ac': resolved('unparseable', 'z()'),
      },
      'impl',
    );
    expect(bundle.functions.map(f => [f.name, f.inputs])).toEqual([
      [
        'transfer',
        [
          { name: 'arg0', type: 'address' },
          { name: 'arg1', type: 'uint256' },
        ],
      ],
      ['x', [{ name: 'arg0', type: 'uint256' }]],
      ['z', []],
    ]);
    expect(bundle.resolvedSelectors).toBe(3);
  });

  it('falls back to evmole types for unconvertible resolved types and drops unconvertible unresolved ones', () => {
    const bundle = buildInferredAbi(
      [fn('0xd14e62b8', ['uint256'], 'nonpayable'), fn('0xe2179b8e', ['bogus!'], 'view')],
      { '0xd14e62b8': resolved('setCount(mapping(address => uint256))') },
      'impl',
    );
    expect(bundle.functions.map(f => [f.name, f.inputs])).toEqual([
      ['setCount', [{ name: 'arg0', type: 'uint256' }]],
    ]);
    expect(bundle).toMatchObject({ resolvedSelectors: 1, totalSelectors: 2 });
  });

  it('writes nonpayable and payable functions and reads view and pure ones', () => {
    const bundle = buildInferredAbi(
      [
        fn('0x11111111', [], 'nonpayable'),
        fn('0x22222222', [], 'payable'),
        fn('0x33333333', [], 'view'),
        fn('0x44444444', [], 'pure'),
      ],
      {},
      'impl',
    );
    expect(bundle.functions.map(f => [f.stateMutability, f.interactionType])).toEqual([
      ['nonpayable', 'write'],
      ['payable', 'write'],
      ['view', 'read'],
      ['pure', 'read'],
    ]);
  });

  it('serializes the ABI entries with empty outputs', () => {
    const bundle = buildInferredAbi(
      [fn('0x06661abd', [], 'view'), fn('0xd14e62b8', ['uint256'], 'nonpayable')],
      { '0x06661abd': resolved('count()') },
      'impl',
    );
    expect(JSON.parse(bundle.abiJson)).toEqual([
      { type: 'function', name: 'count', inputs: [], outputs: [], stateMutability: 'view' },
      {
        type: 'function',
        name: '0xd14e62b8',
        inputs: [{ name: 'arg0', type: 'uint256' }],
        outputs: [],
        stateMutability: 'nonpayable',
      },
    ]);
  });
});
