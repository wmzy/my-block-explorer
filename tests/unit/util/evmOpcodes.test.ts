import { describe, expect, it } from 'vitest';

import {
  OPCODES_BY_CODE,
  OPCODES_BY_NAME,
  immediateBytesOf,
  isCallFamilyOpcode,
  isRevertOpcode,
  opcodeCategory,
  opcodeInfo,
  type OpcodeCategory,
} from '@/util/evmOpcodes';

const CATEGORIES: readonly OpcodeCategory[] = [
  'arithmetic',
  'comparison',
  'bitwise',
  'crypto',
  'environment',
  'block',
  'stack',
  'memory',
  'storage',
  'control',
  'push',
  'dup',
  'swap',
  'log',
  'call',
  'create',
  'other',
];

describe('opcode table', () => {
  const infos = [...OPCODES_BY_CODE.values()];

  it('maps canonical byte values to their names', () => {
    const expected: [number, string][] = [
      [0x00, 'STOP'],
      [0x01, 'ADD'],
      [0x0b, 'SIGNEXTEND'],
      [0x14, 'EQ'],
      [0x20, 'KECCAK256'],
      [0x33, 'CALLER'],
      [0x3f, 'EXTCODEHASH'],
      [0x44, 'PREVRANDAO'],
      [0x46, 'CHAINID'],
      [0x48, 'BASEFEE'],
      [0x49, 'BLOBHASH'],
      [0x4a, 'BLOBBASEFEE'],
      [0x54, 'SLOAD'],
      [0x55, 'SSTORE'],
      [0x5c, 'TLOAD'],
      [0x5d, 'TSTORE'],
      [0x5e, 'MCOPY'],
      [0x5f, 'PUSH0'],
      [0x60, 'PUSH1'],
      [0x7f, 'PUSH32'],
      [0x80, 'DUP1'],
      [0x8f, 'DUP16'],
      [0x90, 'SWAP1'],
      [0x9f, 'SWAP16'],
      [0xa0, 'LOG0'],
      [0xa4, 'LOG4'],
      [0xf0, 'CREATE'],
      [0xf1, 'CALL'],
      [0xf2, 'CALLCODE'],
      [0xf3, 'RETURN'],
      [0xf4, 'DELEGATECALL'],
      [0xf5, 'CREATE2'],
      [0xfa, 'STATICCALL'],
      [0xfd, 'REVERT'],
      [0xfe, 'INVALID'],
      [0xff, 'SELFDESTRUCT'],
    ];
    for (const [code, name] of expected) {
      const info = OPCODES_BY_CODE.get(code);
      expect(info, `code 0x${code.toString(16)}`).toBeDefined();
      expect(info?.name).toBe(name);
      expect(OPCODES_BY_NAME[name]).toBe(info);
    }
  });

  it('defines the full mainnet table through Cancun without gaps in the opcode ranges', () => {
    expect(OPCODES_BY_CODE.size).toBe(149);
    for (let code = 0x60; code <= 0x7f; code += 1) expect(OPCODES_BY_CODE.has(code)).toBe(true);
    for (let code = 0x80; code <= 0x8f; code += 1) expect(OPCODES_BY_CODE.has(code)).toBe(true);
    for (let code = 0x90; code <= 0x9f; code += 1) expect(OPCODES_BY_CODE.has(code)).toBe(true);
    for (let code = 0xa0; code <= 0xa4; code += 1) expect(OPCODES_BY_CODE.has(code)).toBe(true);
    expect(OPCODES_BY_CODE.has(0x21)).toBe(false);
    expect(OPCODES_BY_CODE.has(0xf6)).toBe(false);
    expect(OPCODES_BY_CODE.has(0xfb)).toBe(false);
  });

  it('sizes PUSH1..PUSH32 immediates and leaves every other opcode at zero', () => {
    expect(OPCODES_BY_CODE.get(0x5f)).toMatchObject({ name: 'PUSH0', immediateBytes: 0 });
    for (let n = 1; n <= 32; n += 1) {
      const info = OPCODES_BY_CODE.get(0x5f + n);
      expect(info).toMatchObject({
        code: 0x5f + n,
        name: `PUSH${n}`,
        category: 'push',
        immediateBytes: n,
      });
    }
    for (const info of infos) {
      if (info.category === 'push' && info.name !== 'PUSH0') continue;
      expect(info.immediateBytes, info.name).toBe(0);
    }
  });

  it('names the DUP, SWAP and LOG families by index', () => {
    for (let n = 1; n <= 16; n += 1) {
      expect(OPCODES_BY_CODE.get(0x7f + n)).toMatchObject({
        name: `DUP${n}`,
        category: 'dup',
        immediateBytes: 0,
      });
      expect(OPCODES_BY_CODE.get(0x8f + n)).toMatchObject({
        name: `SWAP${n}`,
        category: 'swap',
        immediateBytes: 0,
      });
    }
    for (let n = 0; n <= 4; n += 1) {
      expect(OPCODES_BY_CODE.get(0xa0 + n)).toMatchObject({ name: `LOG${n}`, category: 'log' });
    }
  });

  it('assigns every entry a valid category and a non-empty description', () => {
    expect(infos.length).toBe(OPCODES_BY_CODE.size);
    const seenNames = new Set<string>();
    for (const info of infos) {
      expect(Number.isInteger(info.code) && info.code >= 0 && info.code <= 0xff).toBe(true);
      expect(seenNames.has(info.name), info.name).toBe(false);
      seenNames.add(info.name);
      expect(CATEGORIES).toContain(info.category);
      expect(info.description.trim().length, info.name).toBeGreaterThan(0);
      expect(info.description.includes('\n'), info.name).toBe(false);
      expect(OPCODES_BY_NAME[info.name]).toBe(info);
      expect(opcodeInfo(info.name)).toBe(info);
      expect(immediateBytesOf(info.name)).toBe(info.immediateBytes);
    }
    expect(Object.keys(OPCODES_BY_NAME).length).toBe(infos.length);
  });

  it('groups representative opcodes into sensible categories', () => {
    const expected: [string, OpcodeCategory][] = [
      ['ADD', 'arithmetic'],
      ['EXP', 'arithmetic'],
      ['LT', 'comparison'],
      ['ISZERO', 'comparison'],
      ['AND', 'bitwise'],
      ['SHR', 'bitwise'],
      ['KECCAK256', 'crypto'],
      ['CALLER', 'environment'],
      ['GAS', 'environment'],
      ['SELFBALANCE', 'environment'],
      ['TIMESTAMP', 'block'],
      ['BASEFEE', 'block'],
      ['BLOBHASH', 'block'],
      ['POP', 'stack'],
      ['MLOAD', 'memory'],
      ['MCOPY', 'memory'],
      ['SSTORE', 'storage'],
      ['TLOAD', 'storage'],
      ['JUMP', 'control'],
      ['JUMPI', 'control'],
      ['RETURN', 'control'],
      ['REVERT', 'control'],
      ['INVALID', 'control'],
      ['PUSH0', 'push'],
      ['PUSH32', 'push'],
      ['DUP1', 'dup'],
      ['SWAP16', 'swap'],
      ['LOG1', 'log'],
      ['CALL', 'call'],
      ['CALLCODE', 'call'],
      ['DELEGATECALL', 'call'],
      ['STATICCALL', 'call'],
      ['CREATE', 'create'],
      ['CREATE2', 'create'],
    ];
    for (const [op, category] of expected) {
      expect(opcodeCategory(op), op).toBe(category);
      expect(OPCODES_BY_NAME[op]?.category, op).toBe(category);
    }
  });

  it('pins the canonical contiguous ranges to their names', () => {
    const rangeNames = (first: number, last: number): string[] => {
      const names: string[] = [];
      for (let code = first; code <= last; code += 1) {
        names.push(OPCODES_BY_CODE.get(code)?.name ?? '?');
      }
      return names;
    };
    expect(rangeNames(0x00, 0x0b)).toEqual([
      'STOP',
      'ADD',
      'MUL',
      'SUB',
      'DIV',
      'SDIV',
      'MOD',
      'SMOD',
      'ADDMOD',
      'MULMOD',
      'EXP',
      'SIGNEXTEND',
    ]);
    expect(rangeNames(0x10, 0x1d)).toEqual([
      'LT',
      'GT',
      'SLT',
      'SGT',
      'EQ',
      'ISZERO',
      'AND',
      'OR',
      'XOR',
      'NOT',
      'BYTE',
      'SHL',
      'SHR',
      'SAR',
    ]);
    expect(rangeNames(0x30, 0x3f)).toEqual([
      'ADDRESS',
      'BALANCE',
      'ORIGIN',
      'CALLER',
      'CALLVALUE',
      'CALLDATALOAD',
      'CALLDATASIZE',
      'CALLDATACOPY',
      'CODESIZE',
      'CODECOPY',
      'GASPRICE',
      'EXTCODESIZE',
      'EXTCODECOPY',
      'RETURNDATASIZE',
      'RETURNDATACOPY',
      'EXTCODEHASH',
    ]);
    expect(rangeNames(0x40, 0x4a)).toEqual([
      'BLOCKHASH',
      'COINBASE',
      'TIMESTAMP',
      'NUMBER',
      'PREVRANDAO',
      'GASLIMIT',
      'CHAINID',
      'SELFBALANCE',
      'BASEFEE',
      'BLOBHASH',
      'BLOBBASEFEE',
    ]);
    expect(rangeNames(0x50, 0x5f)).toEqual([
      'POP',
      'MLOAD',
      'MSTORE',
      'MSTORE8',
      'SLOAD',
      'SSTORE',
      'JUMP',
      'JUMPI',
      'PC',
      'MSIZE',
      'GAS',
      'JUMPDEST',
      'TLOAD',
      'TSTORE',
      'MCOPY',
      'PUSH0',
    ]);
    expect(rangeNames(0xf0, 0xf5)).toEqual([
      'CREATE',
      'CALL',
      'CALLCODE',
      'RETURN',
      'DELEGATECALL',
      'CREATE2',
    ]);
    expect(OPCODES_BY_CODE.get(0x20)?.name).toBe('KECCAK256');
    expect(OPCODES_BY_CODE.get(0xfa)?.name).toBe('STATICCALL');
    expect(OPCODES_BY_CODE.get(0xfd)?.name).toBe('REVERT');
    expect(OPCODES_BY_CODE.get(0xfe)?.name).toBe('INVALID');
    expect(OPCODES_BY_CODE.get(0xff)?.name).toBe('SELFDESTRUCT');
    for (const code of [0x0c, 0x21, 0x4b, 0xa5, 0xef, 0xf6]) {
      expect(OPCODES_BY_CODE.has(code), `0x${code.toString(16)}`).toBe(false);
    }
  });
});

describe('opcode inference', () => {
  it('returns null for unknown or wrongly cased names', () => {
    expect(opcodeInfo('UNKNOWN')).toBeNull();
    expect(opcodeInfo('add')).toBeNull();
    expect(opcodeInfo('')).toBeNull();
    expect(opcodeInfo('toString')).toBeNull();
    expect(opcodeInfo('constructor')).toBeNull();
    expect(OPCODES_BY_NAME['hasOwnProperty']).toBeUndefined();
  });

  it('falls back to the other category for unknown names', () => {
    expect(opcodeCategory('NOT_AN_OPCODE')).toBe('other');
    expect(opcodeCategory('add')).toBe('other');
  });

  it('matches exactly the CALL-family opcodes', () => {
    const family = ['CALL', 'CALLCODE', 'DELEGATECALL', 'STATICCALL', 'CREATE', 'CREATE2'];
    for (const op of family) expect(isCallFamilyOpcode(op), op).toBe(true);
    for (const op of Object.keys(OPCODES_BY_NAME)) {
      if (family.includes(op)) continue;
      expect(isCallFamilyOpcode(op), op).toBe(false);
    }
    expect(isCallFamilyOpcode('call')).toBe(false);
    expect(isCallFamilyOpcode('CALLDATASIZE')).toBe(false);
    expect(isCallFamilyOpcode('SELFDESTRUCT')).toBe(false);
  });

  it('matches exactly the frame-ending failure opcodes', () => {
    expect(isRevertOpcode('REVERT')).toBe(true);
    expect(isRevertOpcode('INVALID')).toBe(true);
    for (const op of Object.keys(OPCODES_BY_NAME)) {
      if (op === 'REVERT' || op === 'INVALID') continue;
      expect(isRevertOpcode(op), op).toBe(false);
    }
    expect(isRevertOpcode('revert')).toBe(false);
    expect(isRevertOpcode('STOP')).toBe(false);
    expect(isRevertOpcode('RETURN')).toBe(false);
  });

  it('reports immediate operand sizes with a zero default', () => {
    expect(immediateBytesOf('PUSH0')).toBe(0);
    expect(immediateBytesOf('PUSH1')).toBe(1);
    expect(immediateBytesOf('PUSH16')).toBe(16);
    expect(immediateBytesOf('PUSH32')).toBe(32);
    expect(immediateBytesOf('ADD')).toBe(0);
    expect(immediateBytesOf('NOPE')).toBe(0);
  });
});
